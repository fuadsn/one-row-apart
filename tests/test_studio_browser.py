"""Drive the installed browser interface, including its actual regression-test download."""

import json
import shutil
import subprocess
import sys
from zipfile import ZipFile

import pytest

from conftest import EXAMPLE, QUERY, commit, git, running_studio
from one_row_apart.cli import main
from one_row_apart.room import load_room
from one_row_apart.workspace import load_workspace

pw = pytest.importorskip("playwright.sync_api", reason="install the browser-test extra for browser tests")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as playwright:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with playwright.chromium.launch(executable_path=executable) as browser:
            yield browser


@pytest.fixture
def page(browser, studio_url):
    context = browser.new_context()
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto(studio_url)
        expect(page.get_by_role("heading", name="Results differ")).to_be_visible()
        yield page
        assert errors == []
    finally:
        context.close()


def test_owner_opens_a_branch_impact_report_and_reads_a_copy_offline(metric_branch, page, tmp_path):
    page.get_by_role("button", name="Branch impact").click()
    dialog = page.get_by_role("dialog", name="Branch impact")
    dialog.get_by_label("Proposed branch or commit").fill("weekly")
    with page.context.expect_page() as opened:
        dialog.get_by_role("button", name="Open report in new tab").click()
    report = opened.value
    expect(report.get_by_role("heading", name="Orders per customer")).to_be_visible()
    expect(report.get_by_role("table", name="customers input rows")).to_contain_text("Ada")
    report.get_by_role("link", name="Sam & Jo").click()
    store = report.locator("article").filter(has_text="Units sold by store")
    store.get_by_text("Inspect signed example").click()
    expect(store.get_by_role("table", name="sales input rows")).to_be_visible()
    with page.expect_download() as download:
        dialog.get_by_role("button", name="Download HTML").click()
    copy = tmp_path / download.value.suggested_filename
    download.value.save_as(copy)
    page.context.set_offline(True)
    report.goto(copy.as_uri())
    expect(report.get_by_role("heading", name="Branch impact")).to_be_visible()
    expect(report.get_by_role("table", name="Copies of each result row").first).to_contain_text("order_count")


@pytest.mark.parametrize("choice,outcome", [("Request a fix", "Fix requested"),
                                           ("Propose a new expectation", "Replacement proposed")])
def test_owner_answers_offline_and_lead_opens_the_replayed_receipt(page, tmp_path, choice, outcome):
    page.get_by_role("button", name="Branch impact").click()
    dialog = page.get_by_role("dialog", name="Branch impact")
    with page.context.expect_page() as opened:
        dialog.get_by_role("link", name="Open the two-owner example report").click()
    report = opened.value
    with report.expect_download() as download:
        report.get_by_role("link", name="Download owner worksheet").click()
    worksheet = tmp_path / download.value.suggested_filename
    download.value.save_as(worksheet)

    page.context.set_offline(True)
    report.goto(worksheet.as_uri())
    expect(report.get_by_role("heading", name="Orders per customer")).to_be_visible()
    expect(report.get_by_role("table", name="customers input rows")).to_contain_text("Ada")
    report.get_by_role("radio", name=choice).check()
    if outcome == "Replacement proposed":
        report.get_by_label("Revised promise").fill("Count each customer's joined row.")
    else:
        expect(report.get_by_label("Revised promise")).to_be_hidden()
    report.get_by_label("Reason", exact=True).fill("Support needs to explain Ada's weekly statement.")
    report.get_by_label("Your name").fill("Mira")
    with report.expect_download() as returned:
        report.get_by_role("button", name="Download response").click()
    response = tmp_path / returned.value.suggested_filename
    returned.value.save_as(response)
    assert json.loads(response.read_bytes())["evidence"]["proposed"]["rows"] == [[1, 1]]

    page.context.set_offline(False)
    dialog.get_by_text("Read a returned owner response").click()
    dialog.get_by_label("Owner response JSON").set_input_files(response)
    with page.expect_download() as verified:
        dialog.get_by_role("button", name="Verify & download receipt").click()
    receipt = tmp_path / verified.value.suggested_filename
    verified.value.save_as(receipt)
    report.goto(receipt.as_uri())
    expect(report.get_by_role("heading", name=outcome)).to_be_visible()
    expect(report.get_by_role("region", name="Owner response")).to_contain_text("Ada's weekly statement")
    expect(report.get_by_text("Customers with no orders count as zero.", exact=True).first).to_be_visible()


