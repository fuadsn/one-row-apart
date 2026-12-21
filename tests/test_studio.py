import io
import json
import subprocess
import sys
from contextlib import closing
from http.client import HTTPConnection
from urllib.parse import urlsplit
from zipfile import ZipFile

import pytest

from one_row_apart.cli import main


def request(url, method, path, body=None, headers=None):
    with closing(HTTPConnection(urlsplit(url).netloc, timeout=10)) as conn:
        conn.request(method, path, body, headers or {})
        response = conn.getresponse()
        return response.status, response.headers, response.read()


def post(url, action, data, status=200):
    actual, headers, body = request(url, "POST", "/api/" + action, json.dumps(data).encode(),
                                    {"Content-Type": "application/json"})
    assert actual == status, body
    if headers.get_content_type() == "application/zip":
        assert headers["Content-Disposition"] == 'attachment; filename="sql-contract.zip"'
        return ZipFile(io.BytesIO(body))
    return json.loads(body)


SAMPLE = {"schema": "CREATE TABLE t(x INTEGER);", "a": "SELECT x FROM t",
          "b": "SELECT DISTINCT x FROM t", "cells": {"t": [{"x": "1"}, {"x": "1"}]}}


def test_studio_serves_its_own_assets_and_six_editable_examples(studio_url):
    status, headers, page = request(studio_url, "GET", "/")
    assert status == 200 and headers.get_content_type() == "text/html"
    assert b"One Row Apart" in page and b"/studio.js" in page and b"/studio.css" in page
    assert b'href="/impact/example"' in page
    status, headers, example = request(studio_url, "GET", "/impact/example")
    assert status == 200 and headers.get_content_type() == "text/html"
    assert b"Orders per customer" in example and b"Units sold by store" in example
    for path, mime in [("/studio.js", "text/javascript"), ("/signoff.js", "text/javascript"),
                       ("/studio.css", "text/css")]:
        status, headers, body = request(studio_url, "GET", path)
        assert status == 200 and headers.get_content_type() == mime and body
    items = json.loads(request(studio_url, "GET", "/api/workspace")[2])["items"]
    assert len(items) == 6
    demo = items[0]
    assert demo["cells"]["customers"][0]["name"] == '"Ada"'
    for item in items:
        result = post(studio_url, "run" if "cells" in item else "find", item)
        assert result["evidence"]["different"]


def test_search_miss_live_edit_and_multiplicities(studio_url):
    draft = {**SAMPLE, "b": SAMPLE["a"]}
    miss = post(studio_url, "find", draft)
    assert 0 < miss["attempts"] <= 64 and "evidence" not in miss and "cells" not in miss
    matched = post(studio_url, "run", draft)["evidence"]
    assert not matched["different"] and matched["a"]["only"] == []
    found = post(studio_url, "find", SAMPLE)
    assert found["evidence"]["different"]
    rerun = post(studio_url, "run", {**SAMPLE, "cells": found["cells"]})
    assert rerun["evidence"] == found["evidence"]
    diff = post(studio_url, "run", SAMPLE)["evidence"]
    assert diff["a"] == {"columns": ["x"], "total": 2, "all": [{"values": ["1"], "count": 2}],
                         "only": [{"values": ["1"], "count": 1}]}


def test_minimizing_revisits_a_foreign_key_and_can_reach_an_empty_database(studio_url):
    draft = {"schema": "CREATE TABLE parent(id INTEGER PRIMARY KEY);"
                       "CREATE TABLE child(p REFERENCES parent);",
             "a": "SELECT id FROM parent WHERE id=1", "b": "SELECT id FROM parent WHERE 0",
             "cells": {"parent": [{"id": "1"}, {"id": "2"}], "child": [{"p": "2"}]}}
    result = post(studio_url, "minimize", draft)
    assert result["removed"] == 2 and result["cells"] == {"parent": [{"id": "1"}], "child": []}
    assert result["evidence"] == post(studio_url, "run", {**draft, "cells": result["cells"]})["evidence"]
    assert post(studio_url, "minimize", {**draft, "cells": result["cells"]})["removed"] == 0
    empty = post(studio_url, "minimize", {**draft, "a": "SELECT 1", "b": "SELECT 2"})
    assert empty["removed"] == 3 and empty["cells"] == {"parent": [], "child": []}


