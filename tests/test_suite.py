"""An owner signs an example once and a fresh checkout tests today's report files."""

import json
import os
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import pytest

from conftest import EXAMPLE, QUERY, ROOT, commit, git
from one_row_apart.cli import main
from one_row_apart.examples import DEMO_ROWS
from one_row_apart.reader import InputError
from one_row_apart.room import load_room, room_file
from one_row_apart.suite import publish_suite
from one_row_apart.workspace import compare_draft, editable_cells, load_workspace, prepare_draft


def approved(draft, side="a", note="Count every observation."):
    proof = {key: draft[key] for key in ("schema", "a", "b", "cells")}
    proof["evidence"] = compare_draft("run", prepare_draft(proof), proof)["evidence"]
    return {"kind": "decision", "accepted": side, "note": note, "query_path": "", "snapshot": proof}


def selection(record, *, path="reports/reading.sql", metric="Daily readings", title="Reading count"):
    return {"metric": metric, "promise": record["note"], "comparison": title, "query_path": str(path),
            "record": record}


def sign(*decisions):
    return publish_suite({"name": "Weekly metrics", "owner": "Rina", "decisions": list(decisions)})


@pytest.fixture
def reading():
    return approved({"schema": "CREATE TABLE t(n INTEGER)", "a": "SELECT n FROM t",
                     "b": "SELECT DISTINCT n FROM t", "cells": {"t": [{"n": "3"}, {"n": "3"}]}})


def test_two_report_handoff_becomes_a_live_suite_in_a_fresh_worktree(repo, tmp_path, monkeypatch):
    repeats = QUERY.with_name("returning buyers.sql")
    repeats.write_text("SELECT COUNT(customer_id) FROM orders")
    commit("Track repeat buyers")
    git("switch", "-qc", "weekly")
    QUERY.write_bytes((EXAMPLE / "b.sql").read_bytes())
    repeats.write_text("SELECT COUNT(DISTINCT customer_id) FROM orders")
    commit("Revise the count in each report")
    branch = load_workspace("main", "weekly", "schema.sql")
    orders, buyers = branch["items"]
    orders["cells"] = editable_cells(DEMO_ROWS)
    buyers["cells"] = editable_cells({**DEMO_ROWS, "orders": [{"customer_id": 1}, {"customer_id": 1}]})
    orders["records"] = [approved(orders, note="A customer with no orders counts as zero.")]
    buyers["records"] = [approved(buyers, "b", "Two orders from one buyer count once.")]
    orders["a"] = "SELECT 42"  # The sign-off is for the historical record.
    handoff = tmp_path / "handoff.json"
    handoff.write_bytes(room_file({**branch, "format": "one-row-apart.room", "version": 1,
                                  "selected": 1, "handoff": {"to": "Rina", "note": ""}}))
    room = load_room(handoff)
    suite = repo / "contracts/weekly.json"
    suite.parent.mkdir()
    suite.write_bytes(sign(*(selection(item["records"][0], path=item["path"], title=item["title"], metric=name)
                             for item, name in zip(room["items"], ["Orders per customer", "Returning buyers"]))))
    QUERY.write_bytes((EXAMPLE / "a.sql").read_bytes())
    commit("Keep the signed definitions in the reporting checkout")
    checkout = tmp_path / "fresh checkout"
    git("worktree", "add", "--detach", str(checkout), "HEAD")
    monkeypatch.chdir(tmp_path)
    command = [sys.executable, "-m", "one_row_apart", "check", str(checkout / "contracts/weekly.json"),
               "--root", str(checkout)]

    def check():
        return subprocess.run(command, env={**os.environ, "PYTHONPATH": str(ROOT / "src")},
                              text=True, capture_output=True)

    passed = check()
    assert passed.returncode == 0 and "2 passed, 0 failed, 0 errors." in passed.stdout
    (checkout / QUERY).write_bytes((EXAMPLE / "b.sql").read_bytes())
    failed = check()
    assert failed.returncode == 1 and not failed.stderr
    for text in ("signed by Rina", "FAIL  1. Orders per customer", str(QUERY),
                 "A customer with no orders counts as zero.", '"name": "Ada"', '"orders": []',
                 "Expected only (1x)  [1, 0]", "Actual only (1x)  [1, 1]",
                 "PASS  2. Returning buyers", "1 passed, 1 failed, 0 errors."):
        assert text in failed.stdout
    (checkout / repeats).unlink()
    errored = check()
    assert errored.returncode == 2
    assert "ERROR  2. Returning buyers" in errored.stdout and "0 passed, 1 failed, 1 errors." in errored.stdout
    assert suite.read_bytes() == (checkout / "contracts/weekly.json").read_bytes()