def test_reviewer_edits_a_customer_fixture_and_downloads_a_working_contract(page, tmp_path):
    expect(page.get_by_role("navigation", name="Comparisons").get_by_role("button")).to_have_count(6)
    assert page.locator("#outputs tbody tr").all_inner_texts() == ["×1\t1\t0", "×1\t1\t1"]
    page.get_by_role("tab", name="Fixture").click()
    page.get_by_role("button", name="Add row to orders").click()
    page.get_by_label("orders row 1, customer_id").fill("1")
    expect(page.get_by_role("heading", name="Same on this fixture")).to_be_visible()
    expect(page.get_by_role("button", name="Approve & export")).to_be_disabled()
    page.get_by_role("button", name="Remove orders row 1").click()
    page.get_by_role("button", name="Add row to customers").click()
    page.get_by_label("customers row 2, name").fill('"Bea"')
    expect(page.get_by_role("heading", name="Results differ")).to_be_visible()
    page.get_by_role("button", name="Minimize rows").click()
    expect(page.locator("#run-note")).to_contain_text("Removed 1 row.")
    expect(page.get_by_label("customers row 2, name")).to_have_count(0)
    expect(page.get_by_label("customers row 1, name")).to_have_value('"Ada"')

    page.get_by_role("button", name="Approve & export").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_role("radio", name="Baseline").check()
    dialog.get_by_label("Why keep this behavior?").fill("Count zero orders for Ada.")
    dialog.get_by_label("Maintained SQL file").fill("customer counts.sql")
    with page.expect_download() as event:
        dialog.get_by_role("button", name="Download test").click()
    with ZipFile(event.value.path()) as archive:
        archive.extractall(tmp_path / "contract")
    expect(page.get_by_role("navigation").get_by_text("Approved · baseline")).to_be_visible()
    decision = json.loads((tmp_path / "contract/decision.json").read_text())
    assert decision["expected"] == [[1, 0]] and decision["note"] == "Count zero orders for Ada."
    query = tmp_path / decision["query_path"]
    command = [sys.executable, "-I", "-S", str(tmp_path / "contract/test_sql_contract.py")]
    query.write_text(decision["queries"]["a"])
    assert subprocess.run(command, cwd=tmp_path, capture_output=True).returncode == 0
    query.write_text(decision["queries"]["b"])
    fail = subprocess.run(command, cwd=tmp_path, capture_output=True, text=True)
    assert fail.returncode == 1 and "Actual only (1x)  [1, 1]" in fail.stderr


def test_editor_preserves_drafts_and_distinguishes_matches_misses_and_errors(page):
    original = page.get_by_label("Baseline SQL").input_value()
    proposed = page.get_by_label("Proposed SQL")
    proposed.fill(original)
    expect(page.locator("#verdict")).to_have_text("Same on this fixture")
    page.get_by_role("button", name="All rows", exact=True).click()
    expect(page.locator("#outputs tbody tr")).to_have_count(2)
    page.get_by_role("button", name="Find witness").click()
    expect(page.locator("#verdict")).to_have_text("No witness found")
    expect(page.locator("#run-note")).to_contain_text("Other inputs may still reveal a difference")
    page.get_by_role("button", name="New comparison").click()
    expect(page.get_by_role("heading", name="Untitled comparison")).to_be_visible()
    proposed.fill("SELECT missing FROM sample")
    expect(page.locator("#verdict")).to_have_text("Comparison needs attention")
    expect(page.locator("#run-note")).to_contain_text("missing")
    page.get_by_role("button", name="Counting orders after a left join").click()
    expect(proposed).to_have_value(original)
    expect(page.locator("#verdict")).to_have_text("No witness found")
    page.get_by_role("tab", name="Schema").click()
    schema = page.get_by_label("SQLite schema")
    schema.fill(schema.input_value() + "\nCREATE INDEX customer_name ON customers(name);")
    page.get_by_role("button", name="Run comparison").click()
    expect(page.locator("#verdict")).to_have_text("Same on this fixture")


def test_older_evaluation_cannot_replace_the_current_result(page):
    delayed = []

    def intercept(route):
        if route.request.post_data_json["b"] == "SELECT 77":
            delayed.append(route)
        else:
            route.continue_()

    page.route("**/api/run", intercept)
    proposed = page.get_by_label("Proposed SQL")
    with page.expect_request(lambda req: req.url.endswith("/api/run")):
        proposed.fill("SELECT 77")
    proposed.fill(page.get_by_label("Baseline SQL").input_value())
    expect(page.locator("#verdict")).to_have_text("Same on this fixture")
    with page.expect_response(lambda response: response.request.post_data_json["b"] == "SELECT 77"):
        delayed[0].fulfill(response=delayed[0].fetch())
    expect(page.locator("#verdict")).to_have_text("Same on this fixture")
    expect(page.get_by_role("button", name="Approve & export")).to_be_disabled()


