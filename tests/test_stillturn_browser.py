"""Shoot, screen and reopen a real film through the offline browser controls."""

import shutil
import struct
import zlib

import pytest

from one_row_apart.cli import main

pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra drives the camera desk")
expect = pw.expect


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as playwright:
        chrome = shutil.which("chromium") or shutil.which("google-chrome")
        with playwright.chromium.launch(executable_path=chrome) as app:
            yield app


@pytest.fixture
def desk(browser, capsys):
    assert main(["animate", "--no-browser"]) == 0
    url = capsys.readouterr().out.split("Camera desk  ")[1].strip()
    with browser.new_context(offline=True, viewport={"width": 390, "height": 844}) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        expect(page.get_by_label("Film title")).to_have_value("Air Mail")
        yield page
        assert not errors


def click(page, name):
    page.get_by_role("button", name=name, exact=True).click()


def photo(name, rgb, width, height):
    def chunk(tag, body):
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body))

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    rows = (b"\0" + bytes(rgb) * width) * height
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    return {"name": name, "mimeType": "image/png", "buffer": data}


def pixel(page, x=240, y=160):
    return page.locator("#stage").evaluate(
        "(c, p) => Array.from(c.getContext('2d').getImageData(...p, 1, 1).data)", [x, y])


def number(page, label, value):
    field = page.get_by_label(label)
    field.fill(str(value))
    field.press("Tab")


def test_two_photo_shoot_screens_and_travels_as_one_editable_png(desk, browser, tmp_path):
    page = desk
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(page.locator("#stats")).to_have_text("8 frames · 12 ticks · 1.50 s")
    click(page, "New film")
    expect(page.get_by_role("button", name="Save film")).to_be_disabled()
    page.get_by_label("Film title").fill("First flight")
    page.get_by_label("Film title").press("Tab")
    red, blue = [228, 49, 56], [20, 67, 198]
    photos = [photo("first.png", red, 12, 6), photo("second.png", blue, 6, 12)]
    with page.expect_file_chooser() as picker:
        click(page, "Add photos")
    picker.value.set_files(photos)
    expect(page.locator("#counter")).to_have_text("Frame 02 / 02")
    assert pixel(page) == blue + [255]
    assert pixel(page, 10, 160) == [25, 37, 36, 255]
    page.get_by_label("Onion skin").check()
    composite = pixel(page)
    assert blue[0] < composite[0] < red[0] and red[2] < composite[2] < blue[2]
    number(page, "Selected exposure", 3)
    number(page, "Film speed", 4)
    expect(page.locator("#stats")).to_have_text("2 frames · 4 ticks · 1.00 s")
    click(page, "Move earlier")
    expect(page.locator("#counter")).to_have_text("Frame 01 / 02")
    click(page, "Undo edit")
    expect(page.locator("#counter")).to_have_text("Frame 02 / 02")
    click(page, "Play loop")
    expect(page.locator("#mode")).to_have_text("Screening")
    expect(page.locator("#counter")).to_have_text("Frame 02 / 02")
    click(page, "Stop loop")

    broken = {"name": "broken.png", "mimeType": "image/png", "buffer": b"bad"}
    page.locator("#photo-file").set_input_files([photos[0], broken])
    expect(page.get_by_role("status").filter(has_text="Could not read broken.png")).to_be_visible()
    expect(page.locator("#stats")).to_have_text("2 frames · 4 ticks · 1.00 s")
    with page.expect_download() as event:
        click(page, "Save film")
    path = tmp_path / event.value.suggested_filename
    assert path.name == "first-flight.png"
    event.value.save_as(path)

    with browser.new_context(offline=True) as other:
        editor = other.new_page()
        editor.goto(page.url)
        with editor.expect_file_chooser() as picker:
            click(editor, "Open film")
        picker.value.set_files(path)
        expect(editor.get_by_label("Film title")).to_have_value("First flight")
        expect(editor.get_by_label("Film speed")).to_have_value("4")
        assert pixel(editor) == red + [255]
        click(editor, "Frame 2, 3 ticks")
        assert pixel(editor) == blue + [255]
        expect(editor.get_by_label("Selected exposure")).to_have_value("3")
        editor.locator("#film-file").set_input_files(broken)
        expect(editor.get_by_role("status").filter(has_text="Open a PNG saved by Stillturn")).to_be_visible()
        expect(editor.locator("#counter")).to_have_text("Frame 02 / 02")
        click(editor, "Remove frame")
        expect(editor.locator("#stats")).to_have_text("1 frame · 1 tick · 0.25 s")


def test_camera_alignment_does_not_burn_the_previous_pose_into_a_capture(desk):
    page = desk
    # Two uniform poses from a real MediaStream, with no dependency on a physical webcam.
    page.evaluate("""() => {
        const set = document.createElement('canvas');
        set.width = 480; set.height = 320;
        const ctx = set.getContext('2d');
        window.poseColor = 'rgb(225,30,40)';
        function pose() {
            ctx.fillStyle = window.poseColor;
            ctx.fillRect(0, 0, 480, 320);
            requestAnimationFrame(pose);
        }
        pose();
        Object.defineProperty(navigator, 'mediaDevices', {configurable: true, value: {
            getUserMedia: async options => {
                window.requestedAudio = options.audio;
                const camera = set.captureStream(20);
                window.testTrack = camera.getVideoTracks()[0];
                return camera;
            }
        }});
    }""")
    click(page, "New film")
    click(page, "Start camera")
    expect(page.locator("#mode")).to_have_text("Live camera")
    assert page.evaluate("window.requestedAudio") is False
    page.wait_for_function("document.querySelector('#stage').getContext('2d').getImageData(240,160,1,1).data[0] > 180")
    click(page, "Take frame")
    page.get_by_label("Onion skin").check()
    page.evaluate("window.poseColor = 'rgb(15,35,225)'")
    page.wait_for_function("""() => {
        const [r,,b] = document.querySelector('#stage').getContext('2d').getImageData(240,160,1,1).data;
        return r > 65 && r < 130 && b > 120 && b < 190;
    }""")
    click(page, "Take frame")
    click(page, "Stop camera")
    assert page.evaluate("window.testTrack.readyState") == "ended"
    page.get_by_label("Onion skin").uncheck()
    assert pixel(page)[0] < 35 and pixel(page)[2] > 200
    click(page, "Frame 1, 1 tick")
    assert pixel(page)[0] > 200 and pixel(page)[2] < 60


def test_cancelled_or_denied_camera_requests_leave_the_current_film_usable(desk):
    page = desk
    page.evaluate("""() => {
        Object.defineProperty(navigator, 'mediaDevices', {configurable: true, value: {
            getUserMedia: () => new Promise(resolve => {
                window.finishRequest = () => resolve({
                    getTracks: () => [{stop() { window.released = true; }}]
                });
            })
        }});
    }""")
    click(page, "Start camera")
    click(page, "Cancel camera")
    page.evaluate("window.finishRequest()")
    page.wait_for_function("window.released === true")
    page.evaluate("navigator.mediaDevices.getUserMedia = async () => { throw new Error('denied'); }")
    click(page, "Start camera")
    expect(page.get_by_role("status").filter(has_text="camera could not start")).to_be_visible()
    expect(page.locator("#stats")).to_have_text("8 frames · 12 ticks · 1.50 s")
    click(page, "Frame 8, 4 ticks")
    number(page, "Selected exposure", 8)
    expect(page.locator("#stats")).to_have_text("8 frames · 16 ticks · 2.00 s")
