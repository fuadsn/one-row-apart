import json

import pytest

from conftest import ROOT
from one_row_apart import api, offline
from one_row_apart.cli import main
from one_row_apart.engine import Problem
from one_row_apart.reader import replay
from one_row_apart.search import MISS


def test_offline_find_uses_own_sql_and_replays_the_same_witness(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(api, "chat", lambda *args: pytest.fail("offline search called a planner"))
    schema = tmp_path / "schema.sql"
    a, b = tmp_path / "before.sql", tmp_path / "after.sql"
    schema.write_text("""
        CREATE TABLE station(code TEXT NOT NULL PRIMARY KEY);
        CREATE TABLE "cold reading"(
            site TEXT NOT NULL REFERENCES station(code),
            degrees INTEGER NOT NULL CHECK(degrees < 0),
            doubled INTEGER GENERATED ALWAYS AS (degrees * 2) STORED);
    """)
    query = """SELECT doubled FROM "cold reading" JOIN station ON site = code
               WHERE code = 'Pilot''s' AND degrees >= -17"""
    a.write_text(query)
    b.write_text(query.replace(">=", ">"))
    args = ["find", "--offline", "--schema", str(schema), "--a", str(a), "--b", str(b)]
    for name in ("first", "second"):
        dest = tmp_path / name
        assert main([*args, "--out", str(dest)]) == 0
        assert "A only (1x)  [-34]" in capsys.readouterr().out
        manifest = json.loads((dest / "counterexample.json").read_text())
        assert manifest["rows"] == {"station": [{"code": "Pilot's"}],
                                    "cold reading": [{"site": "Pilot's", "degrees": -17}]}
        assert replay(dest).as_json() == manifest["outputs"] == {"a": [[-34]], "b": []}
    assert (tmp_path / "first/counterexample.json").read_bytes() == (
        tmp_path / "second/counterexample.json").read_bytes()


def test_offline_benchmark_finds_six_replayable_differences(tmp_path, capsys):
    assert main(["bench", "--offline", "--out", str(tmp_path)]) == 0
    assert "Caught 6/6 cases." in capsys.readouterr().out
    bundles = list(tmp_path.glob("*/counterexample.json"))
    assert len(bundles) == 6
    assert all(replay(path.parent).different for path in bundles)


def test_offline_replays_sale_credited_to_a_second_store(tmp_path, capsys):
    example = ROOT / "examples" / "store_sales"
    args = ["find", "--offline", "--schema", str(example / "schema.sql"),
            "--a", str(example / "a.sql"), "--b", str(example / "b.sql")]
    dest = tmp_path / "sales"
    assert main([*args, "--out", str(dest)]) == 0
    diff = "B only (1x)  [2, 1]"
    assert diff in capsys.readouterr().out
    assert replay(dest).display() == diff
    manifest = json.loads((dest / "counterexample.json").read_text())
    assert manifest["rows"] == {
        "products": [{"store_id": 1, "sku": "x"}, {"store_id": 2, "sku": "x"}],
        "sales": [{"store_id": 1, "sku": "x", "units": 1}],
    }


@pytest.mark.parametrize("omitted", ["region", "store", "sku"])
def test_offline_can_omit_any_part_of_a_composite_unique_index(omitted):
    schema = '''
        CREATE TABLE items(id INTEGER PRIMARY KEY, region TEXT NOT NULL,
                           store INTEGER NOT NULL, sku TEXT NOT NULL);
        CREATE UNIQUE INDEX "catalog ""key""" ON items(region, store, sku);
        CREATE TABLE lines(area TEXT NOT NULL, shop INTEGER NOT NULL, code TEXT NOT NULL,
            FOREIGN KEY (area, shop, code) REFERENCES items(region, store, sku));
    '''
    parts = {"region": "i.region = l.area", "store": "i.store = l.shop", "sku": "i.sku = l.code"}
    join = "SELECT COUNT(*) FROM items AS i JOIN lines AS l ON "
    a = join + " AND ".join(parts.values())
    b = join + " AND ".join(condition for name, condition in parts.items() if name != omitted)
    result = offline.search_offline(Problem.prepare(schema, a, b))
    assert result.outputs is not None
    assert result.outputs.as_json() == {"a": [[1]], "b": [[2]]}


def test_offline_can_overlap_keys_with_other_uniqueness_constraints():
    schema = """
        CREATE TABLE stock(id INTEGER PRIMARY KEY, warehouse INTEGER NOT NULL,
                           slot INTEGER NOT NULL, barcode TEXT NOT NULL UNIQUE,
                           doubled GENERATED ALWAYS AS (id * 2),
                           UNIQUE(warehouse, slot), UNIQUE(doubled, slot));
        CREATE UNIQUE INDEX by_expression ON stock(abs(id), warehouse);
    """
    problem = Problem.prepare(schema, "SELECT COUNT(*) FROM stock",
                              "SELECT COUNT(DISTINCT warehouse) FROM stock")
    result = offline.search_offline(problem)
    assert result.outputs is not None
    assert result.outputs.as_json() == {"a": [[2]], "b": [[1]]}


@pytest.mark.parametrize("a,b", [
    ("SELECT min(n) FROM t", "SELECT max(n) FROM t"),
    ("SELECT n FROM t", "SELECT DISTINCT n FROM t"),
])
def test_offline_searches_distinct_and_repeated_values_with_primary_keys(a, b):
    problem = Problem.prepare("CREATE TABLE t(id INTEGER PRIMARY KEY, n INTEGER NOT NULL)", a, b)
    result = offline.search_offline(problem)
    assert result.calls == 0
    assert result.outputs.different


def test_offline_can_set_a_defaulted_column_to_null():
    problem = Problem.prepare("CREATE TABLE t(label TEXT DEFAULT 'issued', n INTEGER NOT NULL)",
                              "SELECT count(label) FROM t", "SELECT count(*) FROM t")
    outputs = offline.search_offline(problem).outputs
    assert outputs.a == [(0,)] and outputs.b == [(1,)]


def test_offline_can_use_empty_database(demo, tmp_path):
    problem = Problem.prepare(demo.schema, "SELECT 0", "SELECT count(*) + 1 FROM customers")
    result = offline.search_offline(problem, attempts=1, directory=tmp_path)
    assert result.attempts == 1 and result.outputs.different
    assert json.loads((tmp_path / "counterexample.json").read_text())["rows"] == {
        "customers": [], "orders": []}


def test_offline_miss_counts_rejected_fixtures_and_writes_no_bundle(tmp_path, monkeypatch):
    problem = Problem.prepare("CREATE TABLE t(n INTEGER NOT NULL)", "SELECT n FROM t", "SELECT n FROM t")
    tried = []
    evaluate = offline.evaluate

    def count_evaluations(problem, rows, directory):
        tried.append(rows)
        return evaluate(problem, rows, directory)

    monkeypatch.setattr(offline, "evaluate", count_evaluations)
    dest = tmp_path / "missing"
    result = offline.search_offline(problem, attempts=2, directory=dest)
    assert tried == [{}, {"t": [{}]}]
    assert (result.calls, result.attempts, result.outputs) == (0, 2, None)
    assert not dest.exists()


def test_offline_find_budget_and_miss_exit_codes(tmp_path, capsys):
    schema, query = tmp_path / "schema.sql", tmp_path / "query.sql"
    schema.write_text("CREATE TABLE t(n)")
    query.write_text("SELECT n FROM t")
    args = ["find", "--offline", "--schema", str(schema), "--a", str(query), "--b", str(query),
            "--out", str(tmp_path / "bundle")]
    assert main([*args, "--attempts", "1"]) == 1
    assert capsys.readouterr().out.strip() == MISS
    assert main([*args, "--attempts", str(offline.MAX_FIXTURES + 1)]) == 2
    assert "--attempts" in capsys.readouterr().err
    assert not (tmp_path / "bundle").exists()