def test_open_branch_in_browser_preserves_drafts_and_prefills_the_maintained_file(repo, page):
    git("switch", "-qc", "counts")
    QUERY.write_bytes((EXAMPLE / "b.sql").read_bytes())
    (repo / "added.sql").write_text("SELECT 1")
    tip = commit("Redefine the customer count")
    QUERY.write_text("uncommitted text")
    page.get_by_label("Proposed SQL").fill("SELECT 73")
    expect(page.locator("#outputs")).to_contain_text("73")
    page.get_by_role("button", name="Open branch").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Head branch or commit").fill("counts")
    schema = dialog.get_by_label("Schema file at head")
    schema.fill("missing.sql")
    dialog.get_by_role("button", name="Open review").click()
    expect(dialog.get_by_role("alert")).to_contain_text("regular file")
    schema.fill("schema.sql")
    dialog.get_by_role("button", name="Open review").click()
    expect(page.get_by_role("heading", name=str(QUERY))).to_be_visible()
    expect(page.get_by_label("Proposed SQL")).to_have_value((EXAMPLE / "b.sql").read_text())
    expect(page.locator("#verdict")).to_have_text("Results differ")
    page.get_by_text("main → counts", exact=True).click()
    expect(page.locator("#revisions")).to_contain_text(tip)
    page.get_by_role("button", name="Approve & export").click()
    expect(dialog.get_by_label("Maintained SQL file")).to_have_value(str(QUERY))
    dialog.get_by_role("button", name="Cancel").click()
    page.get_by_role("button", name="added.sql").click()
    expect(page.locator("#unavailable")).to_contain_text("Added on the branch")
    page.get_by_label("Switch workspace").select_option(label="Example library")
    expect(page.get_by_label("Proposed SQL")).to_have_value("SELECT 73")
    expect(page.locator("#outputs")).to_contain_text("73")


def test_manual_witness_survives_a_bounded_search_miss(page, tmp_path):
    page.get_by_role("button", name="New comparison").click()
    page.get_by_label("Baseline SQL").fill("SELECT value FROM sample WHERE (SELECT COUNT(*) FROM sample) > 2")
    page.get_by_label("Proposed SQL").fill("SELECT value FROM sample WHERE 0")
    expect(page.locator("#verdict")).to_have_text("Same on this fixture")
    page.get_by_role("tab", name="Fixture").click()
    for _ in range(3):
        page.get_by_role("button", name="Add row to sample").click()
    expect(page.locator("#verdict")).to_have_text("Results differ")
    page.get_by_role("button", name="Find witness").click()
    expect(page.locator("#run-note")).to_contain_text("Showing your verified fixture")
    expect(page.locator("#verdict")).to_have_text("Results differ")
    expect(page.get_by_role("button", name="Approve & export")).to_be_enabled()
    path = tmp_path / "manual-witness.json"
    save_room(page, path)
    page.reload()
    expect(open_room(page, path)).not_to_be_visible()
    expect(page.locator("#run-note")).to_contain_text("Showing your verified fixture")
    expect(page.get_by_role("button", name="Approve & export")).to_be_enabled()


def approve_in_room(page, side, note):
    page.get_by_role("button", name="Approve & export").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_role("radio", name=side).check()
    dialog.get_by_label("Why keep this behavior?").fill(note)
    dialog.get_by_role("button", name="Record decision").click()
    expect(dialog).not_to_be_visible()


def ask(page, text):
    page.get_by_role("button", name="Ask a question").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("What still needs a decision?").fill(text)
    dialog.get_by_role("button", name="Record question").click()
    expect(dialog).not_to_be_visible()


def save_room(page, path, *, name=None, reviewer=None, note=None, resume=None):
    page.get_by_role("button", name="Save room").click()
    dialog = page.get_by_role("dialog")
    for label, value in [("Room name", name), ("Next reviewer", reviewer), ("Handoff note", note)]:
        if value is not None:
            dialog.get_by_label(label).fill(value)
    if resume is not None:
        dialog.get_by_label("Resume at").select_option(label=resume)
    with page.expect_download() as download:
        dialog.get_by_role("button", name="Download room").click()
    assert download.value.suggested_filename == "review-room.json"
    download.value.save_as(path)
    expect(dialog).not_to_be_visible()
    return json.loads(path.read_bytes())


