"""Operate and revisit the exhibit through its visitor controls, with the network offline."""
import shutil

import pytest

from one_row_apart.cli import main

pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra drives the canal exhibit")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as driver:
        chrome = shutil.which("chromium") or shutil.which("google-chrome")
        with driver.chromium.launch(executable_path=chrome) as app:
            yield app


@pytest.fixture
def visitor(browser, capsys):
    assert main(["canal", "--no-browser"]) == 0
    url = capsys.readouterr().out.split("Canal exhibit  ")[1].strip()
    with browser.new_context(offline=True, viewport={"width": 390, "height": 844}) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        expect(page.locator("#guidance")).to_contain_text("Fern is bound for the lower canal")
        yield page
        assert not errors


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def operate(page, name, steps=0):
    button(page, name).click()
    for _ in range(steps):
        button(page, "Step").click()


def seek(page, position):
    page.get_by_label("Replay position").evaluate("""(slider, position) => {
        slider.value = position;
        slider.dispatchEvent(new Event("input", {bubbles: true}));
    }""", str(position))


def exchange_boats_at_lower_gate(page):
    operate(page, "Open lower gate")
    operate(page, "Send Fern out", 4)
    operate(page, "Bring Wren in", 4)
    operate(page, "Close lower gate")


def test_a_visitor_conserves_water_then_another_visitor_replays_the_crossing(visitor):
    page = visitor
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(button(page, "Open lower gate")).to_be_disabled()
    operate(page, "Pause clock")
    operate(page, "Exchange with side pond", 4)
    expect(page.locator("#chamber-reading")).to_have_text("2 m")
    expect(page.locator("#pond-reading")).to_have_text("40 m³")
    operate(page, "Drain to lower canal", 4)
    exchange_boats_at_lower_gate(page)
    operate(page, "Exchange with side pond", 2)
    operate(page, "Fill from upper canal", 6)
    operate(page, "Open upper gate")
    operate(page, "Send Wren out", 4)
    expect(page.locator("#guidance")).to_contain_text("20 m³ less than the direct run")
    expect(page.locator("#guidance")).to_contain_text("Water target met")
    expect(page.locator("#score-boats")).to_have_text("2 / 2")
    expect(page.locator("#last-use")).to_contain_text("60 m³ drawn")

    page.reload()
    operate(page, "Watch last run")
    slider = page.get_by_label("Replay position")
    seek(page, int(slider.get_attribute("max")))
    expect(page.locator("#score-water")).to_have_text("60 m³")
    expect(page.locator("#replay-caption")).to_contain_text("Wren reached the upper canal")
    expect(button(page, "Take over here")).to_be_disabled()
    operate(page, "Return to live crossing")
    expect(page.locator("#score-boats")).to_have_text("0 / 2")
    expect(page.locator("#pond-reading")).to_have_text("0 m³")


def test_take_over_a_moving_model_and_keep_each_courses_live_position(visitor):
    page = visitor
    operate(page, "Watch direct run")
    seek(page, 2)
    expect(page.locator("#released-reading")).to_have_text("10 m³")
    operate(page, "Take over here")
    expect(button(page, "Resume clock")).to_be_enabled()
    operate(page, "Shut drain paddle")
    operate(page, "Exchange with side pond", 4)
    expect(page.locator("#pond-reading")).to_have_text("35 m³")

    page.get_by_label("Crossing", exact=True).select_option("market")
    expect(page.locator("#pond-reading")).to_have_text("40 m³")
    expect(page.locator("#reference-use")).to_contain_text("160 m³")
    page.get_by_label("Crossing", exact=True).select_option("alder")
    expect(page.locator("#pond-reading")).to_have_text("35 m³")
    operate(page, "Drain to lower canal", 4)
    exchange_boats_at_lower_gate(page)
    operate(page, "Exchange with side pond", 2)
    operate(page, "Fill from upper canal", 7)
    operate(page, "Open upper gate")
    operate(page, "Send Wren out", 4)
    expect(page.locator("#score-water")).to_have_text("62.5 m³")
    expect(page.locator("#guidance")).to_contain_text("17.5 m³ less")
    operate(page, "Start over")
    expect(page.locator("#score-water")).to_have_text("0 m³")


def test_the_clock_delivers_a_boat_and_a_broken_recording_leaves_the_live_lock_usable(visitor):
    page = visitor
    page.evaluate("localStorage.setItem('liftwater.last.alder', '{}')")
    page.reload()
    expect(button(page, "Watch last run")).to_be_hidden()
    operate(page, "Drain to lower canal")
    expect(button(page, "Open lower gate")).to_be_enabled(timeout=8000)
    operate(page, "Open lower gate")
    operate(page, "Send Fern out")
    expect(button(page, "Bring Wren in")).to_be_enabled(timeout=6000)
    expect(page.locator("#score-boats")).to_have_text("1 / 2")
