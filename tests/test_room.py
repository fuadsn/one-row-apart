"""A room file carries independent drafts, review records and the reviewer's place."""

import copy
import json
from http.server import ThreadingHTTPServer

import pytest

from one_row_apart.cli import main
from one_row_apart.reader import InputError
from one_row_apart.room import FORMAT, MAX_ENTRIES, ROOM_BYTES, load_room, review_record, review_room, room_file
from one_row_apart.workspace import compare_draft, prepare_draft


def room(*items, selected=0):
    return {"format": FORMAT, "version": 1, "name": "Order metrics",
            "handoff": {"to": "Ren", "note": "Please answer the second question."},
            "selected": selected, "items": list(items)}


def checked(**changes):
    draft = {"schema": "CREATE TABLE readings(n INTEGER, label DEFAULT 'absent', data BLOB)",
             "a": "SELECT n, label, data FROM readings", "b": "SELECT DISTINCT n, label, data FROM readings",
             "cells": {"readings": [{"n": "9223372036854775807", "label": "", "data": '{"$blob":"00ff"}'},
                                    {"n": "9223372036854775807", "data": '{"$blob":"00ff"}'},
                                    {"n": "null", "label": "null"}]}, **changes}
    result = compare_draft("run", prepare_draft(draft), draft)
    return {**draft, "evidence": result["evidence"]}


def decision(snapshot):
    return {"kind": "decision", "accepted": "a", "query_path": "reports/readings.sql",
            "note": "Every observation counts.", "snapshot": snapshot}


def question(snapshot):
    return {"kind": "question", "text": "Should the missing label count?", "answer": "", "snapshot": snapshot}


def test_room_keeps_decisions_questions_and_the_current_draft_independent(tmp_path):
    first = checked()
    second = checked(cells={"readings": [{"n": "7"}, {"n": "7"}]})
    match = checked(b=first["a"], cells={"readings": [{"n": "null"}]})
    missed = compare_draft("find", prepare_draft(match), match)["attempts"]
    records = [decision(first), {**decision(second), "accepted": "b", "note": "Count each reading once."},
               question(match), {**question(first), "answer": "Yes, count the missing label."}]
    broken = {**second, "b": "SELECT unfinished", "cells": {"readings": [{"n": "in progress"}]}}
    del broken["evidence"]
    data = room({"title": "Daily readings", **broken, "records": records},
                {"title": "Same report", **match, "miss": missed, "records": []}, selected=1)
    path = tmp_path / "reading room.json"
    original = room_file(data)
    path.write_bytes(original)
    opened = load_room(path)
    assert opened["selected"] == 1 and opened["handoff"] == data["handoff"]
    item, searched = opened["items"]
    assert item["b"] == "SELECT unfinished" and item["cells"] == broken["cells"]
    assert list(item["tables"]["readings"]) == ["n", "label", "data"]
    assert item["records"] == records and "evidence" not in item
    assert item["records"][0]["snapshot"]["evidence"]["a"]["only"] == [
        {"values": ["9223372036854775807", '"absent"', '{"$blob": "00ff"}'], "count": 1}]
    assert searched["miss"] == missed and not searched["evidence"]["different"]
    assert room_file(opened) == original