def open_room(page, path):
    page.get_by_role("button", name="Open room").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Review room file").set_input_files(path)
    dialog.get_by_role("button", name="Open saved room").click()
    return dialog


def test_two_reviewers_hand_off_a_two_report_branch_and_finish_the_open_question(repo, page, browser, tmp_path, monkeypatch):
    repeats = QUERY.with_name("repeat buyers.sql")
    repeats.write_text("SELECT COUNT(customer_id) FROM orders")
    ancestor = commit("Track weekly order metrics")
    git("switch", "-qc", "order-metrics")
    QUERY.write_bytes((EXAMPLE / "b.sql").read_bytes())
    repeats.write_text("SELECT COUNT(DISTINCT customer_id) FROM orders")
    tip = commit("Change both metrics")

    page.get_by_role("button", name="Open branch").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Schema file at head").fill("schema.sql")
    dialog.get_by_role("button", name="Open review").click()
    expect(page.get_by_role("heading", name=str(QUERY))).to_be_visible()
    reason = "Count zero orders when the customer has none."
    approve_in_room(page, "Baseline", reason)
    page.get_by_label("Proposed SQL").fill("SELECT 17")
    expect(page.locator("#outputs")).to_contain_text("17")
    page.get_by_role("button", name=str(repeats)).click()
    expect(page.locator("#verdict")).to_have_text("Results differ")
    prompt = "Do two orders from one customer count as one buyer?"
    ask(page, prompt)
    page.get_by_role("button", name=str(QUERY)).click()
    first_file = tmp_path / "orders.review.json"
    saved = save_room(page, first_file, name="Weekly order metrics", reviewer="Rina",
                      note="Decide how repeat buyers count.", resume=str(repeats))
    assert (saved["ancestor"], saved["tip"]) == (ancestor, tip)
    assert saved["items"][0]["b"] == "SELECT 17"
    monkeypatch.chdir(tmp_path)  # The recipient starts a separate Studio outside the Git checkout.
    with running_studio(load_workspace()) as url, browser.new_context() as recipient:
        second = recipient.new_page()
        second.goto(url)
        expect(open_room(second, first_file)).not_to_be_visible()
        expect(second.get_by_role("heading", name=str(repeats))).to_be_visible()
        expect(second.locator("#handoff-summary")).to_contain_text("1 decision · 1 open question")
        expect(second.locator("#handoff-summary")).to_contain_text("Rina")
        expect(second.locator("#handoff-summary")).to_contain_text("Decide how repeat buyers count.")
        second.get_by_role("button", name=str(QUERY)).click()
        expect(second.get_by_label("Proposed SQL")).to_have_value("SELECT 17")
        second.get_by_role("button", name="View evidence").click()
        proof = second.get_by_role("dialog")
        expect(proof).to_contain_text(reason)
        assert proof.locator("#record-outputs tbody tr").all_inner_texts() == ["×1\t1\t0", "×1\t1\t1"]
        expect(proof.locator("#record-fixture")).to_contain_text("customers")
        with second.expect_download() as exported:
            proof.get_by_role("button", name="Download test").click()
        with ZipFile(exported.value.path()) as archive:
            archive.extractall(tmp_path / "frozen")
        frozen = json.loads((tmp_path / "frozen/decision.json").read_bytes())
        assert frozen["expected"] == [[1, 0]] and frozen["queries"]["b"] == (EXAMPLE / "b.sql").read_text()
        failure = subprocess.run([sys.executable, "-I", "-S", str(tmp_path / "frozen/test_sql_contract.py")],
                                 cwd=repo, text=True, capture_output=True)
        assert failure.returncode == 1 and "Actual only (1x)  [1, 1]" in failure.stderr
        proof.get_by_role("button", name="Close", exact=True).click()

        second.get_by_role("button", name=str(repeats)).click()
        second.get_by_role("button", name="View evidence").click()
        expect(proof).to_contain_text(prompt)
        assert proof.locator("#record-outputs tbody tr").all_inner_texts() == ["×1\t2", "×1\t1"]
        answer = "Yes. Count the buyer once across both orders."
        proof.get_by_label("Answer this question").fill(answer)
        proof.get_by_role("button", name="Save answer").click()
        approve_in_room(second, "Proposed", answer)
        final_file = tmp_path / "orders-answered.json"
        finished = save_room(second, final_file, reviewer="Fuad", note="Both definitions are ready.")
        expect(second.locator("#room-tally")).to_have_text("2 decisions · 1 answered")

    assert json.loads(first_file.read_bytes()) == saved
    records = finished["items"][1]["records"]
    assert records[0]["answer"] == answer and records[0]["snapshot"] == saved["items"][1]["records"][0]["snapshot"]
    assert records[1]["accepted"] == "b" and records[1]["query_path"] == str(repeats)
    with running_studio(load_room(final_file)) as url, browser.new_context() as fresh:
        reopened = fresh.new_page()
        reopened.goto(url)
        expect(reopened.get_by_role("heading", name=str(repeats))).to_be_visible()
        expect(reopened.locator("#room-tally")).to_have_text("2 decisions · 1 answered")
        expect(reopened.locator("#record-list")).to_contain_text(answer)


