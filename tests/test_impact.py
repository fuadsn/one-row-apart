"""Owners can take a branch's signed examples and both SQLite outcomes out of Git."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import EXAMPLE, QUERY, ROOT, commit, git
from one_row_apart.cli import main
from one_row_apart.impact import branch_impact
from one_row_apart.impact_report import render_impact


def write_suite(path, *contracts, owner="Rina"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"format": "one-row-apart.metric-suite", "version": 1,
                                "name": "Daily reports", "owner": owner, "signed_at": "2026-12-21T00:00:00Z",
                                "contracts": contracts}))


def test_two_owners_get_their_branch_impact_and_evidence_in_a_single_file(metric_branch, tmp_path, monkeypatch):
    ancestor, tip = metric_branch
    dest = tmp_path / "release review"
    command = [sys.executable, "-m", "one_row_apart", "impact", "--base", "main", "--head", "weekly",
               "--out", str(dest)]
    result = subprocess.run(command, cwd="reports", env={**os.environ, "PYTHONPATH": str(ROOT / "src")},
                            text=True, capture_output=True)
    assert result.returncode == 1 and not result.stderr
    assert "New failure  Orders per customer · Mira" in result.stdout
    assert "Held  Units sold by store · Sam & Jo" in result.stdout
    assert "1 new failure, 0 existing failures, 1 held, 0 restored, 0 errors, 1 uncovered." in result.stdout
    page, = dest.iterdir()
    assert page.name == "impact.html"
    copy = shutil.copyfile(page, tmp_path / "review for owners.html")
    monkeypatch.chdir(tmp_path)
    html = copy.read_text()
    for expected in (ancestor, tip, "contracts/customers.json", "contracts/retail/sales.json",
                     "Mira", "Sam &amp; Jo", "Customers with no orders count as zero.", "Ada", "Empty table",
                     '<th scope="col">order_count</th>', "<code>0</code></td><td>1</td><td>1</td><td>0</td>",
                     "<code>1</code></td><td>0</td><td>0</td><td>1</td>",
                     "Units sold by store", "Only the store that made the sale gets credit",
                     "reports/new forecast.sql (added)"):
        assert expected in html
    assert "<script" not in html and "stylesheet" not in html and "uncommitted" not in html


def test_suite_directories_and_files_overlap_without_counting_a_promise_twice(metric_branch, tmp_path, capsys):
    args = ["impact", "--base", "main", "--head", "weekly", "--out", str(tmp_path / "release"),
            "--suite", "contracts/retail/sales.json", "--suite", "./contracts/retail"]
    assert main(args) == 0
    output = capsys.readouterr().out
    assert output.count("Held  Units sold by store") == 1
    assert f"Uncovered  {QUERY}" in output and "2 uncovered" in output
    first = tmp_path / "release/impact.html"
    saved = first.read_bytes()
    assert main(args) == 0
    assert saved == (tmp_path / "release-2/impact.html").read_bytes() == first.read_bytes()


def test_signed_path_with_any_extension_preserves_sqlite_multiplicities_and_full_width_values(repo):
    path = Path("reports/readings.query")
    base_sql = "SELECT n, tag, x'0aff', 1e999, NULL FROM readings"
    path.write_text(base_sql)
    maximum = 2**63 - 1
    row = {"n": maximum, "tag": "A <daily> & B"}
    result = [maximum, row["tag"], {"$blob": "0aff"}, {"$real": "+inf"}, None]
    contract = {"metric": "All readings", "promise": "Keep both observations.", "query_path": str(path),
                "schema": "CREATE TABLE readings(n INTEGER, tag TEXT)", "rows": {"readings": [row, row]},
                "expected": [result, result]}
    write_suite(Path("contracts/readings.json"), contract, {**contract, "metric": "Distinct", "expected": [result]},
                {**contract, "metric": "Three readings", "expected": [result] * 3})
    commit("Sign three independent examples")
    git("switch", "-qc", "distinct")
    path.write_text(base_sql.replace("SELECT", "SELECT DISTINCT"))
    commit("Collapse duplicate readings")
    report = branch_impact("main", "HEAD")
    assert [f.status for f in report.findings] == ["New failure", "Restored", "Existing failure"]
    assert not report.uncovered and report.exit_code == 1
    html = render_impact(report).decode()
    assert str(maximum) in html and "$blob" in html and "$real" in html
    assert "A &lt;daily&gt; &amp; B" in html and "<daily>" not in html
    assert "</code></td><td>2</td><td>2</td><td>1</td>" in html


@pytest.mark.parametrize("change,message", [
    ("removed", "removed the signed report"), ("moved", "Moved to reports/renamed.sql"),
    ("invalid-sql", "missing_column"), ("link", "regular SQL file"),
])
def test_unreadable_proposed_reports_keep_the_signed_and_merge_base_rows(repo, change, message):
    contract = json.loads((ROOT / "examples/metric-suite.json").read_bytes())["contracts"][0]
    write_suite(Path("contracts/orders.json"), {**contract, "query_path": str(QUERY)})
    commit("Sign order counts")
    git("switch", "-qc", "proposed")
    if change == "moved":
        QUERY.rename(QUERY.with_name("renamed.sql"))
    elif change == "invalid-sql":
        QUERY.write_text("SELECT missing_column FROM customers")
    else:
        QUERY.unlink()
        if change == "link":
            QUERY.symlink_to(EXAMPLE / "b.sql")
    commit("Change the maintained report")
    report = branch_impact("main", "proposed")
    finding, = report.findings
    assert report.exit_code == 2 and finding.status == "Check error"
    assert message in finding.after.error and finding.after.rows is None
    assert finding.before.rows == finding.expected == {(1, 0): 1}
    assert finding.fixture["customers"][0]["name"] == "Ada"
    if change == "moved":
        assert report.uncovered == [f"{QUERY} → reports/renamed.sql"]


def test_repaired_and_empty_results_with_no_affected_promises_on_an_identical_branch(repo):
    contract = {"schema": "CREATE TABLE t(n)", "query_path": str(QUERY), "metric": "Empty orders",
                "promise": "An empty table yields no customers.", "rows": {}, "expected": []}
    QUERY.write_text("SELECT 7")
    write_suite(Path("contracts/empty.json"), contract)
    commit("Keep an unfulfilled empty-result promise")
    unchanged = branch_impact("main", "main")
    assert unchanged.exit_code == 0 and not unchanged.findings and not unchanged.uncovered
    assert "No signed promises matched" in render_impact(unchanged).decode()
    git("switch", "-qc", "empty")
    QUERY.write_text("SELECT n FROM t")
    commit("Restore the empty report")
    fixed = branch_impact("main", "empty")
    finding, = fixed.findings
    assert fixed.exit_code == 0 and finding.status == "Restored"
    assert finding.after.rows == {} and finding.fixture == {"t": []}


def test_bad_suites_report_errors_alongside_valid_findings(repo, tmp_path, capsys):
    contract = json.loads((ROOT / "examples/metric-suite.json").read_bytes())["contracts"][0]
    good = {**contract, "query_path": str(QUERY)}
    write_suite(Path("contracts/orders.json"), good, {**good, "rows": {"unknown": []}}, {})
    Path("contracts/broken.json").write_text("invalid JSON")
    commit("Track one valid decision and incomplete suites")
    git("switch", "-qc", "counts")
    QUERY.write_bytes((EXAMPLE / "b.sql").read_bytes())
    commit("Change the order count")
    report = branch_impact("main", "HEAD", ["contracts", "missing"])
    assert report.exit_code == 2 and report.findings[0].status == "New failure"
    assert len(report.problems) == 4
    errors = "\n".join(report.problems)
    for text in ("'missing' in the merge base", "contracts/broken.json", "decision 2 (Rina)",
                 "declared table names", "decision 3 (Rina)"):
        assert text in errors
    out = tmp_path / "invalid"
    for args in (["--base", "no-such-branch"], ["--base", "main", "--suite", "../elsewhere.json"]):
        assert main(["impact", *args, "--out", str(out)]) == 2
        assert capsys.readouterr().err and not out.exists()


def test_changed_projection_preserves_both_row_shapes_and_leaves_untouched_reports_out(repo):
    contract = json.loads((ROOT / "examples/metric-suite.json").read_bytes())["contracts"][0]
    archived = Path("reports/archive.sql")
    archived.write_text("SELECT unfinished_metric")
    write_suite(Path("weekly.json"), {**contract, "query_path": str(QUERY)},
                {**contract, "metric": "Archived", "query_path": str(archived)})
    commit("Keep signed reports at the repository root")
    git("switch", "-qc", "fewer-columns")
    QUERY.write_text("SELECT id FROM customers")
    commit("Remove the count column")
    report = branch_impact("main", "HEAD", ["."])
    finding, = report.findings
    assert finding.status == "New failure" and report.exit_code == 1
    html = render_impact(report).decode()
    assert "<code>[1, 0]</code>" in html and "<code>[1]</code>" in html and "Archived" not in html


def test_a_query_over_budget_cannot_consume_the_other_revisions_run(repo):
    contract = {"metric": "Daily total", "promise": "The total is one.", "query_path": str(QUERY),
                "schema": "CREATE TABLE t(n)", "rows": {}, "expected": [[1]]}
    write_suite(Path("contracts/daily.json"), contract)
    QUERY.write_text("WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<100000) "
                     "SELECT SUM(n) FROM seq")
    commit("Bind a slow baseline")
    git("switch", "-qc", "faster")
    QUERY.write_text("SELECT 1")
    commit("Replace the slow expression")
    report = branch_impact("main", "HEAD")
    finding, = report.findings
    assert report.exit_code == 2 and "interrupted" in finding.before.error
    assert finding.after.rows == finding.expected == {(1,): 1}
