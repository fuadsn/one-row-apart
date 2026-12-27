"""Two dance captains and a dancer walk the same phrase in offline browsers."""
import shutil

import pytest

from one_row_apart.cli import main

pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra drives the dance floor")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as driver:
        chrome = shutil.which("chromium") or shutil.which("google-chrome")
        with driver.chromium.launch(executable_path=chrome) as app:
            yield app


@pytest.fixture
def floor_url(capsys):
    assert main(["block", "--no-browser"]) == 0
    return capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def test_reblock_a_quartet_and_walk_the_downloaded_dancer_card(browser, floor_url, tmp_path):
    with browser.new_context(offline=True, viewport={"width": 390, "height": 844}) as company:
        page = company.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(floor_url)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        button(page, "Inspect Nia and Sol at count 4").click()
        expect(page.locator("#count")).to_have_text("4")
        expect(button(page, "Place mark")).to_be_disabled()
        page.get_by_label("Formation name").fill("Passing mark")
        button(page, "Add formation").click()
        page.get_by_label("From front tape (m)").fill("3.5")
        button(page, "Place mark").click()
        expect(page.locator("#passes")).to_contain_text("All paths meet the 1 m target.")
        with page.expect_download() as received:
            button(page, "Get Nia's call card").click()
        card = tmp_path / received.value.suggested_filename
        received.value.save_as(card)
        with page.expect_download() as saved:
            button(page, "Save score").click()
        score = tmp_path / saved.value.suggested_filename
        saved.value.save_as(score)
        page.reload()
        expect(page.locator("#passes")).to_contain_text("All paths meet")
        page.locator('#forms [data-count="4"]').click()
        expect(page.get_by_label("From front tape (m)")).to_have_value("3.5")
        assert not errors

    with browser.new_context(offline=True) as other:
        dancer = other.new_page()
        dancer.goto(card.as_uri())
        expect(dancer.get_by_role("heading", name="Nia")).to_be_visible()
        expect(dancer.locator("article:visible")).to_have_count(1)
        button(dancer, "Next call").click()
        expect(dancer.locator("article:visible")).to_contain_text("5 m from left · 3.5 m from front")
        dancer.keyboard.press("ArrowRight")
        expect(dancer.locator("article:visible")).to_contain_text("Exchange")
        button(dancer, "Previous call").click()
        expect(dancer.locator("#progress")).to_have_text("Call 2 of 4")
        dancer.emulate_media(media="print")
        expect(dancer.locator("article:visible")).to_have_count(4)

        captain = other.new_page()
        captain.goto(floor_url)
        expect(button(captain, "Inspect Nia and Sol at count 4")).to_be_visible()
        captain.locator("#file").set_input_files(score)
        expect(captain.locator("#passes")).to_contain_text("All paths meet")
        button(captain, "Sol").click()
        captain.locator('#forms [data-count="4"]').click()
        expect(captain.get_by_label("From front tape (m)")).to_have_value("2")
        captain.locator("#file").set_input_files({"name": "bad.json", "mimeType": "application/json", "buffer": b"{}"})
        expect(captain.locator("#notice")).to_contain_text("Could not open")
        expect(captain.locator("#passes")).to_contain_text("All paths meet")


def test_create_a_piece_drag_a_mark_undo_and_run_the_last_count(browser, floor_url):
    with browser.new_context(offline=True) as company:
        page = company.new_page()
        page.goto(floor_url)
        button(page, "New piece").click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_label("Piece title").fill("One step")
        dialog.get_by_label("Cast, one dancer per line").fill("Jin")
        button(dialog, "Create piece").click()
        expect(page.locator("#title")).to_have_text("One step")
        expect(page.locator("#passes")).to_contain_text("Solo track")
        page.locator('#forms [data-count="8"]').click()
        canvas = page.locator("#floor")
        canvas.scroll_into_view_if_needed()
        left, top, width, height = canvas.evaluate("""node => {
            const r = node.getBoundingClientRect(); return [r.x, r.y, r.width, r.height];
        }""")
        scale = min((width - 65) / 10, (height - 62) / 6)
        # The soloist starts at (5, 3). Drag one metre toward the right and the front.
        x = left + 38 + (width - 65) / 2
        y = top + 20 + (height - 62) / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + scale, y + scale, steps=5)
        page.mouse.up()
        expect(page.get_by_label("From left tape (m)")).to_have_value("6")
        expect(page.get_by_label("From front tape (m)")).to_have_value("2")
        button(page, "Undo edit").click()
        expect(page.get_by_label("From left tape (m)")).to_have_value("5")
        page.get_by_label("Rehearsal count").evaluate("""slider => {
            slider.value = 7; slider.dispatchEvent(new Event("input", {bubbles:true}));
        }""")
        button(page, "Run phrase").click()
        expect(page.locator("#count")).to_have_text("8")
        expect(button(page, "Run phrase")).to_be_enabled()
        expect(page.get_by_label("From front tape (m)")).to_be_enabled()