def test_reopen_keeps_a_search_miss_unvisited_examples_and_an_editable_invalid_draft(page, tmp_path):
    page.get_by_label("Proposed SQL").fill(page.get_by_label("Baseline SQL").input_value())
    expect(page.locator("#verdict")).to_have_text("Same on this fixture")
    page.get_by_role("button", name="Find witness").click()
    expect(page.locator("#verdict")).to_have_text("No witness found")
    ask(page, "Could another fixture change this result?")
    page.get_by_role("button", name="New comparison").click()
    page.get_by_role("tab", name="Fixture").click()
    page.get_by_role("button", name="Add row to sample").click()
    page.get_by_label("sample row 1, value").fill("half typed")
    expect(page.locator("#verdict")).to_have_text("Comparison needs attention")
    path = tmp_path / "drafts.json"
    saved = save_room(page, path)
    assert saved["items"][0]["miss"] > 0 and "cells" not in saved["items"][1]
    page.reload()
    expect(open_room(page, path)).not_to_be_visible()
    expect(page.locator("#verdict")).to_have_text("Comparison needs attention")
    page.get_by_role("tab", name="Fixture").click()
    value = page.get_by_label("sample row 1, value")
    expect(value).to_have_value("half typed")
    value.fill("9223372036854775807")
    expect(page.locator("#verdict")).to_have_text("Same on this fixture")
    page.get_by_role("button", name="Counting orders after a left join").click()
    expect(page.locator("#verdict")).to_have_text("No witness found")
    expect(page.get_by_role("button", name="Approve & export")).to_be_disabled()
    page.get_by_role("button", name="View evidence").click()
    dialog = page.get_by_role("dialog")
    expect(dialog.locator("#record-observation")).to_contain_text("Recorded search found no witness")
    dialog.get_by_role("button", name="Continue in new comparison").click()
    expect(page.locator("#case-title")).to_contain_text("follow-up")
    expect(page.locator("#verdict")).to_have_text("Same on this fixture")
    page.get_by_role("button", name="Counting repeated readings").click()
    expect(page.locator("#verdict")).to_have_text("Results differ")

    saved["items"][0]["records"][0]["snapshot"]["evidence"]["a"]["total"] = 999
    path.write_text(json.dumps(saved))
    dialog = open_room(page, path)
    expect(dialog.get_by_role("alert")).to_contain_text("Record 1")
    expect(dialog.get_by_role("alert")).to_contain_text("does not reproduce")
    dialog.get_by_role("button", name="Cancel").click()
    expect(page.locator("#case-title")).to_have_text("Counting repeated readings")
    page.get_by_role("button", name="Untitled comparison").click()
    expect(value).to_have_value("9223372036854775807")


def test_multiple_decisions_keep_each_fixture_and_repeated_approval_is_idempotent(page, tmp_path):
    approve_in_room(page, "Baseline", "Ada has no orders.")
    approve_in_room(page, "Baseline", "Ada has no orders.")
    expect(page.locator("#record-list li")).to_have_count(1)
    page.get_by_role("tab", name="Fixture").click()
    page.get_by_role("button", name="Add row to customers").click()
    page.get_by_label("customers row 2, name").fill('"Bea"')
    expect(page.locator("#run-note")).to_contain_text("2 baseline rows")
    approve_in_room(page, "Proposed", "Inspect the count across two customers.")
    path = tmp_path / "two-scenarios.json"
    save_room(page, path)
    page.reload()
    expect(open_room(page, path)).not_to_be_visible()
    expect(page.locator("#room-tally")).to_have_text("2 decisions")
    decisions = page.locator("#record-list li")
    for index, count in enumerate((1, 2)):
        decisions.nth(index).get_by_role("button", name="View evidence").click()
        dialog = page.get_by_role("dialog")
        expect(dialog.get_by_role("table", name="customers recorded fixture").locator("tbody tr")).to_have_count(count)
        dialog.get_by_role("button", name="Close", exact=True).click()


