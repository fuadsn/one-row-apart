"""Use the offline controls, inspect real cloth pixels, then hand a piece to another browser."""

import json
import shutil

import pytest

from one_row_apart.cli import main

pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra drives the weaving workbench")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as playwright:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with playwright.chromium.launch(executable_path=executable) as app:
            yield app


@pytest.fixture
def bench(browser, capsys):
    assert main(["weave", "--no-browser"]) == 0
    url = capsys.readouterr().out.split("Weaving workbench  ")[1].strip()
    with browser.new_context(offline=True) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        expect(page.get_by_label("Draft name")).to_have_value("Breakwater twill")
        yield page
        assert not errors


def click(page, name):
    page.get_by_role("button", name=name, exact=True).click()


def first_crossing(page):
    return page.locator("#cloth").evaluate("""canvas => {
        const ctx = canvas.getContext('2d');
        return Array.from(ctx.getImageData(6, canvas.height - 6, 1, 1).data);
    }""")


def test_drafting_changes_the_cloth_and_a_closed_shed_can_be_repaired(bench):
    page = bench
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    expect(page.locator("#dimensions")).to_have_text("48 ends × 36 picks")
    click(page, "Structure")
    assert first_crossing(page) == [35, 75, 72, 255]
    page.get_by_label("Draft name").fill("Morning sample")
    click(page, "End 1, shaft 3")
    assert first_crossing(page) == [245, 233, 207, 255]
    click(page, "Undo edit")
    assert first_crossing(page) == [35, 75, 72, 255]
    expect(page.get_by_label("Draft name")).to_have_value("Morning sample")
    click(page, "Yarn")
    petrol = first_crossing(page)
    click(page, "Use Madder")
    click(page, "End 1 yarn: Petrol. Apply Madder")
    assert first_crossing(page) != petrol
    expect(page.get_by_role("button", name="End 1 yarn: Madder. Apply Madder")).to_be_visible()
    click(page, "Add end")
    expect(page.locator("#dimensions")).to_have_text("52 ends × 36 picks")
    click(page, "Remove last end")
    click(page, "Warp 3 picks")
    expect(page.locator("#float-position")).to_have_text("End 4, from pick 3 through 5.")
    click(page, "Tie-up")
    click(page, "Treadle 1, shaft 1")
    click(page, "Treadle 1, shaft 2")
    click(page, "At the loom")
    expect(page.get_by_role("button", name="Start weaving")).to_be_disabled()
    expect(page.locator("#shed-problem")).to_contain_text("Treadle 1 lifts none")
    click(page, "Drafting table")
    click(page, "Treadle 1, shaft 1")
    click(page, "Treadling")
    click(page, "Pick 1, treadle 2")
    click(page, "Pick 1 yarn: Flax. Apply Madder")
    click(page, "At the loom")
    click(page, "Start weaving")
    expect(page.locator("#cue-title")).to_have_text("Treadle 2")
    expect(page.locator("#cue-detail")).to_have_text("Raise shafts 2 + 3")
    expect(page.locator("#cue-yarn-name")).to_have_text("Weft · Madder")


def test_handoff_preserves_both_the_next_draft_and_the_weavers_exact_place(bench, browser, tmp_path):
    page = bench
    click(page, "At the loom")
    expect(page.locator("#end-counts")).to_have_text("Ends by yarn · Petrol 40 / Madder 8")
    click(page, "Start weaving")
    for _ in range(6):
        click(page, "Mark pick woven")
    click(page, "Drafting table")
    page.get_by_label("Load a starter draft").select_option("plain")
    expect(page.get_by_label("Draft name")).to_have_value("Gingham study")
    with page.expect_download() as event:
        click(page, "Save project")
    path = tmp_path / event.value.suggested_filename
    event.value.save_as(path)
    saved = json.loads(path.read_bytes())
    assert saved["onLoom"]["woven"] == 6
    assert saved["onLoom"]["draft"]["title"] == "Breakwater twill"
    assert saved["draft"]["title"] == "Gingham study"

    with browser.new_context(offline=True) as second:
        other = second.new_page()
        other.goto(page.url)
        other.locator("#project-file").set_input_files(path)
        expect(other.locator("#cue-count")).to_have_text("Pick 7 of 36 · Repeat 2 of 6")
        expect(other.locator("#cue-title")).to_have_text("Treadle 1")
        expect(other.locator("#cue-detail")).to_have_text("Raise shafts 1 + 2")
        expect(other.locator("#cue-yarn-name")).to_have_text("Weft · Flax")
        other.locator("#project-file").set_input_files(
            {"name": "bad.shuttleloom", "mimeType": "application/json", "buffer": b'{}'})
        expect(other.get_by_role("status").filter(has_text="version 1 Shuttleloom")).to_be_visible()
        expect(other.locator("#cue-count")).to_have_text("Pick 7 of 36 · Repeat 2 of 6")
        click(other, "Mark pick woven")
        other.reload()
        expect(other.locator("#cue-count")).to_have_text("Pick 8 of 36 · Repeat 2 of 6")
        click(other, "Undo last pick")
        for _ in range(30):
            click(other, "Mark pick woven")
        expect(other.get_by_role("heading", name="Piece complete")).to_be_visible()
        expect(other.locator("#progress-text")).to_have_text("36 of 36 picks woven")
        click(other, "Undo last pick")
        expect(other.locator("#cue-count")).to_have_text("Pick 36 of 36 · Repeat 6 of 6")
        click(other, "Drafting table")
        expect(other.get_by_label("Draft name")).to_have_value("Gingham study")
