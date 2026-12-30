"""Exercise the offline reader, the author's changes and the second reader's print sheet."""
import re
import shutil
import subprocess

import pytest

from one_row_apart.cli import main

pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra drives the pocket press")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as driver:
        chrome = shutil.which("chromium") or shutil.which("google-chrome")
        with driver.chromium.launch(executable_path=chrome) as app:
            yield app


@pytest.fixture
def reader(browser, capsys):
    assert main(["fold", "--no-browser"]) == 0
    url = capsys.readouterr().out.split("Pocket book  ")[1].strip()
    with browser.new_context(offline=True, viewport={"width": 390, "height": 844}) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        expect(page.get_by_role("heading", name="The sorting room")).to_be_visible()
        yield page
        assert not errors


def click(page, name):
    page.get_by_role("button", name=name, exact=True).click()


def test_coin_rules_backtracking_and_three_distinct_endings(reader):
    page = reader
    page.get_by_role("button", name="Take the lamp stairs").click()
    expect(page.get_by_role("button", name="Open the roof hatch")).to_be_disabled()
    page.get_by_role("button", name="Ask the keeper").click()
    page.get_by_role("button", name="Send it by pigeon").click()
    expect(page.locator("#passage-title")).to_have_text("First delivery")
    click(page, "Start over")
    page.get_by_role("button", name="Ride the last tram").click()
    page.get_by_role("button", name="Pay the fare").click()
    expect(page.locator("#coin")).to_have_text("Coin · tails")
    expect(page.get_by_role("button", name="Ask the keeper")).to_be_disabled()
    page.get_by_role("button", name="Open the roof hatch").click()
    expect(page.locator("#passage-title")).to_have_text("The roof garden")
    click(page, "Back one choice")
    click(page, "Back one choice")
    expect(page.locator("#coin")).to_have_text("Coin · heads")
    page.get_by_role("button", name="Walk to the quay").click()
    expect(page.locator("#passage-title")).to_have_text("The tide drawer")
    expect(page.locator("#trail")).to_have_text("2 → 4 → 6")


def test_revise_trapped_route_save_open_and_publish(reader, browser, tmp_path):
    page = reader
    click(page, "Write")
    page.get_by_label("Passage to edit").select_option("3")
    hatch = page.get_by_role("group", name="Choice 2")
    hatch.get_by_label("Go to").select_option("3")
    click(page, "Print")
    expect(page.locator("#issues")).to_contain_text("2 heads → 4 heads → 3 tails")
    expect(page.get_by_role("button", name="Download print sheet")).to_be_disabled()
    page.locator("#issues").get_by_role("button", name="Page 3", exact=True).first.click()
    hatch.get_by_label("Go to").select_option("7")
    hatch.get_by_label("Choice text").fill("Knock twice")
    page.get_by_label("Passage to edit").select_option("7")
    page.get_by_label("Passage title").fill("A reply from the roof")
    page.get_by_label("Passage text").fill("The keeper opens the letter.")
    with page.expect_download() as save:
        click(page, "Save draft")
    draft = tmp_path / save.value.suggested_filename
    save.value.save_as(draft)

    with browser.new_context(offline=True) as fresh:
        press = fresh.new_page()
        press.goto(page.url)
        click(press, "Write")
        with press.expect_file_chooser() as picker:
            click(press, "Open draft")
        picker.value.set_files(draft)
        expect(press.get_by_role("status")).to_have_text("Draft opened.")
        click(press, "Read")
        for choice in ("Ride the last tram", "Pay the fare", "Knock twice"):
            press.get_by_role("button", name=choice).click()
        expect(press.locator("#passage-title")).to_have_text("A reply from the roof")
        click(press, "Print")
        press.get_by_label("Paper size").select_option("letter")
        expect(press.locator("#proof-summary")).to_have_text("Ready to print. 8 reachable coin positions · 3 ending pages.")
        with press.expect_download() as event:
            click(press, "Download print sheet")
        sheet = tmp_path / event.value.suggested_filename
        event.value.save_as(sheet)
        assert sheet.name == "the-night-post-letter.html"
        press.goto(sheet.as_uri())
        expect(press.locator("svg")).to_have_attribute("width", "279.4mm")
        leaf = press.locator("[data-page='7']")
        expect(leaf).to_contain_text("A reply from the roof")
        expect(press.locator("[data-page='3']")).to_contain_text("Knock twice")


def test_print_fit_and_incomplete_new_book_survive_failed_import(reader):
    page = reader
    click(page, "Write")
    page.get_by_label("Passage text").fill("W" * 800)
    click(page, "Print")
    expect(page.locator("#issues")).to_contain_text("Shorten it to fit this paper")
    expect(page.get_by_role("button", name="Print sheet")).to_be_disabled()
    click(page, "Write")
    page.once("dialog", lambda dialog: dialog.accept())
    click(page, "New book")
    page.get_by_label("Book title").fill("A fresh draft")
    click(page, "Add choice")
    choice = page.get_by_role("group", name="Choice 1")
    choice.get_by_label("Choice text").fill("Turn back")
    choice.get_by_label("Turn the coin over").check()
    page.locator("#draft-file").set_input_files({"name": "bad.json", "mimeType": "application/json", "buffer": b"{}"})
    expect(page.get_by_role("status")).to_contain_text("Could not open the draft")
    expect(choice.get_by_label("Choice text")).to_have_value("Turn back")
    expect(choice.get_by_label("Turn the coin over")).to_be_checked()
    click(page, "Remove choice")
    expect(page.locator("#edit-choices")).to_have_text("This page is an ending.")


def test_browser_prints_the_imposed_book_from_the_reading_table(reader, tmp_path):
    info, extract = shutil.which("pdfinfo"), shutil.which("pdftotext")
    if not info or not extract:
        pytest.skip("Poppler inspects the browser's print output")
    path = tmp_path / "reading-table.pdf"
    reader.pdf(path=path, prefer_css_page_size=True)
    meta = subprocess.check_output([info, str(path)], text=True)
    assert re.search(r"^Pages:\s+1$", meta, re.MULTILINE)
    width, height = re.search(r"^Page size:\s+([\d.]+) x ([\d.]+) pts", meta, re.MULTILINE).groups()
    assert (float(width), float(height)) == pytest.approx((841.89, 595.28), abs=1)
    ink = subprocess.check_output([extract, "-layout", str(path), "-"], text=True)
    assert "CUT THIS SOLID LINE" in ink and "The roof garden" in ink
    assert "Back one choice" not in ink and "Your route" not in ink