def test_follow_up_on_a_broken_question_can_repair_the_recorded_fixture(page):
    page.get_by_role("tab", name="Fixture").click()
    name = page.get_by_label("customers row 1, name")
    name.fill("unfinished")
    expect(page.locator("#verdict")).to_have_text("Comparison needs attention")
    ask(page, "Which customer name did we intend?")
    name.fill('"Ada"')
    expect(page.locator("#verdict")).to_have_text("Results differ")
    page.get_by_role("button", name="View evidence").click()
    page.get_by_role("button", name="Continue in new comparison").click()
    expect(page.locator("#verdict")).to_have_text("Comparison needs attention")
    expect(name).to_have_value("unfinished")
    name.fill('"Bea"')
    expect(page.locator("#verdict")).to_have_text("Results differ")
    expect(page.locator("#room-tally")).to_have_text("1 open question")


def test_owner_reviews_frozen_examples_selects_decisions_and_checks_the_download(page, tmp_path, capsys):
    page.get_by_role("button", name="Metric sign-off").click()
    dialog = page.get_by_role("dialog", name="Metric sign-off")
    publish = dialog.get_by_role("button", name="Sign & download suite")
    expect(publish).to_be_disabled()
    expect(dialog.get_by_role("status")).to_contain_text("Record a decision")
    dialog.get_by_role("button", name="Close").click()

    note = "A customer with no orders counts as zero."
    approve_in_room(page, "Baseline", note)
    page.get_by_label("Baseline SQL").fill("SELECT 77")
    expect(page.locator("#outputs")).to_contain_text("77")
    page.get_by_role("button", name="Counting repeated readings").click()
    expect(page.locator("#verdict")).to_have_text("Results differ")
    approve_in_room(page, "Proposed", "Count a repeated reading once.")
    ask(page, "How should weekly totals handle missing readings?")

    page.get_by_role("button", name="Metric sign-off").click()
    expect(dialog.get_by_role("status")).to_have_text("2 of 2 decisions selected")
    dialog.get_by_text("1 open question outside this suite").click()
    expect(dialog).to_contain_text("weekly totals")
    first, second = dialog.get_by_role("article").all()
    expect(first.get_by_role("table", name="Expected result")).to_contain_text("0")
    expect(first).to_contain_text("orders · 0 rows")
    expect(first.get_by_role("table", name="customers recorded fixture")).to_contain_text("Ada")
    expect(first.get_by_label("Promise to protect")).to_have_value(note)
    first.get_by_label("Metric name").fill("Orders per customer")
    first.get_by_label("Report file").fill(str(QUERY))
    dialog.get_by_label("Suite name").fill("Customer metrics")
    dialog.get_by_label("Signed by").fill("Rina")
    second.get_by_role("checkbox").uncheck()
    first.get_by_role("checkbox").uncheck()
    expect(publish).to_be_disabled()
    first.get_by_role("checkbox").check()
    expect(dialog.get_by_role("status")).to_have_text("1 of 2 decisions selected")
    dialog.get_by_role("button", name="Close").click()

    page.get_by_role("button", name="Metric sign-off").click()
    expect(dialog.get_by_label("Signed by")).to_have_value("Rina")
    expect(dialog.get_by_role("article").nth(1).get_by_label("Report file")).to_be_disabled()
    with page.expect_download() as download:
        publish.click()
    assert download.value.suggested_filename == "metric-suite.json"
    suite = tmp_path / "contracts.json"
    download.value.save_as(suite)
    expect(dialog).not_to_be_visible()
    expect(page.locator("#room-status")).to_contain_text("Customer metrics signed by Rina")
    (contract,) = json.loads(suite.read_bytes())["contracts"]
    assert contract["metric"] == "Orders per customer" and contract["expected"] == [[1, 0]]
    (tmp_path / QUERY).parent.mkdir()
    (tmp_path / QUERY).write_bytes((EXAMPLE / "b.sql").read_bytes())
    assert main(["check", str(suite), "--root", str(tmp_path)]) == 1
    assert "Actual only (1x)  [1, 1]" in capsys.readouterr().out
