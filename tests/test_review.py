import json
import subprocess
import sys
from pathlib import Path

from conftest import EXAMPLE, QUERY, commit, git
from one_row_apart.cli import main
from one_row_apart.workspace import compare_draft, load_workspace, prepare_draft


def review(dest, *args):
    return main(["review", "--base", "main", "--schema", "schema.sql", "--out", str(dest), *args])


def test_branch_review_finds_renamed_query_and_replays_from_a_shared_report(repo, tmp_path, monkeypatch):
    ancestor = git("rev-parse", "main")
    git("switch", "-qc", "feature")
    renamed = QUERY.with_name("orders by customer.sql")
    git("mv", str(QUERY), str(renamed))
    renamed.write_bytes((EXAMPLE / "b.sql").read_bytes())
    head = commit("Rename report and count all joined rows")
    git("switch", "-q", "main")
    Path("main only.sql").write_text("SELECT 9")
    QUERY.write_text("SELECT 99")
    commit("Advance the base branch separately")
    Path("schema.sql").write_text("uncommitted DDL")
    monkeypatch.chdir(repo / "reports")

    dest = tmp_path / "review"
    assert review(dest, "--head", "feature") == 1
    report = (dest / "review.md").read_text()
    for expected in (ancestor, head, QUERY.name, renamed.name, "A only (1x)  [1, 0]",
                     "B only (1x)  [1, 1]", "customers", "orders"):
        assert expected in report
    assert "main only.sql" not in report
    manifest, = dest.glob("*/counterexample.json")
    assert manifest.relative_to(dest).as_posix() in report
    assert json.loads(manifest.read_text())["queries"] == {
        "a": (EXAMPLE / "a.sql").read_text(), "b": (EXAMPLE / "b.sql").read_text()}
    runner = manifest.with_name("replay.py")
    assert runner.relative_to(dest).as_posix() in report
    output = subprocess.run([sys.executable, "-I", "-S", str(runner)], cwd=tmp_path,
                            capture_output=True, text=True, check=True).stdout
    assert "B only (1x)  [1, 1]" in output


def test_review_distinguishes_a_budget_miss_and_unpaired_files(repo, tmp_path):
    Path("removed.sql").write_text("SELECT 3")
    commit("Include an old report")
    git("switch", "-qc", "feature")
    Path("removed.sql").unlink()
    Path("added.SQL").write_text("SELECT 4")
    Path("notes.txt").write_text("Not a query")
    QUERY.write_bytes((EXAMPLE / "b.sql").read_bytes())
    with Path("schema.sql").open("a") as schema:
        schema.write("\n-- shared by the two queries\n")
    commit("Change reports and their documentation")
    dest = tmp_path / "review"
    assert review(dest, "--attempts", "1") == 0
    report = (dest / "review.md").read_text()
    assert "No witness" in report and "1 fixture" in report
    assert "added.SQL" in report and "removed.sql" in report and "2 skipped" in report
    assert "notes.txt" not in report
    assert not list(dest.glob("*/counterexample.json"))

    assert review(dest) == 1
    assert (dest / "review.md").read_text() == report
    assert "B only (1x)" in (tmp_path / "review-2/review.md").read_text()


def test_review_preserves_other_findings_when_a_query_cannot_be_compared(repo, tmp_path, capsys):
    Path("broken.sql").write_text("SELECT 1")
    commit("Add another report")
    git("switch", "-qc", "feature")
    Path("broken.sql").write_text("SELECT missing_column FROM customers")
    QUERY.write_bytes((EXAMPLE / "b.sql").read_bytes())
    commit("Change both reports")
    dest = tmp_path / "review"
    assert review(dest) == 2
    terminal = capsys.readouterr().out
    assert f"Difference  '{QUERY}'" in terminal and "Error  'broken.sql'" in terminal
    report = (dest / "review.md").read_text()
    assert "broken.sql" in report and "missing_column" in report
    assert "B only (1x)" in report and "1 error" in report


def test_review_reads_regular_blobs_and_quotes_unusual_git_paths(repo, tmp_path):
    unusual = Path("sales\n<draft>.sql")
    unusual.write_text("SELECT 0")
    link = Path("linked.sql")
    link.symlink_to(QUERY)
    Path("stable.sql").write_text("SELECT 42")
    commit("Track the queries")
    git("switch", "-qc", "feature")
    git("mv", "stable.sql", "stable report.sql")
    unusual.write_text("SELECT 1")
    link.unlink()
    link.symlink_to("absent.sql")
    commit("Change a query and a link")
    dest = tmp_path / "review"
    assert review(dest) == 1
    report = (dest / "review.md").read_text()
    assert r"sales\n&lt;draft&gt;.sql" in report
    assert "Only regular files" in report and "identical in both commits" in report and "2 skipped" in report


def test_review_empty_diff_and_invalid_inputs(repo, tmp_path, capsys):
    dest = tmp_path / "review"
    assert review(dest) == 0
    assert "No changed SQL queries" in (dest / "review.md").read_text()
    for args in (["--head", "missing-ref"], ["--attempts", "0"], ["--attempts", "65"],
                 ["--schema", "missing.sql"]):
        assert review(tmp_path / "invalid", *args) == 2
        assert capsys.readouterr().err
        assert not (tmp_path / "invalid").exists()


def test_studio_loads_a_branch_queue_from_commits_and_keeps_unpaired_files_visible(repo, monkeypatch):
    ancestor = git("rev-parse", "main")
    git("switch", "-qc", "count-orders")
    renamed = QUERY.with_name("customer counts.sql")
    git("mv", str(QUERY), str(renamed))
    renamed.write_bytes((EXAMPLE / "b.sql").read_bytes())
    Path("added.sql").write_text("SELECT 1")
    tip = commit("Rename the report and include customers without orders")
    renamed.write_text("local edit")
    Path("schema.sql").write_text("local edit")
    monkeypatch.chdir(repo / "reports")
    desk = load_workspace("main", "count-orders", "schema.sql")
    assert (desk["ancestor"], desk["tip"]) == (ancestor, tip)
    added, pair = desk["items"]
    assert added["status"] == "Skipped" and "Added" in added["detail"]
    assert (pair["old_path"], pair["path"]) == (str(QUERY), str(renamed))
    assert pair["b"] == (EXAMPLE / "b.sql").read_text()
    result = compare_draft("find", prepare_draft(pair), pair)
    assert result["evidence"]["b"]["only"] == [{"values": ["1", "1"], "count": 1}]
