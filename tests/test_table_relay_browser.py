"""Drive the packaged file board in a browser with the network switched off."""

import json
import shutil

import pytest

from one_row_apart.cli import main

pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra drives the host board")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as playwright:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with playwright.chromium.launch(executable_path=executable) as browser:
            yield browser


@pytest.fixture
def board(browser, capsys):
    assert main(["host", "--no-browser"]) == 0
    url = capsys.readouterr().out.split("Host board  ")[1].strip()
    with browser.new_context(offline=True) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        expect(page.get_by_role("heading", name="Juniper Hall supper")).to_be_visible()
        yield page
        assert errors == []


def test_a_host_seats_two_courses_and_another_laptop_continues(board, browser, tmp_path):
    page = board
    window = page.get_by_role("article", name="Window")
    expect(window.get_by_role("listitem")).to_have_text(["Asha", "Kit", "Sal"])
    page.get_by_role("button", name="Seat round 1").click()
    page.get_by_label("Guest name", exact=True).fill("Nell")
    page.get_by_role("button", name="Check in", exact=True).click()
    expect(page.locator("#table-cards li")).to_have_count(9)
    page.get_by_role("button", name="Prepare round 2").click()
    expect(page.locator("#table-cards li")).to_have_count(10)
    expect(page.locator("#pair-summary")).to_have_text("12 first-time pairs · 0 repeat pairs")
    expect(window.get_by_text("Asha", exact=True)).to_be_visible()
    page.get_by_role("button", name="Seat round 2").click()
    page.reload()
    expect(page.locator("#round-state")).to_have_text("Seated")
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Save supper").click()
    path = tmp_path / downloaded.value.suggested_filename
    downloaded.value.save_as(path)
    saved = json.loads(path.read_bytes())
    assert [sum(len(group) for group in round_) for round_ in saved["rounds"]] == [9, 10]

    with browser.new_context(offline=True) as second_laptop:
        other = second_laptop.new_page()
        other.goto(page.url)
        other.locator("#supper-file").set_input_files(path)
        expect(other.get_by_role("heading", name="Round 2", exact=True)).to_be_visible()
        expect(other.locator("#table-cards li")).to_have_count(10)
        other.get_by_label("View seating").select_option("0")
        expect(other.get_by_role("article", name="Window").get_by_role("listitem")).to_have_text(["Asha", "Kit", "Sal"])
        other.get_by_role("button", name="Prepare round 3").click()
        other.get_by_role("button", name="Seat round 3").click()
        expect(other.locator("#round-state")).to_have_text("Seated")


def test_custom_supper_overflow_and_repeat_tablemates(board, tmp_path):
    page = board
    page.get_by_role("button", name="New supper").click()
    setup = page.get_by_role("dialog", name="New supper")
    setup.get_by_label("Supper name").fill("Porch supper")
    setup.get_by_role("button", name="Remove table 2").click()
    setup.get_by_label("Table 1 name").fill("Elm")
    setup.get_by_label("Chairs at table 1").fill("2")
    setup.get_by_label("Guests here now").fill("Paz\nJo\nCora")
    setup.get_by_role("button", name="Start supper").click()
    expect(page.get_by_role("heading", name="Porch supper")).to_be_visible()
    expect(page.get_by_role("alert")).to_contain_text("3 guests are here for 2 chairs")
    expect(page.get_by_role("button", name="Seat round 1")).to_be_disabled()
    page.get_by_label("Cora is here").uncheck()
    page.get_by_label("Table choice for Paz").select_option(label="Stay at Elm")
    page.get_by_role("button", name="Seat round 1").click()
    page.get_by_role("button", name="Prepare round 2").click()
    expect(page.locator("#pair-summary")).to_have_text("0 first-time pairs · 1 repeat pair")
    page.get_by_text("See repeat tablemates").click()
    expect(page.locator("#repeat-list")).to_contain_text("Paz and Jo · together in 1 earlier round")

    bad = tmp_path / "unrelated.json"
    bad.write_text("{}")
    page.locator("#supper-file").set_input_files(bad)
    expect(page.get_by_role("status")).to_contain_text("Could not open supper")
    expect(page.get_by_role("heading", name="Porch supper")).to_be_visible()
    expect(page.get_by_role("button", name="Seat round 2")).to_be_enabled()
