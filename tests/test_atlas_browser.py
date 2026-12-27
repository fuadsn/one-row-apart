"""Move a surveyed pass, print its kit and hand the design to a second classroom."""
import json
import shutil

import pytest

from one_row_apart.cli import main

pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the terrain workshop")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as driver:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with driver.chromium.launch(executable_path=executable) as browser_app:
            yield browser_app


@pytest.fixture
def workshop(capsys):
    assert main(["atlas", "--no-browser"]) == 0
    return capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def download(page, name, path):
    with page.expect_download() as event:
        button(page, name).click()
    event.value.save_as(path)


def test_offline_cut_and_handoff_match_the_headless_kit(browser, workshop, tmp_path):
    design = tmp_path / "terrain.atlas.json"
    kit = tmp_path / "changed.pdf"
    with browser.new_context(offline=True) as room:
        page = room.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(workshop)
        expect(page.locator("#kit-summary")).to_contain_text("6 pages")
        assembled = page.locator("#model").evaluate("canvas => canvas.toDataURL()")
        button(page, "Lift columns").click()
        assert page.locator("#model").evaluate("canvas => canvas.toDataURL()") != assembled
        expect(page.locator("#model-description")).to_have_text("Columns lifted clear")
        button(page, "R3 / C4, 300 metres").click()
        expect(page.locator("#seam")).to_have_text("18 mm")
        page.get_by_label("Elevation (m)", exact=True).fill("400")
        button(page, "Set elevation").click()
        expect(page.locator("#seam")).to_have_text("24 mm")
        page.get_by_label("Slot width (mm)").fill("3")
        page.get_by_label("Paper", exact=True).select_option("letter")
        download(page, "Download cut kit", kit)
        download(page, "Save design", design)
        page.reload()
        expect(page.locator("#seam")).to_have_text("24 mm")
        expect(page.get_by_label("Slot width (mm)")).to_have_value("3")
        assert not errors
    assert json.loads(design.read_bytes())["heights"][2][3] == 400
    assert b"/MediaBox [0 0 792 612]" in kit.read_bytes()

    with browser.new_context(offline=True, viewport={"width": 390, "height": 844}) as other:
        page = other.new_page()
        page.goto(workshop)
        expect(page.locator("#seam")).to_have_text("18 mm")
        page.locator("#file").set_input_files(design)
        expect(page.locator("#seam")).to_have_text("24 mm")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        received = tmp_path / "class-copy.pdf"
        download(page, "Download cut kit", received)
        assert received.read_bytes() == kit.read_bytes()
    if shutil.which("node"):
        terminal = tmp_path / "terminal.pdf"
        assert main(["cut", str(design), "--out", str(terminal)]) == 0
        assert terminal.read_bytes() == kit.read_bytes()


def test_import_csv_correct_paper_fit_and_recover_last_design(browser, workshop):
    with browser.new_context(offline=True) as room:
        page = room.new_page()
        page.goto(workshop)
        page.get_by_label("Grid pitch (mm)").fill("36")
        page.get_by_label("Paper", exact=True).select_option("letter")
        expect(button(page, "Download cut kit")).to_be_disabled()
        expect(page.locator("#kit-error")).to_contain_text("35.9 mm or less")
        page.get_by_label("Grid pitch (mm)").fill("35")
        expect(button(page, "Download cut kit")).to_be_enabled()
        page.locator("#file").set_input_files({"name": "Low meadow.csv", "mimeType": "text/csv",
                                               "buffer": b"-5,-5,-5\n-5,-5,-5\n-5,-5,-5"})
        expect(page.get_by_role("heading", name="Low meadow")).to_be_visible()
        expect(page.locator("#seam")).to_have_text("6 mm")
        button(page, "R2 / C2, -5 metres").focus()
        page.keyboard.press("ArrowRight")
        expect(button(page, "R2 / C3, -5 metres")).to_be_focused()
        page.locator("#file").set_input_files({"name": "bad.csv", "mimeType": "text/csv",
                                               "buffer": b"1,2,3\n1,,3\n1,2,3"})
        expect(page.locator("#notice")).to_contain_text("R2/C2")
        expect(page.get_by_role("heading", name="Low meadow")).to_be_visible()
        button(page, "Undo edit").click()
        expect(page.get_by_role("heading", name="Kestrel Saddle")).to_be_visible()
        expect(page.get_by_label("Grid pitch (mm)")).to_have_value("35")
        expect(page.get_by_label("Paper", exact=True)).to_have_value("letter")
