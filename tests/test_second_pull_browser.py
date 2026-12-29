"""Bring a picture through the offline press and hand its edition to another shop."""

import shutil
import struct
import zlib
from pathlib import Path

import pytest

from one_row_apart.cli import main


def portrait_png():
    def chunk(name, data):
        return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))

    # A transparent upper-left corner and three solid patches on a portrait source.
    colours = [bytes(rgba) for rgba in [(44,93,28,0), (255,0,0,255), (0,0,255,255), (0,0,0,255)]]
    rows = b"".join(b"\0" + b"".join(colours[(x >= 8) + 2 * (y >= 12)] for x in range(16)) for y in range(24))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 16, 24, 8, 6, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def test_colour_proof_plate_slip_and_second_shop(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the print table")
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with driver.chromium.launch(executable_path=executable) as browser:
            context = browser.new_context(offline=True, viewport={"width": 390, "height": 844}, accept_downloads=True)
            shop = context.new_page()
            errors = []
            shop.on("pageerror", lambda error: errors.append(str(error)))
            shop.goto(url)
            expect = pw.expect
            expect(shop.locator("#mixed-area")).to_have_text("Both inks on 23.8% of the card")
            assert shop.evaluate("document.documentElement.scrollWidth <= innerWidth")
            proof = shop.locator("#art")
            registered = proof.evaluate("c => c.toDataURL()")
            across = shop.get_by_role("slider", name="Across")
            across.focus()
            across.press("ArrowRight")
            across.press("ArrowRight")
            expect(shop.locator("#across-mm")).to_have_text("+1 mm")
            assert proof.evaluate("c => c.toDataURL()") != registered
            with shop.expect_download() as pulled:
                shop.get_by_role("button", name="Download plate PDF").click()
            assert Path(pulled.value.path()).read_bytes() == (Path(__file__).resolve().parents[1] /
                                                              "docs/market-oranges-plates.pdf").read_bytes()
            shop.get_by_role("button", name="Centre plate 2").click()
            assert proof.evaluate("c => c.toDataURL()") == registered
            shop.get_by_role("button", name="Plate 1", exact=True).click()
            expect(across).to_be_disabled()
            expect(shop.locator("#caption")).to_contain_text("first ink")

            shop.locator("#picture-file").set_input_files(
                {"name": "Window light.png", "mimeType": "image/png", "buffer": portrait_png()})
            expect(shop.locator("#title")).to_have_text("Window light")
            expect(shop.locator("#dimensions")).to_contain_text("100 × 150 mm")
            for selector, solid in [("#first", "#ff0000"), ("#second", "#0000ff"), ("#stock", "#ffffff")]:
                shop.locator(selector).fill(solid)
            shop.locator("#grain").select_option("1")
            shop.locator("#sheet").select_option("letter")
            expect(shop.locator("#mesh")).to_have_text("100 × 150 marks")
            colours = proof.evaluate("""c => {
              const ctx = c.getContext('2d');
              return [[10,10],[90,10],[10,140],[90,140]].map(([x,y]) => Array.from(ctx.getImageData(x,y,1,1).data));
            }""")
            assert colours == [[255,255,255,255], [255,0,0,255], [0,0,255,255], [0,0,0,255]]

            shop.locator("#edition-file").set_input_files(
                {"name": "bad.pull", "mimeType": "application/json", "buffer": b'{"version":2}'})
            expect(shop.locator("#notice")).to_contain_text("version 1")
            expect(shop.locator("#title")).to_have_text("Window light")
            shop.locator("#picture-file").set_input_files(
                {"name": "broken.png", "mimeType": "image/png", "buffer": b"broken"})
            expect(shop.locator("#notice")).to_contain_text("PNG, JPEG or WebP")
            with shop.expect_download() as saved:
                shop.get_by_role("button", name="Save editable edition").click()
            handoff = tmp_path / saved.value.suggested_filename
            saved.value.save_as(handoff)
            with shop.expect_download() as printed:
                shop.locator("#print").click()
            original = Path(printed.value.path()).read_bytes()
            assert original.count(b"/MediaBox [0 0 612 792]") == 2

            receiver = context.new_page()
            receiver.on("pageerror", lambda error: errors.append(str(error)))
            receiver.goto(url)
            receiver.locator("#edition-file").set_input_files(handoff)
            expect(receiver.locator("#title")).to_have_text("Window light")
            expect(receiver.locator("#sheet")).to_have_value("letter")
            expect(receiver.locator("#grain")).to_have_value("1")
            with receiver.expect_download() as printed_again:
                receiver.locator("#print").click()
            assert Path(printed_again.value.path()).read_bytes() == original
            if shutil.which("node"):
                receipt = tmp_path / "from-command.pdf"
                assert main(["plates", str(handoff), "--out", str(receipt)]) == 0
                assert receipt.read_bytes() == original
            assert not errors