def test_special_values_and_an_approved_empty_result(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    proof = {"schema": "CREATE TABLE t(n INTEGER DEFAULT 7)",
             "a": "SELECT n, x'0aff', -1e999, 1e999, NULL FROM t ORDER BY n",
             "b": "SELECT 0 WHERE 0", "cells": {"t": [{"n": "9223372036854775807"}, {}, {}]}}
    first, empty = Path("full.sql"), Path("empty.sql")
    suite = Path("metric-suite.json")
    suite.write_bytes(sign(selection(approved(proof), path=first), selection(approved(proof, "b"), path=empty)))
    manifest = json.loads(suite.read_bytes())
    assert manifest["owner"] == "Rina" and datetime.fromisoformat(manifest["signed_at"]).utcoffset().total_seconds() == 0
    full, blank = manifest["contracts"]
    assert full["rows"]["t"][0]["n"] == 2**63 - 1
    assert full["expected"] == [[n, {"$blob": "0aff"}, {"$real": "-inf"}, {"$real": "+inf"}, None]
                                for n in (7, 7, 2**63 - 1)]
    assert blank["expected"] == [] and blank["accepted"] == "b"
    live = "SELECT CASE n WHEN 7 THEN 7.0 ELSE n END AS renamed, x'0aff', -1e999, 1e999, NULL FROM t ORDER BY n DESC"
    first.write_text(live)
    empty.write_text("SELECT n FROM t WHERE n IS NULL")
    assert main(["check", str(suite)]) == 0
    first.write_text(live.replace("SELECT ", "SELECT DISTINCT "))
    assert main(["check", str(suite)]) == 1
    assert 'Expected only (1x)  [7, {"$blob": "0aff"}' in capsys.readouterr().out
    empty.write_text("SELECT missing FROM t")
    assert main(["check", str(suite)]) == 2 and "missing" in capsys.readouterr().out


@pytest.mark.parametrize("path", ["", "   ", "../report.sql", "/report.sql", "C:/reports/orders.sql"])
def test_each_signed_decision_needs_a_checkout_relative_path(reading, path):
    with pytest.raises(InputError, match="Decision 1:.*(maintained|relative)"):
        sign(selection(reading, path=path))


def test_signoff_replays_approved_evidence_and_requires_a_named_promise(reading):
    entry = selection(reading)
    with pytest.raises(InputError, match="decisions"):
        sign()
    for key in ("metric", "promise"):
        with pytest.raises(InputError, match=key):
            sign({**entry, key: " "})
    with pytest.raises(InputError, match="owner"):
        publish_suite({"name": "Metrics", "owner": " ", "decisions": [entry]})
    question = {**reading, "kind": "question", "text": "How should repeats count?", "answer": "Twice."}
    with pytest.raises(InputError, match="approved decisions"):
        sign({**entry, "record": question})
    reading["snapshot"]["evidence"]["a"]["all"][0]["count"] = 1
    with pytest.raises(InputError, match="Decision 1:.*does not reproduce"):
        sign(entry)


def test_superseded_decisions_cannot_promise_two_answers_for_the_same_report_and_fixture(reading):
    first = selection(reading)
    revised = selection({**reading, "accepted": "b"}, path="./reports/reading.sql")
    with pytest.raises(InputError, match=r"Decision 2: Decision 1 expects different rows.*same fixture"):
        sign(first, revised)
    another = approved({**reading["snapshot"], "cells": {"t": [{"n": "4"}, {"n": "4"}]}}, "b")
    numeric_equivalent = approved({**reading["snapshot"], "a": "SELECT CAST(n AS REAL) FROM t"})
    suite = json.loads(sign(first, selection(another), selection(numeric_equivalent)))
    assert [contract["expected"] for contract in suite["contracts"]] == [[[3], [3]], [[4]], [[3.0], [3.0]]]


def test_example_suite_checks_the_two_reports_in_the_readme(capsys):
    assert main(["check", str(ROOT / "examples/metric-suite.json"), "--root", str(ROOT)]) == 0
    output = capsys.readouterr().out
    assert "Orders per customer" in output and "Units sold by store" in output
    assert "2 passed, 0 failed, 0 errors." in output


def test_revised_file_and_bad_suite_inputs_fail_with_actionable_errors(reading, tmp_path, capsys):
    root = tmp_path / "checkout"
    root.mkdir()
    outside = tmp_path / "other.sql"
    outside.write_text(reading["snapshot"]["a"])
    (root / "report.sql").symlink_to(outside)
    suite = tmp_path / "suite.json"
    data = json.loads(sign(selection(reading, path="report.sql")))
    args = ["check", str(suite), "--root", str(root)]
    suite.write_text(json.dumps(data))
    assert main(args) == 2 and "inside the checkout" in capsys.readouterr().out
    (root / "report.sql").unlink()
    (root / "report.sql").write_text("DELETE FROM t")
    assert main(args) == 2 and "read-only SELECT" in capsys.readouterr().out
    for updates, diagnostic in [({"version": True}, "version"), ({"format": "room"}, "metric suite"),
                                ({"contracts": []}, "contracts"), ({"owner": None}, "owner")]:
        suite.write_text(json.dumps({**data, **updates}))
        assert main(args) == 2 and diagnostic in capsys.readouterr().err
    suite.write_text(json.dumps({**data, "contracts": [{**data["contracts"][0], "expected": [7]}]}))
    assert main(args) == 2 and "expected row" in capsys.readouterr().out
