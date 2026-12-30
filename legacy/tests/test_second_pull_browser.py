"""Bring a picture through the offline press and hand its edition to another shop."""

import json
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


def test_brush_on_a_lifted_plate_and_handoff_the_edited_masters(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the plate brush")
    assert main(["press", "--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            context = browser.new_context(offline=True, accept_downloads=True, viewport={"width": 1100, "height": 900})
            shop = context.new_page()
            errors = []
            shop.on("pageerror", lambda error: errors.append(str(error)))
            shop.goto(url)
            shop.get_by_role("button", name="Edit plates").click()
            shop.get_by_role("button", name="Try the signed plum").click()
            pw.expect(shop.locator("#title")).to_have_text("Signed Plum Branch")
            shop.locator("#edit-area").select_option("crop")
            shop.locator("#edit-view").select_option("second")
            art = shop.locator("#edit-art")
            assert art.evaluate("c => [c.width, c.height]") == [160, 120]
            read = "(c, [x, y]) => Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data)"
            white, black = [255, 255, 255, 255], [0, 0, 0, 255]

            def start_stroke(points):
                art.scroll_into_view_if_needed()
                box = art.bounding_box()
                for i, (x, y) in enumerate(points):
                    shop.mouse.move(box["x"] + (x + 0.5) * box["width"] / 160,
                                    box["y"] + (y + 0.5) * box["height"] / 120)
                    if i == 0:
                        shop.mouse.down()

            assert art.evaluate(read, [52, 42]) == black
            start_stroke([(46, 42), (58, 42)])
            shop.wait_for_function("document.getElementById('edit-art').getContext('2d')"
                                   ".getImageData(52, 42, 1, 1).data[0] === 255")
            shop.mouse.up()
            assert art.evaluate(read, [52, 42]) == white
            shop.locator("#edit-view").select_option("first")
            assert art.evaluate(read, [52, 42]) == white
            shop.get_by_role("radio", name="Ink 1", exact=True).check()
            assert art.evaluate(read, [138, 22]) == white
            start_stroke([(131, 12), (138, 22), (148, 12)])
            shop.mouse.up()
            assert art.evaluate(read, [138, 22]) == black
            shop.get_by_role("button", name="Undo stroke").click()
            assert art.evaluate(read, [138, 22]) == white
            shop.get_by_role("button", name="Redo stroke").click()
            assert art.evaluate(read, [138, 22]) == black
            shop.locator("#edit-view").select_option("second")
            assert art.evaluate(read, [138, 22]) == white
            with shop.expect_download() as saved:
                shop.locator("#save").click()
            handoff = tmp_path / saved.value.suggested_filename
            saved.value.save_as(handoff)
            assert json.loads(handoff.read_text())["version"] == 4
            with shop.expect_download() as printed:
                shop.locator("#print").click()
            pdf = Path(printed.value.path()).read_bytes()

            receiver = context.new_page()
            receiver.on("pageerror", lambda error: errors.append(str(error)))
            receiver.goto(url)
            receiver.locator("#edition-file").set_input_files(handoff)
            pw.expect(receiver.locator("#title")).to_have_text("Signed Plum Branch")
            proof = receiver.locator("#art")
            # The proof crop starts at (380, 232) on the full-card fine screen.
            assert proof.evaluate(read, [432, 274]) == [243, 230, 207, 255]
            assert proof.evaluate(read, [518, 254]) == [196, 98, 83, 255]
            with receiver.expect_download() as printed_again:
                receiver.locator("#print").click()
            assert Path(printed_again.value.path()).read_bytes() == pdf
            if shutil.which("node"):
                reprint = tmp_path / "received.pdf"
                assert main(["plates", str(handoff), "--out", str(reprint)]) == 0
                assert reprint.read_bytes() == pdf

            receiver.get_by_role("button", name="Edit plates").click()
            pw.expect(receiver.locator("#undo-stroke")).to_be_disabled()
            receiver.get_by_role("radio", name="Both inks", exact=True).check()
            receiver.locator("#edit-area").select_option("crop")
            art = receiver.locator("#edit-art")
            art.focus()
            for _ in range(10):
                art.press("Shift+ArrowRight")
            assert art.evaluate(read, [130, 60]) == [243, 230, 207, 255]
            art.press("Space")
            assert art.evaluate(read, [130, 60]) == [104, 66, 83, 255]
            receiver.get_by_role("radio", name="Restore screen", exact=True).check()
            receiver.locator("#edit-view").select_option("first")
            box = art.bounding_box()
            art.click(position={"x": 52.5 * box["width"] / 160, "y": 42.5 * box["height"] / 120})
            assert art.evaluate(read, [52, 42]) == black
            receiver.set_viewport_size({"width": 390, "height": 844})
            assert receiver.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors


def test_sight_a_test_pull_and_preview_the_press_move(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the scan loupe")
    root = Path(__file__).resolve().parents[1]
    scan = root / "src/one_row_apart/second_pull_assets/market-oranges-scan.png"
    assert main(["press", "--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            page = browser.new_page(offline=True, viewport={"width": 1024, "height": 900}, accept_downloads=True)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url)
            expect = pw.expect
            measure = page.get_by_role("button", name="Measure a pull")
            measure.click()
            page.get_by_role("button", name="Try sample scan").click()
            expect(page.locator("#measured-shift")).to_have_text("1.5 mm right, 0.5 mm down")
            expect(page.locator("#press-move")).to_have_text("1.5 mm left, 0.5 mm up")
            page.get_by_role("button", name="Preview measured pull").click()
            art = page.locator("#art")
            pulled = art.evaluate("c => c.toDataURL()")
            crosses = page.locator("#proof-crosses i")
            positions = """els => els.map(e => [e.getBoundingClientRect().left, e.getBoundingClientRect().top])"""
            a, b, c, d = crosses.evaluate_all(positions)
            for first, second in [(a, b), (c, d)]:
                assert second[0] > first[0] and second[1] > first[1]
            page.get_by_role("button", name="Preview adjustment").click()
            assert art.evaluate("c => c.toDataURL()") != pulled
            a, b, c, d = crosses.evaluate_all(positions)
            assert a == b and c == d
            expect(page.locator("#upper-offset")).to_have_text("Centres coincide")
            expect(page.locator("#lower-offset")).to_have_text("Centres coincide")
            with page.expect_download() as printed:
                page.locator("#print").click()
            assert Path(printed.value.path()).read_bytes() == (root / "docs/market-oranges-plates.pdf").read_bytes()

            measure.click()
            page.locator("#scan-file").set_input_files(scan)
            expect(page.locator("#scan-progress")).to_have_text("0 of 6 marks")
            expect(page.locator("#reading")).to_be_hidden()
            page.locator("#scan-zoom").select_option("6")
            sheet, loupe = page.locator("#scan-overview"), page.locator("#scan-loupe")
            # Aim on the scaled sheet, then sight the same ink stroke at native resolution in the loupe.
            for x, y in [(192, 3204), (792, 3204), (276, 1098), (294, 1104), (2244, 2466), (2262, 2472)]:
                sheet.scroll_into_view_if_needed()
                box = sheet.bounding_box()
                u = round(box["x"] + x * box["width"] / 2520)
                v = round(box["y"] + y * box["height"] / 3564)
                page.mouse.click(u, v)
                aim_x = (u - box["x"]) * 2520 / box["width"]
                aim_y = (v - box["y"]) * 3564 / box["height"]
                loupe.scroll_into_view_if_needed()
                box = loupe.bounding_box()
                page.mouse.click(round(box["x"] + box["width"] * (0.5 + (x - aim_x) * 6 / 330)),
                                 round(box["y"] + box["height"] * (0.5 + (y - aim_y) * 6 / 220)))
            expect(page.locator("#measured-shift")).to_have_text("1.5 mm right, 0.5 mm down")
            expect(page.locator("#press-move")).to_have_text("1.5 mm left, 0.5 mm up")
            with page.expect_download() as saved:
                page.get_by_role("button", name="Save readings").click()
            path = tmp_path / saved.value.suggested_filename
            saved.value.save_as(path)
            if shutil.which("node"):
                assert main(["register", str(path)]) == 0
                assert "1.5 mm left, 0.5 mm up" in capsys.readouterr().out
            page.locator("#scan-file").set_input_files({"name": "broken.png", "mimeType": "image/png", "buffer": b"x"})
            expect(page.locator("#scan-message")).to_contain_text("PNG, JPEG or WebP")
            expect(page.locator("#reading")).to_be_visible()
            page.set_viewport_size({"width": 390, "height": 844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.get_by_role("button", name="Clear marks").click()
            expect(page.locator("#reading")).to_be_hidden()
            expect(page.locator("#scan-progress")).to_have_text("0 of 6 marks")
            assert not errors


def test_sample_an_ink_strip_and_open_its_saved_recipe_on_a_second_card(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the ink bench")
    assert main(["press", "--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            context = browser.new_context(offline=True, accept_downloads=True, viewport={"width": 1024, "height": 900})
            shop = context.new_page()
            errors = []
            shop.on("pageerror", lambda error: errors.append(str(error)))
            shop.goto(url)
            expect = pw.expect
            shop.get_by_role("button", name="Measure inks").click()
            with shop.expect_download() as masters:
                shop.get_by_role("button", name="Download strip PDF").click()
            assert Path(masters.value.path()).read_bytes().count(b"/Type /Page ") == 2
            shop.get_by_role("button", name="Try sample strip").click()
            expect(shop.locator("#strip-progress")).to_contain_text("0 of 4 patches")
            expect(shop.get_by_role("button", name="Save recipe", exact=True)).to_be_disabled()
            for patch, colour in [("stock", "#F3E6CF"), ("first", "#C46253"), ("second", "#59677E"), ("both", "#684253")]:
                shop.locator("#strip-loupe").press("Enter")
                expect(shop.locator("#patch-" + patch)).to_contain_text(colour)
            with shop.expect_download() as saved:
                shop.get_by_role("button", name="Save recipe", exact=True).click()
            recipe = tmp_path / saved.value.suggested_filename
            saved.value.save_as(recipe)
            assert json.loads(recipe.read_text())["colours"]["both"] == "#684253"
            shop.get_by_role("button", name="Use recipe on card").click()
            expect(shop.locator("#recipe-name")).to_have_text("Madder then Indigo on Oat cover")

            receiver = context.new_page()
            receiver.on("pageerror", lambda error: errors.append(str(error)))
            receiver.goto(url)
            receiver.get_by_role("button", name="Try Plum Branch").click()
            expect(receiver.locator("#title")).to_have_text("Plum Branch")
            receiver.locator("#recipe-file").set_input_files(recipe)
            expect(receiver.locator("#mixed-hex")).to_have_text("#684253")
            art = receiver.locator("#art")
            box = art.bounding_box()
            art.click(position={"x": box["width"] * 0.718, "y": box["height"] * 0.673})
            expect(receiver.locator("#mark-value")).to_contain_text("Both inks · #684253")
            pixel = "c => Array.from(c.getContext('2d').getImageData(215,134,1,1).data)"
            assert art.evaluate(pixel) == [104, 66, 83, 255]
            for plate in ("Plate 1", "Plate 2"):
                receiver.get_by_role("button", name=plate, exact=True).click()
                assert art.evaluate(pixel) == [0, 0, 0, 255]
            with receiver.expect_download() as printed:
                receiver.locator("#print").click()
            pdf = Path(printed.value.path()).read_bytes()
            with receiver.expect_download() as edition:
                receiver.locator("#save").click()
            handoff = tmp_path / edition.value.suggested_filename
            edition.value.save_as(handoff)
            receiver.get_by_role("button", name="Use swatch estimates").click()
            expect(receiver.locator("#first")).to_be_enabled()
            receiver.locator("#edition-file").set_input_files(handoff)
            expect(receiver.locator("#recipe-name")).to_be_visible()
            assert art.evaluate(pixel) == [104, 66, 83, 255]
            receiver.locator("#recipe-file").set_input_files(
                {"name": "broken.ink.json", "mimeType": "application/json", "buffer": b"{}"})
            expect(receiver.locator("#notice")).to_contain_text("ink recipe")
            assert art.evaluate(pixel) == [104, 66, 83, 255]
            if shutil.which("node"):
                output = tmp_path / "plum-plates.pdf"
                assert main(["plates", str(handoff), "--out", str(output)]) == 0
                assert output.read_bytes() == pdf

            # Aim on an unmarked, local scan and resample. Transparent areas have no paper reading.
            shop.get_by_role("button", name="Measure inks").click()
            shop.locator("#strip-file").set_input_files(
                {"name": "local-strip.png", "mimeType": "image/png", "buffer": portrait_png()})
            expect(shop.locator("#strip-progress")).to_contain_text("0 of 4 patches")
            shop.locator("#strip-overview").click(position={"x": 3, "y": 4})
            shop.get_by_role("button", name="Sample at crosshair").click()
            expect(shop.locator("#strip-message")).to_contain_text("opaque")
            shop.locator("#strip-overview").click(position={"x": 12, "y": 4})
            shop.get_by_role("button", name="Sample at crosshair").click()
            expect(shop.locator("#patch-stock")).to_contain_text("#FF0000")
            shop.locator("#patch-stock").click()
            shop.locator("#strip-overview").click(position={"x": 3, "y": 18})
            shop.locator("#strip-loupe").press("Enter")
            expect(shop.locator("#patch-stock")).to_contain_text("#0000FF")
            shop.set_viewport_size({"width": 390, "height": 844})
            assert shop.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors


def test_choose_a_printed_screen_and_take_its_crop_to_a_second_shop(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the halftone table")
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            context = browser.new_context(offline=True, accept_downloads=True, viewport={"width": 1024, "height": 900})
            shop = context.new_page()
            errors = []
            shop.on("pageerror", lambda error: errors.append(str(error)))
            shop.goto(url)
            shop.get_by_role("button", name="Proof strip", exact=True).click()
            shop.get_by_role("button", name="Try the orange slice").click()
            expect = pw.expect
            expect(shop.locator("#screen-recipe")).to_have_text("Madder then Indigo on Oat cover")
            expect(shop.locator("#crop-position")).to_have_text("83 mm from left · 33 mm from top")
            crop = shop.locator("#crop-art")
            crop.click(position={"x": 1, "y": 1})
            expect(shop.locator("#crop-position")).to_have_text("0 mm from left · 0 mm from top")
            crop.press("Shift+ArrowRight")
            crop.press("ArrowDown")
            expect(shop.locator("#crop-position")).to_have_text("5 mm from left · 1 mm from top")
            fine_preview = shop.locator("#screen-trials canvas").nth(1).evaluate("c => c.toDataURL()")
            with shop.expect_download() as trial_download:
                shop.get_by_role("button", name="Download proof strip PDF").click()
            trials = Path(trial_download.value.path()).read_bytes()
            assert b"5 mm from left, 1 mm from top" in trials
            shop.get_by_role("radio", name="B · Fine round-dot", exact=False).check()
            expect(shop.locator("#card-screen")).to_contain_text("Stipple")
            shop.get_by_role("button", name="Apply screen to card").click()
            expect(shop.locator("#card-screen")).to_contain_text("Fine round-dot · 2 mm pitch")
            actual = shop.locator("#art").evaluate("""card => {
              const c = document.createElement('canvas');
              c.width = 160; c.height = 120;
              c.getContext('2d').drawImage(card, 20, 4, 160, 120, 0, 0, 160, 120);
              return c.toDataURL();
            }""")
            assert actual == fine_preview
            with shop.expect_download() as saved:
                shop.locator("#save").click()
            handoff = tmp_path / "approved.pull"
            saved.value.save_as(handoff)
            with shop.expect_download() as printed:
                shop.locator("#print").click()
            full = Path(printed.value.path()).read_bytes()

            receiver = context.new_page()
            receiver.goto(url)
            receiver.locator("#edition-file").set_input_files(handoff)
            expect(receiver.locator("#card-screen")).to_contain_text("Fine round-dot")
            receiver.get_by_role("button", name="Proof strip", exact=True).click()
            expect(receiver.get_by_role("radio", name="B · Fine round-dot", exact=False)).to_be_checked()
            expect(receiver.locator("#crop-position")).to_have_text("5 mm from left · 1 mm from top")
            receiver.set_viewport_size({"width": 390, "height": 844})
            assert receiver.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if shutil.which("node"):
                receipt = tmp_path / "reprint.pdf"
                for command, expected in [("plates", full), ("proof-strip", trials)]:
                    assert main([command, str(handoff), "--out", str(receipt)]) == 0
                    assert receipt.read_bytes() == expected
            assert not errors


def test_proof_a_seam_at_the_measured_slip_then_approve_undo_and_reprint(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the seam loupe")
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            context = browser.new_context(offline=True, accept_downloads=True, viewport={"width": 1024, "height": 900})
            shop = context.new_page()
            errors = []
            shop.on("pageerror", lambda error: errors.append(str(error)))
            shop.goto(url)
            shop.get_by_role("button", name="Trap a seam").click()
            shop.get_by_role("button", name="Try Harbour Flags").click()
            expect = pw.expect
            expect(shop.locator("#trap-view")).to_have_value("measured")
            expect(shop.locator("#trap-slip")).to_have_text("Plate 2 · 0.5 mm right")
            expect(shop.locator("#trap-result")).to_contain_text("84 new marks on plate 1")
            before, after = shop.locator("#trap-before"), shop.locator("#trap-after")
            pixel = "c => Array.from(c.getContext('2d').getImageData(96, 60, 1, 1).data).slice(0, 3)"
            assert before.evaluate(pixel) == [255, 244, 220]
            assert after.evaluate(pixel) == [237, 83, 49]
            shop.locator("#trap-ink").select_option("2")
            assert after.evaluate(pixel) == [23, 102, 98]
            shop.locator("#trap-ink").select_option("1")
            shop.locator("#trap-width").fill("1")
            expect(shop.locator("#trap-result")).to_contain_text("168 new marks")
            shop.locator("#trap-width").fill("0.5")
            shop.locator("#trap-view").select_option("first")
            assert before.evaluate(pixel) == [255] * 3 and after.evaluate(pixel) == [0] * 3
            shop.locator("#trap-view").select_option("second")
            assert before.evaluate("c => c.toDataURL()") == after.evaluate("c => c.toDataURL()")
            shop.locator("#trap-view").select_option("measured")
            # Moving off the flag and back must issue a fresh proposal.
            art = shop.locator("#seam-art")
            art.click(position={"x": 2, "y": 2})
            expect(shop.locator("#apply-trap")).to_be_disabled()
            box = art.bounding_box()
            art.click(position={"x": box["width"] / 2, "y": box["height"] / 2})
            art.press("ArrowDown")
            expect(shop.locator("#apply-trap")).to_be_enabled()
            with shop.expect_download() as pending:
                shop.locator("#save").click()
            assert json.loads(Path(pending.value.path()).read_bytes())["version"] == 1

            shop.locator("#apply-trap").click()
            expect(shop.locator("#caption")).to_have_text("As measured on the test pull")
            expect(shop.locator("#notice")).to_contain_text("84 trap marks to plate 1")
            shop.get_by_role("button", name="Trap a seam").click()
            shop.locator("#undo-trap").click()
            expect(shop.locator("#trap-result")).to_contain_text("84 new marks")
            shop.get_by_role("button", name="Edit plates").click()
            shop.get_by_role("button", name="Redo trap").click()
            with shop.expect_download() as saved:
                shop.locator("#save").click()
            handoff = tmp_path / "harbour-flags.pull"
            saved.value.save_as(handoff)
            assert json.loads(handoff.read_bytes())["version"] == 5
            with shop.expect_download() as printed:
                shop.locator("#print").click()
            approved = Path(printed.value.path()).read_bytes()

            receiver = context.new_page()
            receiver.on("pageerror", lambda error: errors.append(str(error)))
            receiver.goto(url)
            receiver.locator("#edition-file").set_input_files(handoff)
            expect(receiver.locator("#title")).to_have_text("Harbour Flags")
            with receiver.expect_download() as reprinted:
                receiver.locator("#print").click()
            assert Path(reprinted.value.path()).read_bytes() == approved
            if shutil.which("node"):
                receipt = tmp_path / "shop.pdf"
                assert main(["plates", str(handoff), "--out", str(receipt)]) == 0
                assert receipt.read_bytes() == approved
            receiver.set_viewport_size({"width": 390, "height": 844})
            receiver.get_by_role("button", name="Trap a seam").click()
            assert receiver.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors


def test_place_two_fronts_check_cuts_and_reopen_a_press_sheet_offline(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the sheet table")
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            context = browser.new_context(offline=True, accept_downloads=True)
            shop = context.new_page()
            errors = []
            shop.on("pageerror", lambda error: errors.append(str(error)))
            shop.goto(url)
            shop.get_by_role("button", name="Press sheet", exact=True).click()
            expect = pw.expect
            expect(shop.locator("#sheet-top-name")).to_have_text("Market Oranges")
            expect(shop.locator("#print-sheet")).to_be_disabled()
            shop.get_by_role("button", name="Try Oranges & Leaves").click()
            expect(shop.locator("#sheet-bottom-name")).to_have_text("Bay Leaves")
            expect(shop.locator("#sheet-stock")).to_have_text("Madder then Indigo on Oat cover")
            expect(shop.locator("#sheet-trims")).to_contain_text("44.5 and 152.5 mm")
            art = shop.locator("#sheet-art")
            proof = art.evaluate("c => c.toDataURL()")
            shop.locator("#sheet-view").select_option("first")
            drum1 = art.evaluate("c => c.toDataURL()")
            shop.locator("#sheet-view").select_option("second")
            assert len({proof, drum1, art.evaluate("c => c.toDataURL()")}) == 3
            # The table still holds the original swatch edition. Placing it
            # alongside a measured front must require a shared recipe.
            shop.locator("#place-card").click()
            expect(shop.locator("#sheet-fit")).to_contain_text("same measured ink recipe")
            expect(shop.locator("#save-sheet")).to_be_disabled()
            shop.locator("#sample-sheet").click()
            expect(shop.locator("#save-sheet")).to_be_enabled()
            shop.locator("#margin-left").fill("60")
            expect(shop.locator("#sheet-fit")).to_contain_text("inside the margins")
            expect(shop.locator("#print-sheet")).to_be_disabled()
            shop.locator("#margin-left").fill("18")
            shop.locator("#sheet-paper").select_option("letter")
            shop.locator("#sheet-gutter").fill("6.5")
            shop.locator("#swap-fronts").click()
            expect(shop.locator("#sheet-top-name")).to_have_text("Bay Leaves")
            with shop.expect_download() as saved:
                shop.locator("#save-sheet").click()
            handoff = tmp_path / "two-fronts.pullsheet"
            saved.value.save_as(handoff)
            data = json.loads(handoff.read_bytes())
            assert data["layout"] == {"sheet": "letter", "gutter": 6.5,
                                      "margins": {"top": 10, "right": 10, "bottom": 10, "left": 18}}
            with shop.expect_download() as printed:
                shop.locator("#print-sheet").click()
            approved = Path(printed.value.path()).read_bytes()

            receiver = context.new_page()
            receiver.on("pageerror", lambda error: errors.append(str(error)))
            receiver.set_viewport_size({"width": 390, "height": 844})
            receiver.goto(url)
            receiver.get_by_role("button", name="Press sheet", exact=True).click()
            receiver.locator("#sheet-file").set_input_files(handoff)
            expect(receiver.locator("#sheet-top-name")).to_have_text("Bay Leaves")
            expect(receiver.locator("#margin-left")).to_have_value("18")
            expect(receiver.locator("#print-sheet")).to_be_enabled()
            with receiver.expect_download() as reprinted:
                receiver.locator("#print-sheet").click()
            assert Path(reprinted.value.path()).read_bytes() == approved
            if shutil.which("node"):
                pdf = tmp_path / "reprint.pdf"
                assert main(["press-sheet", str(handoff), "--out", str(pdf)]) == 0
                assert pdf.read_bytes() == approved

            # Load the two individual editions at another position on the same stock.
            for slot, front in enumerate(reversed(data["fronts"])):
                receiver.locator(f'input[name="sheet-slot"][value="{slot}"]').check()
                receiver.locator("#front-file").set_input_files({
                    "name": "card.pull", "mimeType": "application/json", "buffer": json.dumps(front).encode()})
                expect(receiver.locator(["#sheet-top-name", "#sheet-bottom-name"][slot])).to_have_text(front["title"])
            expect(receiver.locator("#print-sheet")).to_be_enabled()
            assert receiver.evaluate("document.documentElement.scrollWidth <= innerWidth")
            with receiver.expect_download() as before_edit:
                receiver.locator("#print-sheet").click()
            original = Path(before_edit.value.path()).read_bytes()
            receiver.get_by_role("button", name="Inspect on table").click()
            expect(receiver.locator("#title")).to_have_text("Bay Leaves")
            receiver.locator("#grain").select_option("1")
            receiver.get_by_role("button", name="Press sheet", exact=True).click()
            with receiver.expect_download() as still_approved:
                receiver.locator("#print-sheet").click()
            assert Path(still_approved.value.path()).read_bytes() == original
            receiver.locator("#place-card").click()
            with receiver.expect_download() as replaced:
                receiver.locator("#print-sheet").click()
            assert Path(replaced.value.path()).read_bytes() != original
            assert not errors


def test_turn_the_sheet_letter_each_back_and_reprint_the_saved_pass(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the back press")
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            context = browser.new_context(offline=True, accept_downloads=True, viewport={"width": 390, "height": 844})
            shop = context.new_page()
            errors = []
            shop.on("pageerror", lambda error: errors.append(str(error)))
            shop.goto(url)
            shop.get_by_role("button", name="Press sheet", exact=True).click()
            expect = pw.expect
            expect(shop.locator("#turn-sheet")).to_be_disabled()
            shop.get_by_role("button", name="Try Oranges & Leaves").click()
            shop.get_by_role("button", name="Turn sheet over").click()
            pairing = shop.locator("#sheet-pairing")
            expect(pairing).to_have_text("Top back · “Leaves” behind Bay Leaves. Bottom back · “Oranges” behind Market Oranges.")
            with shop.expect_download() as sample:
                shop.get_by_role("button", name="Download back master").click()
            assert Path(sample.value.path()).read_bytes() == (Path(__file__).resolve().parents[1] /
                                                             "docs/oranges-and-leaves-back.pdf").read_bytes()
            short_proof = shop.locator("#sheet-art").evaluate("c => c.toDataURL()")
            shop.locator("#margin-bottom").fill("0")
            shop.locator("#margin-top").fill("46")
            expect(shop.locator("#sheet-art")).to_be_visible()
            expect(shop.locator("#print-back")).to_be_disabled()
            expect(shop.locator("#sheet-fit")).to_contain_text("after the short-edge turn")
            shop.locator("#sheet-turn").select_option("long")
            expect(shop.locator("#print-back")).to_be_enabled()
            shop.locator("#margin-top").fill("10")
            shop.locator("#margin-bottom").fill("10")
            expect(pairing).to_contain_text("Top back · “Oranges” behind Market Oranges.")
            assert shop.locator("#sheet-art").evaluate("c => c.toDataURL()") != short_proof

            shop.locator('input[name="sheet-slot"][value="0"]').check()
            expect(shop.locator("#back-credit")).to_have_value("Oranges")
            shop.get_by_label("Printed credit").fill("")
            expect(shop.locator("#print-back")).to_be_disabled()
            expect(shop.locator("#save-sheet")).to_be_disabled()
            shop.get_by_label("Printed credit").fill("Été at the market")
            shop.locator("#back-lines").select_option("5")
            shop.locator("#back-motif").select_option("plain")
            shop.locator("#back-ink").select_option("1")
            shop.get_by_role("button", name="Show fronts").click()
            shop.get_by_role("button", name="Swap fronts").click()
            shop.get_by_role("button", name="Turn sheet over").click()
            expect(shop.locator("#back-credit")).to_have_value("Leaves")
            expect(pairing).to_contain_text("Bottom back · “Été at the market” behind Market Oranges.")
            with shop.expect_download() as handoff:
                shop.get_by_role("button", name="Save sheet layout").click()
            saved = tmp_path / "lettered.pullsheet"
            handoff.value.save_as(saved)
            with shop.expect_download() as approved:
                shop.get_by_role("button", name="Download back master").click()
            master = Path(approved.value.path()).read_bytes()
            assert b"DRUM 1   Madder" in master

            shop.reload()
            shop.get_by_role("button", name="Press sheet", exact=True).click()
            shop.locator("#sheet-file").set_input_files(saved)
            shop.get_by_role("button", name="Turn sheet over").click()
            shop.locator('input[name="sheet-slot"][value="1"]').check()
            expect(shop.locator("#sheet-turn")).to_have_value("long")
            expect(shop.locator("#back-credit")).to_have_value("Été at the market")
            expect(shop.locator("#back-lines")).to_have_value("5")
            expect(shop.locator("#back-motif")).to_have_value("plain")
            expect(shop.locator("#back-ink")).to_have_value("1")
            with shop.expect_download() as reprint:
                shop.get_by_role("button", name="Download back master").click()
            assert Path(reprint.value.path()).read_bytes() == master
            if shutil.which("node"):
                output = tmp_path / "reprint.pdf"
                assert main(["press-sheet", str(saved), "--back", "--out", str(output)]) == 0
                assert output.read_bytes() == master
            assert shop.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors


def test_press_run_counts_batches_and_resumes_the_two_replacement_sheets(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the press run")
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            context = browser.new_context(offline=True, accept_downloads=True, viewport={"width": 390, "height": 844})
            shop = context.new_page()
            errors = []
            shop.on("pageerror", lambda error: errors.append(str(error)))
            shop.goto(url)
            expect = pw.expect
            shop.get_by_role("button", name="Press sheet", exact=True).click()
            shop.get_by_role("button", name="Try Oranges & Leaves").click()
            shop.get_by_role("button", name="Run this sheet").click()
            shop.get_by_label("Quantity of each card").fill("20")
            shop.get_by_role("button", name="Start run", exact=True).click()

            def count(page, stage, good, spoiled):
                page.locator("#run-pass").select_option(stage)
                page.get_by_label("Good sheets").fill(str(good))
                page.get_by_label("Spoiled sheets").fill(str(spoiled))
                page.get_by_role("button", name="Record batch", exact=True).click()

            expect(shop.locator("#run-ready")).to_have_text("20 sheets ready for this pass.")
            count(shop, "front-1", 20, 0)
            count(shop, "front-2", 20, 0)
            count(shop, "back", 18, 3)
            expect(shop.locator("#run-message")).to_contain_text("Only 20 sheets")
            shop.get_by_label("Spoiled sheets").fill("2")
            shop.get_by_label("Shift note (optional)").fill("Two wet backs.")
            shop.get_by_role("button", name="Record batch", exact=True).click()
            expect(shop.locator("#run-cards figcaption span")).to_have_text(["18 / 20 accepted"] * 2)
            expect(shop.locator("#run-log li").first).to_contain_text("Two wet backs.")

            # Preparing a different sheet at the table can't change this run's artwork or counts.
            shop.get_by_role("button", name="Press sheet", exact=True).click()
            shop.get_by_role("button", name="Swap fronts").click()
            shop.get_by_role("button", name="Press run", exact=True).click()
            expect(shop.locator("#run-cards strong")).to_have_text(["Market Oranges", "Bay Leaves"])
            with shop.expect_download() as saved:
                shop.get_by_role("button", name="Save run", exact=True).click()
            handoff = tmp_path / "evening.pullrun"
            saved.value.save_as(handoff)

            receiver = context.new_page()
            receiver.on("pageerror", lambda error: errors.append(str(error)))
            receiver.goto(url)
            receiver.get_by_role("button", name="Press run", exact=True).click()
            receiver.locator("#run-file").set_input_files(handoff)
            expect(receiver.locator("#run-cards figcaption span")).to_have_text(["18 / 20 accepted"] * 2)
            expect(receiver.locator("#run-rows td:last-child")).to_have_text(["2", "2", "2"])
            expect(receiver.locator("#run-rows td:nth-last-child(2)")).to_have_text(["2", "0", "0"])
            expect(receiver.locator("#run-pass option:enabled")).to_have_count(1)
            # A damaged handoff leaves the live ticket and the operator's note intact.
            receiver.locator("#run-file").set_input_files({"name": "bad.pullrun", "mimeType": "application/json", "buffer": b"{}"})
            expect(receiver.locator("#run-message")).to_contain_text("Open a Second Pull")
            expect(receiver.locator("#run-log li").first).to_contain_text("Two wet backs.")
            for stage in ["front-1", "front-2", "back"]:
                count(receiver, stage, 2, 0)
            expect(receiver.locator("#run-next")).to_contain_text("Order filled")
            expect(receiver.locator("#run-entry")).to_be_hidden()
            expect(receiver.locator("#run-cards figcaption span")).to_have_text(["20 / 20 accepted"] * 2)
            receiver.get_by_role("button", name="Undo last batch", exact=True).click()
            expect(receiver.locator("#run-ready")).to_have_text("2 sheets ready for this pass.")
            expect(receiver.locator("#run-pass")).to_have_value("back")
            assert receiver.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors


def test_inspect_missing_indigo_and_keep_the_orange_card(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the inspection loupe")
    scan = Path(__file__).resolve().parents[1] / "examples/missing-indigo.png"
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            context = browser.new_context(offline=True, accept_downloads=True, viewport={"width": 1100, "height": 900})
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url)
            expect = pw.expect
            page.get_by_role("button", name="Press run", exact=True).click()
            page.get_by_role("button", name="Try missing ink").click()
            readings = page.locator("#inspection-cards")
            expect(readings.locator("strong")).to_have_text(["All marks match", "40,538 marks differ"])
            expect(readings).to_contain_text("Ink 2 · Indigo · 40,538 missing · 0 extra")
            leaves = readings.locator("canvas").last
            page.get_by_label("Compare marks").select_option("1")
            first = leaves.evaluate("c => c.toDataURL()")
            page.get_by_label("Compare marks").select_option("2")
            assert leaves.evaluate("c => c.toDataURL()") != first

            # Sight the standalone PNG as a shop scan, using the scaled overview then the native loupe.
            page.get_by_role("button", name="Remove uncounted pull").click()
            page.locator("#production-file").set_input_files(scan)
            expect(page.locator("#production-progress")).to_have_text("0 of 4 crosses marked")
            expect(page.locator("#inspection-message")).to_be_empty()
            page.locator("#production-zoom").select_option("6")
            sheet, loupe = page.locator("#production-overview"), page.locator("#production-loupe")
            for x, y in [(212.13, 279.305), (1287.97, 305.545), (1248.01, 1759.645), (172.17, 1733.405)]:
                sheet.scroll_into_view_if_needed()
                box = sheet.bounding_box()
                u, v = round(box["x"] + x * box["width"] / 1480), round(box["y"] + y * box["height"] / 2040)
                page.mouse.click(u, v)
                aim_x, aim_y = (u - box["x"]) * 1480 / box["width"], (v - box["y"]) * 2040 / box["height"]
                loupe.scroll_into_view_if_needed()
                box = loupe.bounding_box()
                page.mouse.click(round(box["x"] + box["width"] * (0.5 + (x - aim_x) * 6 / 330)),
                                 round(box["y"] + box["height"] * (0.5 + (y - aim_y) * 6 / 220)))
            expect(readings).to_be_visible()
            expect(readings).to_contain_text("Ink 2 · Indigo · 40,538 missing · 0 extra")
            with page.expect_download() as saved:
                page.get_by_role("button", name="Save run", exact=True).click()
            handoff = tmp_path / "check-this-sheet.pullrun"
            saved.value.save_as(handoff)

            receiver = context.new_page()
            receiver.on("pageerror", lambda error: errors.append(str(error)))
            receiver.goto(url)
            receiver.get_by_role("button", name="Press run", exact=True).click()
            receiver.locator("#run-file").set_input_files(handoff)
            receiver.get_by_label("Decision for top card, Market Oranges").select_option("keep")
            receiver.get_by_label("Decision for bottom card, Bay Leaves").select_option("reject")
            receiver.get_by_role("button", name="Record both cards").click()
            expect(receiver.locator("#run-cards figcaption span")).to_have_text(["20 / 20 accepted", "19 / 20 accepted · 1 still due"])
            expect(receiver.locator("#run-rows td:last-child")).to_have_text(["1", "1", "1"])
            expect(receiver.locator("#inspection-cards b")).to_have_text(["Kept", "Rejected"])
            expect(receiver.locator("#count-cards")).to_be_hidden()
            receiver.set_viewport_size({"width": 390, "height": 844})
            assert receiver.evaluate("document.documentElement.scrollWidth <= innerWidth")
            receiver.get_by_role("button", name="Undo last batch").click()
            expect(receiver.locator("#count-cards")).to_be_visible()
            expect(receiver.locator("#run-cards figcaption span")).to_have_text(["19 / 20 accepted"] * 2)
            assert not errors


def test_pack_the_signed_sheet_and_compare_a_separate_reissue_at_an_offline_table(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates both print tables")
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    root = Path(__file__).resolve().parents[1]
    errors = []

    def open_table(browser):
        context = browser.new_context(offline=True, accept_downloads=True, viewport={"width": 1100, "height": 900})
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.get_by_role("button", name="Press run", exact=True).click()
        return page

    def save(page, button, filename):
        with page.expect_download() as saved:
            page.get_by_role("button", name=button, exact=True).click()
        path = tmp_path / filename
        saved.value.save_as(path)
        return path

    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            expect = pw.expect
            sender = open_table(browser)
            sender.get_by_role("button", name="Try second shop").click()
            sender.get_by_text("Original masters and finished run", exact=True).click()
            finished = save(sender, "Save finished run", "approved.pullrun")
            sender.locator("#run-file").set_input_files(finished)
            sender.get_by_text("Pack for a second shop", exact=True).click()
            expect(sender.get_by_label("Accepted reference sheet")).to_have_value("4")
            package = save(sender, "Save shop package", "handoff.pullpack")
            sender.context.close()

            receiver = open_table(browser)
            receiver.locator("#package-file").set_input_files(package)
            receiver.get_by_text("Original masters and finished run", exact=True).click()
            for button, name in [("Approved drum PDF", "drums"), ("Approved back PDF", "back")]:
                assert save(receiver, button, name + ".pdf").read_bytes() == (root / f"docs/oranges-and-leaves-{name}.pdf").read_bytes()
            stock = save(receiver, "Save original recipe", "original.ink.json")
            assert json.loads(stock.read_bytes()) == json.loads((root / "examples/madder-indigo-oat.ink.json").read_bytes())
            reference = save(receiver, "Save reference scan", "accepted.png").read_bytes()
            assert reference[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack(">II", reference[16:24]) == (840, 1188)
            receiver.get_by_label("Card to compare").select_option(label="Bay Leaves")
            scan = receiver.locator("#accepted-proof").evaluate("c => c.toDataURL()")
            receiver.locator("#local-recipe-file").set_input_files(root / "examples/madder-indigo-blue-flax.ink.json")
            expect(receiver.locator("#local-stock")).to_have_text("Madder then Indigo on Blue flax")
            proof = receiver.locator("#local-proof").evaluate("c => c.toDataURL()")
            colour = receiver.locator("#local-proof").evaluate("c => Array.from(c.getContext('2d').getImageData(0, 0, 1, 1).data)")
            assert colour == [204, 223, 226, 255] and proof != scan
            receiver.get_by_label("Local quantity of each card").fill("7")
            receiver.get_by_role("button", name="Start reissue", exact=True).click()
            expect(receiver.locator("#local-count")).to_have_text("0 / 7 accepted")
            expect(receiver.locator("#original-count")).to_have_text("20 / 20 accepted")
            for stage in ["front-1", "front-2", "back"]:
                receiver.locator("#run-pass").select_option(stage)
                receiver.get_by_label("Good sheets").fill("2")
                receiver.get_by_role("button", name="Record batch", exact=True).click()
            expect(receiver.locator("#local-count")).to_have_text("2 / 7 accepted")
            local = save(receiver, "Save run", "local.pullrun")
            receiver.context.close()

            resumed = open_table(browser)
            resumed.locator("#run-file").set_input_files(local)
            resumed.get_by_label("Card to compare").select_option(label="Bay Leaves")
            expect(resumed.locator("#local-count")).to_have_text("2 / 7 accepted")
            expect(resumed.locator("#original-count")).to_have_text("20 / 20 accepted")
            assert resumed.locator("#accepted-proof").evaluate("c => c.toDataURL()") == scan
            assert resumed.locator("#local-proof").evaluate("c => c.toDataURL()") == proof
            resumed.set_viewport_size({"width": 390, "height": 844})
            assert resumed.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors


def test_check_both_faces_on_the_light_table_and_sight_a_fresh_pull(tmp_path, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the back register")
    assets = Path(__file__).resolve().parents[1] / "src/one_row_apart/second_pull_assets"
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        with driver.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome")) as browser:
            page = browser.new_page(offline=True, accept_downloads=True, viewport={"width": 1120, "height": 900})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(url)
            expect = pw.expect
            page.get_by_role("button", name="Press sheet", exact=True).click()
            page.get_by_role("button", name="Try back register sample").click()
            expect(page.locator("#duplex-shift")).to_have_text("2 mm down")
            expect(page.locator("#duplex-move")).to_have_text("2 mm up")
            expect(page.locator("#duplex-pairing")).to_contain_text("Bay Leaves / Market Oranges")
            page.locator("#duplex-detail").select_option("0")
            # Measure where the two actual image elements put their ink, independent of the guide canvas.
            def projected_gap():
                return page.locator("#duplex-stage").evaluate("""stage => {
                  function onGlass(side, x, y) {
                    const img = stage.querySelector('.duplex-' + side);
                    const p = new DOMPoint(x,y).matrixTransform(new DOMMatrix(img.style.transform));
                    return [p.x/p.w, p.y/p.w];
                  }
                  const f = onGlass('front', 124, 1070), b = onGlass('back', 190, 261);
                  const mm = 24 / stage.getBoundingClientRect().width;
                  return [(b[0]-f[0])*mm, (b[1]-f[1])*mm];
                }""")
            assert projected_gap() == pytest.approx([0, 2], abs=0.02)
            page.get_by_role("button", name="Preview press move").click()
            assert projected_gap() == pytest.approx([0, 0], abs=0.02)
            assert page.locator("#duplex-offsets dd").all_text_contents() == ["In register"] * 4
            with page.expect_download() as download:
                page.get_by_role("button", name="Save back readings").click()
            saved = tmp_path / "sample.json"
            download.value.save_as(saved)
            sample = json.loads(saved.read_text())
            if shutil.which("node"):
                assert main(["register", "--back", str(saved)]) == 0
                assert "Move back pass  2 mm up" in capsys.readouterr().out

            page.get_by_role("button", name="Return to press sheet").click()
            page.get_by_role("button", name="Try Oranges & Leaves").click()
            page.get_by_role("button", name="Check back registration").click()
            expect(page.locator("#duplex-result")).to_be_hidden()
            for side in ("front", "back"):
                page.locator(f"#duplex-{side}-file").set_input_files(assets / sample[side]["name"])
                expect(page.locator("#duplex-scan-name")).to_have_text(sample[side]["name"])
            page.locator("#duplex-face").select_option("front")
            page.locator("#duplex-zoom").select_option("6")
            overview, loupe = page.locator("#duplex-overview"), page.locator("#duplex-loupe")
            for side in ("front", "back"):
                scan = sample[side]
                expect(page.locator("#duplex-face")).to_have_value(side)
                for x, y in scan["paper"] + scan["crosses"]:
                    overview.scroll_into_view_if_needed()
                    box = overview.bounding_box()
                    u = round(box["x"] + x * box["width"] / scan["width"])
                    v = round(box["y"] + y * box["height"] / scan["height"])
                    page.mouse.click(u, v)
                    aim_x = (u - box["x"]) * scan["width"] / box["width"]
                    aim_y = (v - box["y"]) * scan["height"] / box["height"]
                    loupe.scroll_into_view_if_needed()
                    box = loupe.bounding_box()
                    page.mouse.click(round(box["x"] + box["width"] * (0.5 + (x - aim_x) * 6 / 330)),
                                     round(box["y"] + box["height"] * (0.5 + (y - aim_y) * 6 / 220)))
            expect(page.locator("#duplex-move")).to_have_text("2 mm up")
            page.get_by_text("Mark the two scans", exact=True).click()
            page.get_by_role("button", name="Clear this face").click()
            expect(page.locator("#duplex-progress")).to_have_text("Front 8 of 8 · Back 0 of 8")
            expect(page.locator("#duplex-result")).to_be_hidden()
            page.get_by_role("button", name="Return to press sheet").click()
            page.locator("#sheet-turn").select_option("long")
            page.get_by_role("button", name="Run this sheet").click()
            page.get_by_role("button", name="Start run", exact=True).click()
            page.get_by_role("button", name="Check back registration").click()
            expect(page.locator("#duplex-job")).to_contain_text("long-edge turn (left to right)")
            expect(page.locator("#duplex-progress")).to_have_text("Front 0 of 8 · Back 0 of 8")
            page.set_viewport_size({"width": 390, "height": 844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.get_by_role("button", name="Return to press run").click()
            expect(page.locator("#run-cards")).to_contain_text("0 / 20 accepted")
            assert not errors


def test_follow_and_print_the_cut_ticket_from_either_workbench(capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the cutter")
    root = Path(__file__).resolve().parents[1]
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with driver.chromium.launch(executable_path=executable) as browser:
            context = browser.new_context(offline=True, viewport={"width": 390, "height": 844}, accept_downloads=True)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url)
            def button(name):
                return page.get_by_role("button", name=name, exact=True)

            expect = pw.expect
            button("Press sheet").click()
            expect(button("Make cut ticket")).to_be_disabled()
            button("Try trim sample").click()
            page.get_by_label("Cutting face").select_option("back")
            expect(page.locator("#cut-pair li").first).to_contain_text("Pile B · Bay Leaves")
            with page.expect_download() as download:
                button("Download cut ticket").click()
            assert Path(download.value.path()).read_bytes() == (root / "docs/trim-stack-ticket.pdf").read_bytes()
            before = page.locator("#cut-art").evaluate("c => c.toDataURL()")
            page.get_by_text("Measure the first sheet", exact=True).click()
            page.get_by_label("From left", exact=True).fill("35")
            page.get_by_label("From top", exact=True).fill("49.5")
            button("Use measured corner").click()
            expect(page.locator("#cut-gauge")).to_contain_text("175 mm")
            page.get_by_label("From left", exact=True).fill("200")
            button("Use measured corner").click()
            expect(page.locator("#cut-corner-message")).to_contain_text("uncut sheet")
            expect(page.locator("#cut-gauge")).to_contain_text("175 mm")
            button("Use sheet layout").click()
            for i, gauge in enumerate([176, 150, 256.5, 208, 100, 100]):
                expect(page.locator("#cut-position")).to_have_text(f"Cut {i + 1} of 6")
                expect(page.locator("#cut-gauge")).to_contain_text(f"Set {gauge} mm")
                if i == 1:
                    expect(page.get_by_label("Cutting face")).to_be_disabled()
                    assert before != page.locator("#cut-art").evaluate("c => c.toDataURL()")
                if i == 4:
                    expect(page.locator("#cut-outcome")).to_contain_text("Set pile A aside")
                button("Mark cut done").click()
            expect(page.locator("#cut-piles")).to_contain_text("Pile A · Market Oranges")
            expect(page.locator("#cut-piles")).to_contain_text("Pile B · Bay Leaves")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            button("Previous cut").click()
            expect(page.locator("#cut-outcome")).to_contain_text("8 mm gutter")
            button("Mark cut done").click()
            button("Start another stack").click()
            expect(page.get_by_label("Cutting face")).to_be_enabled()
            button("Return to press sheet").click()
            page.locator("#sheet-turn").select_option("long")
            button("Turn sheet over").click()
            button("Make cut ticket").click()
            expect(page.locator("#cut-gauge")).to_contain_text("184 mm")
            expect(page.locator("#cut-pair li").first).to_contain_text("Pile A · Market Oranges")
            button("Press run").click()
            page.locator("#run-file").set_input_files(root / "examples/oranges-and-leaves.pullrun")
            button("Make cut ticket").click()
            # The run has its own centred sheet even though the bench has an off-centre layout.
            expect(page.locator("#cut-gauge")).to_contain_text("180 mm")
            button("Return to press run").click()
            expect(page.locator("#run-cards")).to_contain_text("18 / 20 accepted")
            assert not errors
