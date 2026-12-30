import json
import os
import sqlite3
import subprocess
import sys
from contextlib import closing

import pytest

from conftest import ROOT, answer, tool_call
from one_row_apart.cli import DEMO_ROWS, case_files, load_case, main
from one_row_apart.engine import evaluate


def test_demo_and_portable_replay_use_saved_database(tmp_path, capsys):
    directory = tmp_path / "review #1"
    assert main(["demo", "--out", str(directory)]) == 0
    expected = "A only (1x)  [1, 0]\nB only (1x)  [1, 1]\n"
    assert expected in capsys.readouterr().out
    manifest_file = directory / "counterexample.json"
    manifest = json.loads(manifest_file.read_text())
    assert manifest["schema"] == (ROOT / "examples/left_join_count/schema.sql").read_text()
    assert set(manifest["queries"]) == {"a", "b"}
    assert manifest["rows"] == DEMO_ROWS
    assert manifest["outputs"] == {"a": [[1, 0]], "b": [[1, 1]]}
    manifest["outputs"] = {"a": [], "b": []}
    manifest_file.write_text(json.dumps(manifest))
    assert main(["replay", str(directory)]) == 0
    assert capsys.readouterr().out == expected
    shell = subprocess.run(["sh", str(directory / "replay.sh")], cwd=tmp_path,
                           env={**os.environ, "PYTHONPATH": "", "PYTHONNOUSERSITE": "1"},
                           capture_output=True, text=True, check=True)
    assert shell.stdout == expected
    standalone = subprocess.run([sys.executable, "-I", "-S", str(directory / "replay.py")],
                                cwd=tmp_path, capture_output=True, text=True, check=True)
    assert standalone.stdout == expected
    with closing(sqlite3.connect(directory / "counterexample.sqlite")) as db:
        assert db.execute("SELECT * FROM customers").fetchall() == [(1, "Ada")]
        db.execute("INSERT INTO orders VALUES (9, 1)")
        db.commit()
    assert main(["replay", str(directory)]) == 1
    assert "multisets match" in capsys.readouterr().out


def test_replay_rechecks_query_safety(tmp_path, capsys):
    assert main(["demo", "--out", str(tmp_path)]) == 0
    manifest_file = tmp_path / "counterexample.json"
    manifest = json.loads(manifest_file.read_text())
    manifest["queries"]["b"] = "DELETE FROM customers"
    manifest_file.write_text(json.dumps(manifest))
    assert main(["replay", str(tmp_path)]) == 2
    assert "SELECT" in capsys.readouterr().err
    with closing(sqlite3.connect(tmp_path / "counterexample.sqlite")) as db:
        assert db.execute("SELECT count(*) FROM customers").fetchone() == (1,)


def test_an_occupied_output_directory_keeps_its_contents(tmp_path, capsys):
    dest = tmp_path / "demo"
    dest.mkdir()
    (dest / "notes.txt").write_text("review notes")
    assert main(["demo", "--out", str(dest)]) == 0
    assert (dest / "notes.txt").read_text() == "review notes"
    assert "demo-2" in capsys.readouterr().out
    assert main(["replay", str(tmp_path / "demo-2")]) == 0


WITNESSES = {
    "count_distinct": {"readings": [{"value": 7}, {"value": 7}]},
    "join_union": {"customers": [{"id": 1}],
                   "orders": [{"id": 1, "customer_id": 1, "amount": 100, "status": "open"}]},
    "left_join_count": DEMO_ROWS,
    "left_join_filter": {"customers": [{"id": 1}]},
    "not_in_null": {"candidates": [{"id": 3}], "blocked": [{"candidate_id": None}]},
    "null_join": {"members": [{"group_id": None}], "groups": [{"id": None}]},
}


@pytest.mark.parametrize("name", WITNESSES)
def test_fixed_cases_have_real_witnesses(name):
    problem = load_case(case_files().joinpath(name + ".json"))
    assert evaluate(problem, WITNESSES[name])[0].different
    example = ROOT / "examples" / name
    if example.exists():
        assert [problem.schema, problem.a, problem.b] == [
            (example / filename).read_text() for filename in ("schema.sql", "a.sql", "b.sql")
        ]


def test_bench_reports_verified_catches_and_misses(tmp_path, fake_http, capsys):
    replies = []
    for name, rows in sorted(WITNESSES.items()):
        replies.append(answer(tool_call(name, {} if name == "null_join" else rows)))
    fake = fake_http(replies)
    dest = tmp_path / "bench"
    assert main(["bench", "--out", str(dest), "--attempts", "1"], transport=fake) == 0
    report = capsys.readouterr().out
    assert "Caught 5/6 cases." in report
    for name in WITNESSES:
        caught = name != "null_join"
        assert f"{name}  {'CAUGHT' if caught else 'MISSED'}" in report
        assert (dest / name / "counterexample.sqlite").exists() == caught
    assert len(fake.requests) == 6
    assert all(len(p["messages"]) == 2 for p in fake.requests)