def test_room_preserves_branch_provenance_unpaired_files_and_unsearched_drafts(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    pair = {"title": "reports/new.sql", "path": "reports/new.sql", "old_path": "reports/old.sql",
            "schema": "CREATE TABLE t(n)", "a": "SELECT n FROM t", "b": "SELECT 1", "records": []}
    skipped = {"title": "added.sql", "path": "added.sql", "status": "Skipped",
               "detail": "Added on the branch.", "records": []}
    error = {**skipped, "title": "wide.sql", "status": "Error", "detail": "SQL exceeds the byte limit."}
    data = {**room(pair, skipped, error, selected=2), "base": "main", "head": "release/orders",
            "ancestor": "1" * 40, "tip": "2" * 40, "schema_path": "db/schema.sql"}
    opened = review_room(json.loads(room_file(data)), opening=True)
    assert opened == data and "cells" not in opened["items"][0]
    assert review_room(room(selected=None))["items"] == []


def test_preserve_unverified_question_and_repairable_cell_error():
    draft = {"schema": "CREATE TABLE t(n)", "a": "SELECT n FROM t", "b": "SELECT 1",
             "cells": {"t": [{"n": "partially typed"}]}, "error": "Enter a JSON literal."}
    data = room({"title": "In progress", **draft, "records": [question(draft)]})
    item = review_room(data, opening=True)["items"][0]
    assert item["tables"]["t"] == ("n",)
    assert item["error"] == draft["error"]
    assert item["records"][0]["snapshot"] == draft
    assert "evidence" not in item
    broken = {**draft, "schema": "CREATE TABLE"}
    item = review_room(room({"title": "Still typing", **broken, "records": []}), opening=True)["items"][0]
    assert item["schema"] == broken["schema"] and item["tables"] == {}


def test_new_questions_capture_pending_sqlite_results_or_the_evaluation_error():
    proof = checked()
    expected = proof.pop("evidence")
    assert review_record(question(proof), capture=True)["snapshot"]["evidence"] == expected
    invalid = {**proof, "b": "SELECT missing FROM readings"}
    saved = review_record(question(invalid), capture=True)["snapshot"]
    assert "missing" in saved["error"] and "evidence" not in saved and saved["cells"] == proof["cells"]


@pytest.mark.parametrize("change,reason", [
    ({"format": "sql-contract"}, "review room"),
    ({"version": True}, "version"),
    ({"version": 2}, "version"),
    ({"name": "  "}, "name"),
    ({"handoff": []}, "to, note"),
    ({"head": "main"}, "ancestor"),
    ({"items": [{}]}, "records"),
    ({"selected": 1}, "resume"),
    ({"selected": False}, "resume"),
])
def test_reject_malformed_or_future_rooms(change, reason):
    item = {"title": "One report", "schema": "", "a": "", "b": "", "records": []}
    with pytest.raises(InputError, match=reason):
        review_room({**room(item), **change}, opening=True)


@pytest.mark.parametrize("target", ["current", "decision", "question"])
def test_changed_or_invented_saved_evidence_is_rejected_with_its_location(target):
    proof = checked()
    saved = copy.deepcopy(proof)
    saved["evidence"]["a"]["only"][0]["count"] = 99
    record = question(saved) if target == "question" else decision(saved)
    item = {"title": "Readings", **(saved if target == "current" else proof),
            "records": [] if target == "current" else [record]}
    with pytest.raises(InputError, match=r"Comparison 1 \(Readings\).*does not reproduce") as error:
        review_room(room(item), opening=True)
    if target != "current":
        assert "Record 1" in str(error.value)


@pytest.mark.parametrize("change,reason", [
    ({"kind": "other"}, "kind"),
    ({"accepted": "x"}, "baseline or proposed"),
    ({"query_path": "../other.sql"}, "relative"),
    ({"snapshot": {"a": "", "b": "", "schema": ""}}, "fixture"),
    ({"kind": "question", "text": " ", "answer": ""}, "question"),
])
def test_invalid_record_reports_an_actionable_error(change, reason):
    with pytest.raises(InputError, match=reason):
        review_record({**decision(checked()), **change})


def test_decision_requires_a_verified_difference():
    match = checked(cells={})
    assert review_record(question(match))["snapshot"]["evidence"]["different"] is False
    with pytest.raises(InputError, match="verified difference"):
        review_record(decision(match))
    del match["evidence"]
    with pytest.raises(InputError, match="verified difference"):
        review_record(decision(match))


@pytest.mark.parametrize("field,value", [("cells", []), ("cells", {"t": [{"n": 10}]}),
                                         ("miss", 0), ("miss", 65), ("miss", True)])
def test_bad_draft_shape_or_search_count_cannot_enter_a_room(field, value):
    with pytest.raises(InputError, match="Comparison 1"):
        review_room(room({"title": "Sample", "schema": "", "a": "", "b": "", "records": [], field: value}))


def test_room_limits_apply_to_the_saved_file_and_replay_work(tmp_path):
    item = {"title": "Draft", "schema": "", "a": "", "b": "", "records": []}
    many = room(*[item] * MAX_ENTRIES)
    assert len(review_room(many)["items"]) == MAX_ENTRIES
    many["items"][0] = {**item, "records": [{}]}
    with pytest.raises(InputError, match="combined"):
        review_room(many)
    with pytest.raises(InputError, match="8 MiB"):
        room_file(room({**item, "title": "x" * ROOM_BYTES}))
    path = tmp_path / "too-large.json"
    with path.open("wb") as file:
        file.truncate(ROOM_BYTES + 1)
    with pytest.raises(InputError, match="8 MiB"):
        load_room(path)


def test_cli_opens_a_room_outside_git_and_keeps_the_file_read_only(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    path = tmp_path / "handoff.json"
    path.write_bytes(room_file(room({"title": "Reading count", **checked(), "records": [decision(checked())]})))
    before = path.read_bytes()
    served = []
    monkeypatch.setattr(ThreadingHTTPServer, "serve_forever", lambda server: served.append(server.workspace))
    assert main(["studio", "--no-browser", "--room", str(path)]) == 0
    assert served == [load_room(path)] and path.read_bytes() == before
    for invalid in [["--room", str(path), "--head", "HEAD"], ["--room", "missing.json"]]:
        assert main(["studio", "--no-browser", *invalid]) == 2
        assert capsys.readouterr().err
    path.write_text("{")
    assert main(["studio", "--no-browser", "--room", str(path)]) == 2
    assert len(served) == 1