@pytest.mark.parametrize("action,delta,diagnostic", [
    ("run", {"a": "SELECT absent FROM t"}, "absent"),
    ("run", {"cells": {"t": [{"x": "not a literal"}]}}, "row 1, x"),
    ("run", {"cells": {"t": [{"x": "9223372036854775808"}]}}, "SQLite number"),
    ("run", {"cells": {"missing": []}}, "declared table"),
    ("minimize", {"cells": {}}, "difference"),
    ("export", {"accepted": "b", "cells": {}}, "different results"),
    ("export", {"accepted": "other"}, "Choose"),
    ("export", {"accepted": "a", "query_path": "../query.sql"}, "relative"),
])
def test_studio_explains_invalid_edits_and_can_run_again(studio_url, action, delta, diagnostic):
    assert diagnostic in post(studio_url, action, {**SAMPLE, **delta}, 400)["error"]
    assert post(studio_url, "run", SAMPLE)["evidence"]["different"]


def test_default_null_blob_and_full_width_integer_survive_the_browser_wire_format(studio_url):
    draft = {"schema": "CREATE TABLE t(id INTEGER PRIMARY KEY, val DEFAULT 7, data BLOB)",
             "a": "SELECT id, val, data, 1e999 FROM t ORDER BY id", "b": "SELECT 0 WHERE 0",
             "cells": {"t": [{"id": "9223372036854775807", "val": "", "data": '{"$blob":"ff"}'},
                             {"id": "1", "val": "null"}]}}
    result = post(studio_url, "run", draft)
    expected = [['1', 'null', 'null', '{"$real": "+inf"}'],
                ['9223372036854775807', '7', '{"$blob": "ff"}', '{"$real": "+inf"}']]
    assert [row["values"] for row in result["evidence"]["a"]["all"]] == expected
    assert post(studio_url, "run", {**draft, "cells": result["cells"]})["evidence"] == result["evidence"]


@pytest.mark.parametrize("side", ["a", "b"])
def test_export_freezes_the_chosen_result_and_checks_the_maintained_file(studio_url, tmp_path, side):
    sql = tmp_path / "maintained.sql"
    draft = {**SAMPLE, "title": "Repeated observations", "accepted": side, "note": "Keep the chosen count.",
             "query_path": sql.name, "expected": [["invented in browser"]]}
    dest = tmp_path / "download"
    with post(studio_url, "export", draft) as archive:
        archive.extractall(dest)
    assert (dest / "approved.sql").read_text() == draft[side]
    decision = json.loads((dest / "decision.json").read_text())
    assert decision["accepted"] == side and decision["note"] == draft["note"]
    assert decision["expected"] == ([[1], [1]] if side == "a" else [[1]])
    runner = [sys.executable, "-I", "-S", str(dest / "test_sql_contract.py")]

    def run(*args):
        return subprocess.run([*runner, *args], cwd=tmp_path, text=True, capture_output=True)

    assert run().returncode != 0  # a missing maintained file cannot pass against the snapshot
    sql.write_text(draft[side])
    assert run().returncode == 0
    sql.write_text(draft["b" if side == "a" else "a"])
    failed = run()
    assert failed.returncode == 1 and "only (1x)  [1]" in failed.stderr
    assert run(dest / "approved.sql").returncode == 0


def test_snapshot_contract_keeps_special_sqlite_values_and_multiset_semantics(studio_url, tmp_path):
    draft = {**SAMPLE, "a": "SELECT x, x'ff', -1e999, NULL FROM t ORDER BY x",
             "b": "SELECT 0", "cells": {"t": [{"x": "9223372036854775807"}, {"x": "1"}]},
             "accepted": "a"}
    with post(studio_url, "export", draft) as archive:
        archive.extractall(tmp_path)
    command = [sys.executable, "-I", "-S", str(tmp_path / "test_sql_contract.py")]
    assert subprocess.run(command, capture_output=True).returncode == 0
    alternate = tmp_path / "alternate.sql"
    alternate.write_text("SELECT CASE x WHEN 1 THEN 1.0 ELSE x END, x'ff', -1e999, NULL FROM t ORDER BY x DESC")
    assert subprocess.run([*command, alternate], capture_output=True).returncode == 0


def test_pytest_collects_two_approved_contracts_in_one_checkout(studio_url, tmp_path):
    for side in ("a", "b"):
        path = f"report-{side}.sql"
        (tmp_path / path).write_text(SAMPLE[side])
        with post(studio_url, "export", {**SAMPLE, "accepted": side, "query_path": path}) as archive:
            archive.extractall(tmp_path / f"contract_{side}")
    result = subprocess.run([sys.executable, "-m", "pytest", "-q"], cwd=tmp_path,
                            text=True, capture_output=True)
    assert result.returncode == 0 and "2 passed" in result.stdout


