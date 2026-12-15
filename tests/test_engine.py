import sqlite3

import pytest

from one_row_apart.engine import MAX_ROWS, Problem, evaluate
from one_row_apart.reader import InputError

TABLE = "CREATE TABLE t (value);"


def run(a, b, values=()):
    return evaluate(Problem.prepare(TABLE, a, b), {"t": [{"value": v} for v in values]})[0]


def test_order_aliases_and_numeric_storage():
    outputs = run("SELECT value AS x FROM t ORDER BY rowid", "SELECT value AS y FROM t ORDER BY rowid DESC",
                  [4, None, 2, None, "4"])
    assert not outputs.different
    assert not run("SELECT 1", "SELECT 1.0").different
    assert run("SELECT 1", "SELECT '1'").different
    assert run("SELECT NULL", "SELECT ''").different


def test_null_duplicates_and_column_positions():
    outputs = run("SELECT value FROM t", "SELECT DISTINCT value FROM t", [None, None, None, "x"])
    assert outputs.display() == "A only (2x)  [null]"
    assert outputs.different
    assert run("SELECT 1, 2", "SELECT 2, 1").different


def test_non_json_sqlite_values_remain_distinguishable():
    outputs = run("SELECT value, 1e999 FROM t", "SELECT 'ff', -1e999 FROM t", [{"$blob": "ff"}])
    assert outputs.as_json() == {
        "a": [[{"$blob": "ff"}, {"$real": "+inf"}]], "b": [["ff", {"$real": "-inf"}]]
    }
    assert outputs.different


@pytest.mark.parametrize("sql", [
    "DELETE FROM t", "INSERT INTO t VALUES (2)", "UPDATE t SET value=4",
    "SELECT 1; SELECT 2", "SELECT 1; -- comment\nDROP TABLE t",
    "WITH v AS (SELECT 3) DELETE FROM t", "WITH v AS (SELECT 1) VALUES (3)",
    "ATTACH ':memory:' AS other", "PRAGMA table_info(t)", "EXPLAIN SELECT 1",
    "SELECT name FROM pragma_table_info('t')", "SELECT load_extension('disabled')",
    "SELECT sql FROM sqlite_master", "SELECT random()", "SELECT CURRENT_TIMESTAMP",
    "SELECT datetime('now')", "SELECT changes()",
])
def test_rejects_unsafe_or_nondeterministic_query_before_search(sql):
    with pytest.raises((InputError, sqlite3.Error)):
        Problem.prepare(TABLE, "SELECT 1", sql)


def test_comments_quoted_punctuation_and_ctes():
    sql = """-- SELECTs follow
    WITH vals(x) AS (SELECT '; DROP TABLE t --')
    SELECT x AS "pragma;load_extension" FROM vals; /* harmless ; */"""
    assert run(sql, "SELECT '; DROP TABLE t --'").different is False


@pytest.mark.parametrize("ddl", [
    "", TABLE + "CREATE TABLE b(x); CREATE TABLE c(y);",
    "CREATE TEMP TABLE t(x)", "CREATE VIRTUAL TABLE t USING fts5(x)",
    "CREATE TABLE t AS SELECT 1 AS x", TABLE + "INSERT INTO t VALUES (1)",
    TABLE + "PRAGMA foreign_keys=OFF", TABLE + "ATTACH ':memory:' AS extra",
    TABLE + "CREATE TRIGGER tr AFTER INSERT ON t BEGIN DELETE FROM t; END;",
])
def test_schema_scope(ddl):
    with pytest.raises((InputError, sqlite3.Error)):
        Problem.prepare(ddl, "SELECT 1", "SELECT 2")


def test_identifiers_defaults_foreign_keys_and_generated_columns():
    schema = """
    CREATE TABLE "child;table"(p INTEGER NOT NULL REFERENCES parent(id));
    CREATE TABLE parent(id INTEGER PRIMARY KEY, "two""words" TEXT DEFAULT 'a;b',
                        derived TEXT GENERATED ALWAYS AS (upper("two""words")) STORED);
    CREATE UNIQUE INDEX u ON parent("two""words");
    """
    problem = Problem.prepare(schema, """SELECT derived FROM parent JOIN "child;table" ON id=p""",
                              "SELECT 'A;B'")
    rows = {"child;table": [{"p": 1}], "parent": [{"id": 1}]}
    assert not evaluate(problem, rows)[0].different
    assert "derived" not in problem.tables["parent"]
    with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"):
        evaluate(problem, {"child;table": [{"p": 2}]})
    with pytest.raises(InputError, match="writable columns"):
        evaluate(problem, {"parent": [{"derived": "override"}]})


@pytest.mark.parametrize("records, message", [
    ([{"x": -1}], "CHECK"), ([{"x": None}], "NOT NULL"), ([{"x": 1}, {"x": 1}], "UNIQUE"),
])
def test_declared_constraints(records, message):
    problem = Problem.prepare("CREATE TABLE t(x INTEGER UNIQUE NOT NULL CHECK(x>=0));",
                              "SELECT x FROM t", "SELECT 0")
    with pytest.raises(sqlite3.IntegrityError, match=message):
        evaluate(problem, {"t": records})
    assert not evaluate(problem, {"t": [{"x": 0}]})[0].different


@pytest.mark.parametrize("rows", [
    {"unknown": []}, {"t": [{}] * (MAX_ROWS + 1)}, {"t": {"value": 1}},
    {"t": [{"value": []}]}, {"t": [{"value": 2**64}]}, {"t": [{"value": {"$blob": "x"}}]},
    {"t": [{"value": float("nan")}]}, {"t": [{"extra": None}]},
])
def test_input_bounds(rows):
    problem = Problem.prepare(TABLE, "SELECT 1", "SELECT 1")
    with pytest.raises(InputError):
        evaluate(problem, rows)


def test_runtime_and_output_limits():
    recursive = "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n) "
    with pytest.raises(sqlite3.OperationalError, match="interrupted"):
        run(recursive + "SELECT sum(x) FROM n", "SELECT 0")
    with pytest.raises(InputError, match="output exceeds"):
        run(recursive + "SELECT x FROM n LIMIT 1001", "SELECT 1")
    with pytest.raises(InputError, match="output exceeds"):
        run("SELECT zeroblob(20000)", "SELECT 1")
