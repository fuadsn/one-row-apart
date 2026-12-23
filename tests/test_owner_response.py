"""An owner returns one failed example, and its release lead can reproduce the decision."""

import base64
import io
import json
from collections import Counter
from copy import deepcopy
from dataclasses import replace
from datetime import datetime, timezone
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from types import SimpleNamespace

import pytest

from conftest import ROOT
from one_row_apart.cli import main
from one_row_apart.impact import Finding, ImpactReport, Reading, Suite, branch_impact
from one_row_apart.impact_report import render_impact, render_receipt, result_preview
from one_row_apart.owner_response import attach_responses, display_response, load_response, parse_response
from one_row_apart.reader import InputError, query_pair
from one_row_apart.studio import StudioHandler
from one_row_apart.suite import signed_fixture

SAMPLE = ROOT / "src/one_row_apart/studio_assets/branch-impact-example.html"


class Markup(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.elements = []
        self.feed(html.decode())

    def handle_starttag(self, tag, attrs):
        self.elements.append((tag, dict(attrs)))

    def tags(self, name):
        return [attrs for tag, attrs in self.elements if tag == name]


def worksheet_file(html):
    page = Markup(html)
    link, = [a for a in page.tags("a") if "download" in a]
    kind, content = link["href"].split(",", 1)
    assert kind == "data:text/html;base64" and link["download"].endswith("-review.html")
    assert not page.tags("script")
    return base64.b64decode(content, validate=True)


def returned_file(worksheet, action="request-fix", **fields):
    page = Markup(worksheet)
    form, = page.tags("form")
    proof, = [item["value"] for item in page.tags("input") if item.get("id") == "evidence"]
    return {"format": form["data-format"], "version": int(form["data-version"]), "evidence": json.loads(proof),
            "response": {"action": action, "reviewer": "Mira", "reason": "Explain this week's count to support.",
                         "responded_at": datetime.now(timezone.utc).isoformat(), **fields}}


def report_with_duplicates():
    contract = {"schema": "CREATE TABLE readings(n INTEGER, label TEXT)",
                "rows": {"readings": [{"n": 2**63 - 1, "label": "West <retail>"}] * 2}}
    sql = "SELECT n, label, x'00ff', 1e999, NULL FROM readings"
    distinct = sql.replace("SELECT", "SELECT DISTINCT")
    with signed_fixture(contract) as (db, fixture):
        run = query_pair(db, sql, distinct)
    suite = Suite("contracts/readings.json", "Store reports", "Sam & Jo", "2026-12-20T13:27:03+00:00")
    old = Reading(Counter(run.a), columns=run.columns_a, sql=sql)
    new = Reading(Counter(run.b), columns=run.columns_b, sql=distinct)
    finding = Finding(suite, "reports/readings.sql", "All readings", "Keep both readings.", fixture,
                      old.rows, old, new, 2, contract["schema"])
    return ImpactReport("main", "weekly", "a" * 40, "b" * 40, [suite], [finding])


@pytest.mark.parametrize("action,target,label", [
    ("request-fix", "[1, 0]", "Fix requested"),
    ("propose-expectation", "[1, 1]", "Replacement proposed"),
])
def test_builtin_owner_handoff_replays_and_explains_the_requested_result_outside_git(
    tmp_path, monkeypatch, capsys, action, target, label
):
    monkeypatch.chdir(tmp_path)
    worksheet = worksheet_file(SAMPLE.read_bytes())
    assert b"Ada" in worksheet and b"Empty table" in worksheet
    assert b"Units sold by store" not in worksheet and b"new forecast.sql" not in worksheet
    extra = {"replacement_promise": "Count each customer's joined row."} if action == "propose-expectation" else {}
    data = returned_file(worksheet, action, **extra)
    path = Path("returned.json")
    path.write_text(json.dumps(data))
    assert main(["response", str(path)]) == 0
    output = capsys.readouterr().out
    assert label in output and f"Requested row (1x)  {target}" in output
    assert "Ada" in output and "Signed only (1x)  [1, 0]" in output and "Proposed only (1x)  [1, 1]" in output
    assert "Customers with no orders count as zero." in output and data["response"]["reason"] in output
    assert data["evidence"]["head_commit"] in output and "both" in output.lower()
    receipt = render_receipt(parse_response(path.read_bytes())).decode()
    assert label in receipt and escape(data["response"]["reason"]) in receipt
    assert "contracts/customers.json" in receipt and "decision 1" in receipt
    assert "<script" not in receipt and "Download owner worksheet" not in receipt
    if extra:
        assert "customer&#x27;s joined row" in receipt


def test_each_response_binds_to_its_suite_position_and_exact_committed_evidence(tmp_path):
    report = report_with_duplicates()
    raw = returned_file(worksheet_file(render_impact(report)), "propose-expectation",
                        replacement_promise="Keep one reading.", reviewer="Sam & Jo")
    row = [2**63 - 1, "West <retail>", {"$blob": "00ff"}, {"$real": "+inf"}, None]
    assert raw["evidence"]["expected"] == raw["evidence"]["baseline"]["rows"] == [row, row]
    assert raw["evidence"]["proposed"]["rows"] == [row]
    path = tmp_path / "returned.json"
    path.write_text(json.dumps(raw))
    second = report.findings[0]
    first = replace(second, number=1)
    report.findings.insert(0, first)
    reply = (path, load_response(path))
    attach_responses(report, [reply, reply])
    assert first.response is None and second.response["replacement_promise"] == "Keep one reading."
    html = render_impact(report).decode()
    assert "1 of 2" in html and html.count("Download owner worksheet") == 1
    assert "Replacement proposed" in html and "Sam &amp; Jo" in html
    assert str(2**63 - 1) in html and "West &lt;retail&gt;" in html
    assert second.status == "New failure" and report.exit_code == 1

    for change, message in [
        ({"decision": 3}, "No failed decision"),
        ({"head_commit": "f" * 40}, "different revisions"),
        ({"merge_base": "e" * 40}, "different revisions"),
        ({"promise": "A different signed promise"}, "committed signed example"),
        ({"baseline": {**raw["evidence"]["baseline"], "sql": raw["evidence"]["baseline"]["sql"] + " "}},
         "committed signed example"),
    ]:
        path.write_text(json.dumps({**raw, "evidence": {**raw["evidence"], **change}}))
        with pytest.raises(InputError, match=message):
            attach_responses(report, [(path, load_response(path))])
    path.write_text(json.dumps({**raw, "response": {**raw["response"], "reason": "Different instruction"}}))
    with pytest.raises(InputError, match="Conflicting responses"):
        attach_responses(report, [(path, load_response(path))])


@pytest.mark.parametrize("field,value,message", [
    (("response", "action"), "waive", "fix request"),
    (("response", "reviewer"), "  ", "reviewer"),
    (("response", "reason"), "", "reason"),
    (("response", "responded_at"), "yesterday", "time zone"),
    (("response", "replacement_promise"), "Discard the signed behavior", "fix request"),
    (("evidence", "merge_base"), "main", "full Git commit IDs"),
    (("evidence", "decision"), True, "identify its decision"),
    (("evidence", "query_path"), "../readings.sql", "relative"),
    (("evidence", "proposed", "rows"), [[42]], "does not reproduce"),
    (("evidence", "baseline", "columns"), ["total"], "does not reproduce"),
])
def test_incomplete_answers_and_unreproducible_records_fail_cleanly(tmp_path, capsys, field, value, message):
    data = returned_file(worksheet_file(SAMPLE.read_bytes()))
    item = data
    for key in field[:-1]:
        item = item[key]
    item[field[-1]] = value
    path = tmp_path / "bad.json"
    path.write_text(json.dumps(data))
    assert main(["response", str(path)]) == 2
    assert message in capsys.readouterr().err


def test_replacement_needs_a_new_promise_and_a_failed_result():
    data = returned_file(worksheet_file(SAMPLE.read_bytes()), "propose-expectation")
    with pytest.raises(InputError, match="replacement_promise"):
        parse_response(json.dumps(data).encode())
    data["response"]["replacement_promise"] = "Count each customer."
    data["evidence"]["expected"] = data["evidence"]["proposed"]["rows"]
    with pytest.raises(InputError, match="must differ"):
        parse_response(json.dumps(data).encode())


def test_only_reproducible_failures_can_be_handed_to_an_owner():
    report = report_with_duplicates()
    broken, = report.findings
    report.findings = [replace(broken, before=broken.after),  # existing failure
                       replace(broken, after=broken.before),  # held
                       replace(broken, expected=broken.after.rows),  # restored
                       replace(broken, after=Reading(None, "File removed"))]
    worksheet = worksheet_file(render_impact(report))
    assert b"Existing failure" in worksheet
    assert b"File removed" not in worksheet


def test_an_empty_replacement_is_replayable_when_the_query_changes_shape():
    report = report_with_duplicates()
    original, = report.findings
    sql = "SELECT label FROM readings WHERE 0"
    report.findings = [replace(original, after=Reading(Counter(), columns=("label",), sql=sql))]
    worksheet = worksheet_file(render_impact(report))
    data = returned_file(worksheet, "propose-expectation", replacement_promise="Suppress this reading.")
    receipt = parse_response(json.dumps(data).encode())
    assert receipt.finding.expected == original.expected
    assert receipt.finding.after.rows == {} and receipt.finding.after.columns == ("label",)
    assert "Requested result is empty." in display_response(receipt)
    assert b"Empty result" in render_receipt(receipt)


def test_the_preview_surfaces_a_single_changed_count_in_a_long_result():
    before = Counter({(n,): 1 for n in range(100)})
    after = Counter(before)
    after[(99,)] += 1
    preview = result_preview("Proposed result", after, before, ("reading",))
    assert preview.index("[99]</code> × 2") < preview.index("[0]</code>")
    assert "98 more distinct rows" in preview


def studio_upload(data, query=""):
    raw = json.dumps(data).encode()
    request = (f"POST /api/owner-response{query} HTTP/1.0\r\nHost: localhost:8765\r\n"
               f"Content-Type: application/json\r\nContent-Length: {len(raw)}\r\n\r\n").encode() + raw
    sent = bytearray()
    stream = SimpleNamespace(makefile=lambda *args: io.BytesIO(request), sendall=sent.extend)
    StudioHandler(stream, ("127.0.0.1", 1234), SimpleNamespace(server_port=8765))
    return sent.split(b"\r\n\r\n", 1)


def test_studio_upload_returns_a_replayed_html_receipt_or_an_actionable_error():
    data = returned_file(worksheet_file(render_impact(report_with_duplicates())))
    headers, body = studio_upload(data)
    assert b"200 OK" in headers and b'attachment; filename="owner-receipt.html"' in headers
    assert b"Fix requested" in body and b"9223372036854775807" in body
    data["evidence"]["proposed"]["rows"] = []
    headers, body = studio_upload(data)
    assert b"400 Bad Request" in headers and "does not reproduce" in json.loads(body)["error"]


def test_a_conflicting_batch_leaves_the_report_unanswered(tmp_path):
    report = report_with_duplicates()
    data = returned_file(worksheet_file(render_impact(report)))
    first, second = tmp_path / "first.json", tmp_path / "second.json"
    first.write_text(json.dumps(data))
    data["response"]["reason"] = "A later instruction arrived."
    second.write_text(json.dumps(data))
    with pytest.raises(InputError, match="Conflicting responses"):
        attach_responses(report, ((path, load_response(path)) for path in (first, second)))
    assert report.findings[0].response is None


def test_returned_worksheet_attaches_to_real_branch_replay_and_preserves_coverage(metric_branch, tmp_path, capsys):
    ancestor, tip = metric_branch
    report = branch_impact("main", "weekly")
    original = returned_file(worksheet_file(render_impact(report)))
    assert original["evidence"]["merge_base"] == ancestor and original["evidence"]["head_commit"] == tip
    path = tmp_path / "Mira.json"
    path.write_text(json.dumps(original))
    dest = tmp_path / "reviewed"
    args = ["impact", "--base", "main", "--head", "weekly", "--response", str(path), "--out", str(dest)]
    assert main(args) == 1
    assert "Fix requested · Mira" in capsys.readouterr().out
    html = (dest / "impact.html").read_text()
    assert "1 of 1" in html and "Fix requested" in html and "forecast.sql (added)" in html and "Held" in html
    headers, body = studio_upload(original, "?base=main&head=weekly&suite=contracts")
    assert b'attachment; filename="reviewed-impact.html"' in headers and body.decode() == html
    changed = deepcopy(original)
    changed["evidence"]["expected"] = []
    path.write_text(json.dumps(changed))
    assert main(args) == 2
    assert "committed signed example" in capsys.readouterr().err and not (tmp_path / "reviewed-2").exists()