def test_ui_routes_are_local_scoped_and_request_size_is_bounded(studio_url):
    for headers in ({"Host": "different.invalid"}, {"Origin": "https://different.invalid"}):
        assert request(studio_url, "GET", "/api/workspace", headers=headers)[0] == 403
    assert request(studio_url, "GET", "/README.md")[0] == 404
    assert request(studio_url, "POST", "/api/run", b"{}")[0] == 415
    assert request(studio_url, "POST", "/api/run", b"", {
        "Content-Type": "application/json", "Content-Length": str(1024 * 1024 + 1)})[0] == 413
    assert request(studio_url, "POST", "/api/run", b"{", {"Content-Type": "application/json"})[0] == 400


def test_room_download_reopens_through_http_and_keeps_its_own_size_limit(studio_url):
    proof = {**SAMPLE, "evidence": post(studio_url, "run", SAMPLE)["evidence"]}
    record = post(studio_url, "record", {"kind": "decision", "accepted": "b", "snapshot": proof})
    room = {"format": "one-row-apart.room", "version": 1, "name": "Multiplicity", "selected": 0,
            "handoff": {"to": "", "note": "x" * (1024 * 1024)},
            "items": [{"title": "Pairs", **proof, "records": [record]}]}
    headers = {"Content-Type": "application/json"}
    status, response, payload = request(studio_url, "POST", "/api/room/save", json.dumps(room), headers)
    assert status == 200 and response.get_content_type() == "application/json"
    assert response["Content-Disposition"] == 'attachment; filename="review-room.json"'
    assert json.loads(payload) == room
    status, _, opened = request(studio_url, "POST", "/api/room/open", payload, headers)
    assert status == 200 and json.loads(opened)["items"][0] == {**room["items"][0], "tables": {"t": ["x"]}}
    assert post(studio_url, "room/open", {"format": "other"}, 400)["error"]
    for action in ("room/open", "room/save"):
        assert request(studio_url, "POST", "/api/" + action, b"", {
            **headers, "Content-Length": str(8 * 1024 * 1024 + 1)})[0] == 413
    assert request(studio_url, "GET", "/room.js")[1].get_content_type() == "text/javascript"


def test_historical_contract_export_requires_the_exact_recorded_results(studio_url):
    saved = post(studio_url, "run", SAMPLE)["evidence"]
    changed = {**SAMPLE, "b": "SELECT 17", "accepted": "a", "evidence": saved}
    assert "does not reproduce" in post(studio_url, "export", changed, 400)["error"]
    with post(studio_url, "export", {**changed, "b": SAMPLE["b"]}) as archive:
        assert json.loads(archive.read("decision.json"))["expected"] == [[1], [1]]


def test_metric_signoff_download_uses_the_replayed_rows_and_serves_a_suite_file(studio_url):
    proof = {**SAMPLE, "evidence": post(studio_url, "run", SAMPLE)["evidence"]}
    record = post(studio_url, "record", {"kind": "decision", "accepted": "b", "snapshot": proof})
    entry = {"comparison": "Two observations", "metric": "Distinct readings", "promise": "Count repeats once.",
             "query_path": "reports/reading.sql", "record": record, "expected": [[999]]}
    data = {"name": "Reading metrics", "owner": "Rina", "decisions": [entry]}
    status, headers, body = request(studio_url, "POST", "/api/suite", json.dumps(data),
                                    {"Content-Type": "application/json"})
    assert status == 200 and headers.get_content_type() == "application/json"
    assert headers["Content-Disposition"] == 'attachment; filename="metric-suite.json"'
    contract, = json.loads(body)["contracts"]
    assert contract["expected"] == [[1]] and contract["rows"] == {"t": [{"x": 1}, {"x": 1}]}
    entry["record"]["snapshot"]["cells"] = {"t": [{"x": "3"}]}
    assert "does not reproduce" in post(studio_url, "suite", data, 400)["error"]


def test_studio_opens_and_downloads_the_same_branch_impact_review(metric_branch, studio_url):
    route = "/impact?base=main&head=weekly&suite=contracts"
    status, headers, body = request(studio_url, "GET", route)
    assert status == 200 and headers.get_content_type() == "text/html"
    assert b"Orders per customer" in body and b"Sam &amp; Jo" in body
    assert headers.get("Content-Disposition") is None
    status, headers, download = request(studio_url, "GET", route + "&download=1")
    assert status == 200 and headers["Content-Disposition"] == 'attachment; filename="impact.html"'
    assert download == body
    status, _, error = request(studio_url, "GET", "/impact?base=nonexistent")
    assert status == 400 and b"Review could not start" in error and b"nonexistent" in error


@pytest.mark.parametrize("args,message", [(["--port", "65536"], "--port"), (["--head", "HEAD"], "--base"),
                                          (["--base", "main"], "--schema")])
def test_invalid_launch_inputs_exit_before_serving(args, message, capsys):
    assert main(["studio", "--no-browser", *args]) == 2
    assert message in capsys.readouterr().err
