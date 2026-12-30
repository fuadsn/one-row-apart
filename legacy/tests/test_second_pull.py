"""Reprint an edition and read its marks and physical registration in other tools."""

import base64
import json
import re
import shutil
import subprocess
import webbrowser
import xml.etree.ElementTree as ET
import zlib
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import url2pathname

import pytest

from one_row_apart.cli import main


ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "docs/market-oranges-plates.pdf"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(not NODE, reason="Node.js 18+ runs the press outside a browser")


def test_default_print_table_runs_from_outside_the_checkout(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    launched = []
    monkeypatch.setattr(webbrowser, "open", launched.append)
    for args, calls in [(["--no-browser"], 0), ([], 1), (["press"], 2), (["press", "--no-browser"], 2)]:
        assert main(args) == 0
        title, location = capsys.readouterr().out.splitlines()
        assert title == "Second Pull · Two-ink postcard press"
        url = location.removeprefix("Print table  ")
        assert urlsplit(url).scheme == "file"
        assert launched == [url] * calls
    page = Path(url2pathname(urlsplit(url).path))
    html = page.read_text(encoding="utf-8")
    assert "<h1>Second Pull</h1>" in html
    for asset in re.findall(r'(?:href|src)="([^"]+)"', html):
        assert (page.parent / asset).is_file()
    assert list(tmp_path.iterdir()) == []
    with pytest.raises(SystemExit) as result:
        main(["--help"])
    assert result.value.code == 0
    assert "two-ink postcard press" in capsys.readouterr().out


@needs_node
def test_separation_registration_and_portable_edition_engine():
    subprocess.run([NODE, Path(__file__).with_name("second_pull.test.js")], check=True, timeout=30)


@needs_node
def test_registration_from_pixels_on_the_supplied_scan(tmp_path, capsys):
    """Sight the ink strokes in the raster independently of the built-in sample readings."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("FFmpeg reads the supplied scan")
    scan = ROOT / "src/one_row_apart/second_pull_assets/market-oranges-scan.png"
    width, height = 2520, 3564
    pixels = subprocess.run([ffmpeg, "-v", "error", "-i", scan, "-f", "rawvideo", "-pix_fmt", "rgb24",
                             "-threads", "1", "-"], check=True, capture_output=True, timeout=10).stdout
    assert len(pixels) == width * height * 3
    red, teal = bytes((237, 83, 49)), bytes((23, 102, 98))

    def sight(box, ink):
        left, top, right, bottom = box
        columns, rows = Counter(), Counter()
        for y in range(top, bottom):
            for x in range(left, right):
                i = (y * width + x) * 3
                if pixels[i:i + 3] == ink:
                    columns[x] += 1
                    rows[y] += 1
        # The long vertical and horizontal strokes intersect at the centre.
        centre = []
        for projection in (columns, rows):
            peak = max(projection.values())
            band = [pos for pos, hits in projection.items() if hits > peak / 2]
            centre.append((min(band) + max(band) + 1) / 2)
        return centre

    upper, lower = (230, 1050, 335, 1145), (2200, 2420, 2310, 2515)
    marks = {"ruleStart": sight((150, 3170, 230, 3230), red), "ruleEnd": sight((754, 3170, 820, 3230), red),
             "upperFirst": sight(upper, red), "upperSecond": sight(upper, teal),
             "lowerFirst": sight(lower, red), "lowerSecond": sight(lower, teal)}
    readings = tmp_path / "shop-readings.json"
    readings.write_text(json.dumps({"width": width, "height": height, "marks": marks}))
    assert main(["register", str(readings)]) == 0
    report = capsys.readouterr().out
    assert "12 px/mm" in report
    assert report.count("1.5 mm right, 0.5 mm down") == 3  # both sightings and their mean
    assert "Move plate 2    1.5 mm left, 0.5 mm up" in report
    assert report.count("In register") == 2  # both crosses in the adjusted preview
    assert main(["register"]) == 0
    assert capsys.readouterr().out == report


@needs_node
def test_register_rejects_incomplete_or_unreadable_readings(tmp_path, capsys):
    path = tmp_path / "marks.json"
    for bad in [b"", b"{", b'{"width":200,"height":300,"marks":{}}', b" " * 65537]:
        path.write_bytes(bad)
        assert main(["register", str(path)]) == 2
        result = capsys.readouterr()
        assert result.err and not result.out
        assert path.read_bytes() == bad


@needs_node
def test_installed_renderer_reprints_the_distributed_masters(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert main(["plates", "--out", "from-shop.pdf"]) == 0
    pdf = Path("from-shop.pdf").read_bytes()
    assert pdf == SAMPLE.read_bytes()
    assert pdf.count(b"/Type /Page ") == 2
    assert pdf.count(b"/MediaBox [0 0 595.276 841.89]") == 2


def test_printed_masks_recombine_to_the_published_proof_at_every_position(tmp_path):
    extractor = shutil.which("pdfimages")
    ffmpeg = shutil.which("ffmpeg")
    if not extractor or not ffmpeg:
        pytest.skip("Poppler reads the printed masks and FFmpeg reads the published colour proof")
    subprocess.run([extractor, SAMPLE, tmp_path / "plate"], check=True, timeout=10)
    plates = sorted(tmp_path.glob("plate-*.pbm"))
    assert len(plates) == 2
    masks = []
    for path in plates:
        magic, size, body = path.read_bytes().split(b"\n", 2)
        assert (magic, size) == (b"P4", b"300 200")
        assert len(body) == 38 * 200
        masks.append(body)

    counts = [0] * 4
    colour = bytearray()
    stock, first, second = (255, 244, 220), (237, 87, 57), (23, 107, 114)
    for y in range(200):
        for x in range(300):
            i, bit = y * 38 + x // 8, 128 >> (x % 8)
            a, b = (bool(mask[i] & bit) for mask in masks)
            counts[a + 2 * b] += 1
            for paper, ink_a, ink_b in zip(stock, first, second):
                reflected = paper * (ink_a / 255 if a else 1) * (ink_b / 255 if b else 1)
                colour.append(round(reflected))
    assert counts == [20244, 14432, 11071, 14253]
    read = subprocess.run(
        [ffmpeg, "-v", "error", "-i", ROOT / "docs/market-oranges.png", "-vf", "format=rgb24,scale=300:200:flags=neighbor",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-threads", "1", "-"],
        capture_output=True, check=True, timeout=10)
    assert read.stdout == colour


def portrait_edition(colours=((255, 255, 255), (255, 0, 0), (0, 0, 255), (0, 0, 0))):
    """A second shop's independent file. Each quadrant needs a different set of inks."""
    width, height = 400, 600
    paper, red, blue, both = (bytes((*c, 255)) for c in colours)
    top = paper * (width // 2) + red * (width // 2)
    bottom = blue * (width // 2) + both * (width // 2)
    picture = top * (height // 2) + bottom * (height // 2)
    return {"format": "second-pull", "version": 1, "title": "Épreuve (portrait)", "width": width, "height": height,
            "settings": {"first": "#ff0000", "second": "#0000ff", "stock": "#ffffff", "grain": 1, "sheet": "letter"},
            "rgbaDeflate": base64.b64encode(zlib.compress(picture)).decode()}


@needs_node
def test_received_portrait_prints_to_scale_in_the_right_quadrants_with_registered_crosses(tmp_path):
    rasterizer = shutil.which("pdftoppm")
    if not rasterizer:
        pytest.skip("Poppler measures the printed portrait in physical page coordinates")
    file = tmp_path / "visitor.pull"
    file.write_text(json.dumps(portrait_edition()))
    output = tmp_path / "portrait.pdf"
    assert main(["plates", str(file), "--out", str(output)]) == 0
    assert output.read_bytes().count(b"/MediaBox [0 0 612 792]") == 2
    subprocess.run([rasterizer, "-gray", "-r", "127", output, tmp_path / "press"], check=True, timeout=10)
    # 127 dpi is exactly 5 px/mm. Measure the actual pages, including the printer's marks.
    x, y = (215.9 - 100) / 2, (279.4 - 150) / 2
    for plate in [1, 2]:
        magic, dims, max_value, pixels = (tmp_path / f"press-{plate}.pgm").read_bytes().split(b"\n", 3)
        assert magic == b"P5" and max_value == b"255"
        width, height = map(int, dims.split())
        assert abs(width / 5 - 215.9) <= 0.2 and abs(height / 5 - 279.4) <= 0.2

        def pixel(u, v):
            return pixels[int(v * 5) * width + int(u * 5)]

        for du, dv in [(1, 1), (99, 1), (1, 149), (99, 149)]:
            inked = du > 50 if plate == 1 else dv > 75
            assert pixel(x + du, y + dv) == (0 if inked else 255)
        for du, dv in [(-1, 145), (101, 145), (95, -1), (95, 151)]:
            assert pixel(x + du, y + dv) == 255
        for du in [-7, 107]:
            for dv in [-7, 157]:
                assert pixel(x + du, y + dv) < 150
        rule_y = 279.4 - 30
        assert pixel(16.5, rule_y) < 150 and pixel(65.5, rule_y) < 150
        assert pixel(15, rule_y) == 255 and pixel(67, rule_y) == 255


@needs_node
def test_bad_handoff_preserves_prior_masters_and_source(tmp_path, capsys):
    edition = tmp_path / "returned.pull"
    out = tmp_path / "run.pdf"
    out.write_bytes(b"prior masters")
    for invalid in (b"", b"{", b"{}", b"x" * (2 * 1024 * 1024 + 1)):
        edition.write_bytes(invalid)
        assert main(["plates", str(edition), "--out", str(out)]) == 2
        assert out.read_bytes() == b"prior masters"
        assert edition.read_bytes() == invalid
    assert main(["plates", str(out), "--out", str(out)]) == 2
    assert "different from the input" in capsys.readouterr().err
    assert out.read_bytes() == b"prior masters"
    assert set(tmp_path.iterdir()) == {edition, out}


def test_missing_node_names_the_offline_table(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(shutil, "which", lambda _: None)
    assert main(["plates", "--out", str(tmp_path / "print.pdf")]) == 2
    assert "one-row-apart press" in capsys.readouterr().err
    assert list(tmp_path.iterdir()) == []


@needs_node
@pytest.mark.parametrize(("sheet", "page_width", "page_height"), [("a4", 210, 297), ("letter", 215.9, 279.4)])
def test_ink_strip_prints_the_four_patch_states_on_two_registered_masters(tmp_path, sheet, page_width, page_height):
    rasterizer = shutil.which("pdftoppm")
    if not rasterizer:
        pytest.skip("Poppler reads the ink-strip masters in physical millimetres")
    pdf = tmp_path / "strip.pdf"
    assert main(["ink-strip", "--sheet", sheet, "--out", str(pdf)]) == 0
    assert pdf.read_bytes().count(b"/Type /Page ") == 2
    subprocess.run([rasterizer, "-gray", "-r", "127", pdf, tmp_path / "pass"], check=True, timeout=10)
    left, top = (page_width - 160) / 2, (page_height - 64) / 2
    for plate in (1, 2):
        magic, dims, maximum, pixels = (tmp_path / f"pass-{plate}.pgm").read_bytes().split(b"\n", 3)
        width, height = map(int, dims.split())
        assert magic == b"P5" and maximum == b"255"
        assert abs(width / 5 - page_width) <= 0.2 and abs(height / 5 - page_height) <= 0.2

        def pixel(x, y):
            return pixels[int(y * 5) * width + int(x * 5)]

        for state in range(4):
            x, y = left + 6 + 40 * state, top + 22
            for u in (0.6, 14, 27.4):
                for v in (0.6, 14, 27.4):
                    assert pixel(x + u, y + v) == (0 if state & plate else 255)
            for u, v in [(-1, 14), (29, 14), (14, -1), (14, 29)]:
                assert pixel(x + u, y + v) == 255
        for x in (left - 7, left + 167):
            for y in (top - 7, top + 71):
                assert pixel(x, y) < 150


@needs_node
def test_apply_a_portable_recipe_or_reprint_it_from_an_edition(tmp_path):
    recipe_path = ROOT / "examples/madder-indigo-oat.ink.json"
    recipe = json.loads(recipe_path.read_text())
    original = portrait_edition(bytes.fromhex(recipe["colours"][key][1:]) for key in ("stock", "first", "second", "both"))
    card = tmp_path / "visitor.pull"
    card.write_text(json.dumps(original))
    estimated = tmp_path / "estimated.pdf"
    measured = tmp_path / "measured.pdf"
    reprint = tmp_path / "reprint.pdf"
    assert main(["plates", str(card), "--out", str(estimated)]) == 0
    assert main(["plates", str(card), "--recipe", str(recipe_path), "--out", str(measured)]) == 0
    assert json.loads(card.read_text()) == original
    saved = {**original, "version": 2, "settings": {**original["settings"], "recipe": recipe}}
    card.write_text(json.dumps(saved))
    assert main(["plates", str(card), "--out", str(reprint)]) == 0
    result = reprint.read_bytes()
    assert result == measured.read_bytes()
    assert result.count(b"/MediaBox [0 0 612 792]") == 2
    assert b"Madder" in result and b"Indigo" in result and b"Oat cover" in result
    bitmaps = rb"/AHx ID\n([\da-f]+)>"
    inked = re.findall(bitmaps, result)
    assert len(inked) == 2
    assert inked != re.findall(bitmaps, estimated.read_bytes())
    for plate, bitmap in enumerate(inked, 1):
        mask = bytes.fromhex(bitmap.decode())
        for x, y in [(25, 37), (75, 37), (25, 112), (75, 112)]:
            state = (x >= 50) + 2 * (y >= 75)
            black = mask[y * 13 + x // 8] & (128 >> (x % 8)) == 0
            assert black == bool(state & plate)
    # A recipe can also be put straight onto the bundled Market Oranges picture.
    assert main(["plates", "--recipe", str(recipe_path), "--out", str(reprint)]) == 0
    assert b"Market Oranges" in reprint.read_bytes()


@needs_node
def test_incomplete_or_unreadable_recipe_preserves_editions_and_existing_output(tmp_path, capsys):
    original = (ROOT / "examples/madder-indigo-oat.ink.json").read_bytes()
    recipe = tmp_path / "batch.ink.json"
    output = tmp_path / "plates.pdf"
    output.write_bytes(b"previous plates")
    for bad in (b"", b"{", b"null", b" " * 8193, original.replace(b"#684253", b"pink")):
        recipe.write_bytes(bad)
        assert main(["plates", "--recipe", str(recipe), "--out", str(output)]) == 2
        assert capsys.readouterr().err
        assert recipe.read_bytes() == bad
        assert output.read_bytes() == b"previous plates"
    recipe.write_bytes(original)
    assert main(["plates", "--recipe", str(recipe), "--out", str(recipe)]) == 2
    assert recipe.read_bytes() == original


def master_bitmaps(pdf):
    """Read the placement in PDF points, pixel dimensions and one-bit samples of each printed image."""
    pattern = (rb"q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm\n"
               rb"BI /W (\d+) /H (\d+) /BPC 1 /CS /G /I false /F /AHx ID\n([\da-f]+)>")
    return [(tuple(map(float, match[:4])), int(match[4]), int(match[5]), bytes.fromhex(match[6].decode()))
            for match in re.findall(pattern, pdf)]


@needs_node
def test_pick_fine_round_dot_on_paper_and_recover_both_printed_masks_in_the_full_card(tmp_path):
    strip = tmp_path / "trials.pdf"
    assert main(["proof-strip", "--out", str(strip)]) == 0
    proof = strip.read_bytes()
    assert proof == (ROOT / "docs/orange-slice-strip.pdf").read_bytes()
    assert proof.count(b"/Type /Page ") == 2
    for label in (b"A   Stipple", b"B   Fine round-dot", b"C   Coarse round-dot"):
        assert proof.count(label) == 2
    assert b"83 mm from left, 33 mm from top" in proof
    assert all(name in proof for name in (b"Madder", b"Indigo", b"Oat cover"))
    trials = master_bitmaps(proof)
    assert len(trials) == 6

    recipe = ROOT / "examples/madder-indigo-oat.ink.json"
    full = tmp_path / "card.pdf"
    pt = 72 / 25.4
    for column, (screen, grain) in enumerate([("stipple", 0.5), ("round-fine", 0.25), ("round-coarse", 0.25)]):
        assert main(["plates", "--screen", screen, "--recipe", str(recipe), "--out", str(full)]) == 0
        masters = master_bitmaps(full.read_bytes())
        assert len(masters) == 2
        for pass_index, (card_box, card_width, card_height, card_bits) in enumerate(masters):
            # PDF uses bottom-left page coordinates. Both passes must hit the
            # same 40 x 30 mm rectangle, with no enlargement of a trial.
            box, width, height, trial_bits = trials[pass_index * 3 + column]
            assert box == pytest.approx(tuple(v * pt for v in (40, 30, 33 + 52 * column, 133.5)), abs=0.001)
            assert card_box == pytest.approx(tuple(v * pt for v in (150, 100, 30, 98.5)), abs=0.001)
            assert (width * grain, height * grain) == (40, 30)
            assert (card_width * grain, card_height * grain) == (150, 100)
            assert len(set(trial_bits)) > 2
            # Read individual bits: the crop starts mid-byte and mid-screen-cell.
            left, top = int(83 / grain), int(33 / grain)
            for y in range(height):
                for x in range(width):
                    source = card_bits[(y + top) * ((card_width + 7) // 8) + (x + left) // 8]
                    trial = trial_bits[y * ((width + 7) // 8) + x // 8]
                    assert bool(source & (128 >> ((x + left) % 8))) == bool(trial & (128 >> (x % 8)))


@needs_node
def test_print_a_saved_portrait_strip_at_the_trim_and_preserve_it_on_a_bad_crop(tmp_path, capsys):
    recipe = ROOT / "examples/madder-indigo-oat.ink.json"
    edition = portrait_edition()
    card = tmp_path / "edition.pull"
    saved = {**edition, "version": 3, "crop": {"x": 60, "y": 120},
             "settings": {**edition["settings"], "recipe": json.loads(recipe.read_text()), "screen": "round-coarse"}}
    card.write_text(json.dumps(saved))
    output = tmp_path / "letter.pdf"
    assert main(["proof-strip", str(card), "--out", str(output)]) == 0
    printed = output.read_bytes()
    assert printed.count(b"/MediaBox [0 0 612 792]") == 2
    assert b"60 mm from left, 120 mm from top" in printed
    assert len(master_bitmaps(printed)) == 6
    card.write_text(json.dumps(edition))
    assert main(["proof-strip", str(card), "--recipe", str(recipe), "--crop", "60", "120", "--out", str(output)]) == 0
    assert output.read_bytes() == printed
    assert main(["proof-strip", str(card), "--crop", "61", "120", "--out", str(output)]) == 2
    assert "0 to 60 from the left" in capsys.readouterr().err
    assert output.read_bytes() == printed
    assert main(["proof-strip", str(card), "--out", str(card)]) == 2
    assert json.loads(card.read_text()) == edition


@needs_node
def test_reprint_the_brushed_plum_sample_from_a_saved_edition(tmp_path, capsys):
    # Save the example with the very same writer the print table uses.
    assets = ROOT / "src/one_row_apart/second_pull_assets"
    saved = subprocess.run([NODE, "-e", "require('./signed-plum.js')().then(require('./edition.js').encode)"
                            ".then(file => process.stdout.write(JSON.stringify(file)))"],
                           cwd=assets, check=True, capture_output=True, timeout=10).stdout
    card = tmp_path / "signed-plum.pull"
    card.write_bytes(saved)
    sample, reprint = tmp_path / "shop.pdf", tmp_path / "reprint.pdf"
    assert main(["plates", "--sample", "signed-plum", "--out", str(sample)]) == 0
    assert main(["plates", str(card), "--out", str(reprint)]) == 0
    pdf = reprint.read_bytes()
    assert pdf == sample.read_bytes()
    masters = master_bitmaps(pdf)
    assert len(masters) == 2
    for plate, (_, width, height, bits) in enumerate(masters, 1):
        assert (width, height) == (600, 400)

        def ink(x, y):
            col, row = int(x * 4), int(y * 4)
            return not bits[row * 75 + col // 8] & (128 >> (col % 8))

        # Follow the bend of the highlight and both sides of the leaf signature.
        assert all(not ink(x, y) for x, y in [(99, 68), (100, 64.5), (102, 61.5), (104, 60)])
        assert all(ink(x, y) == (plate == 1) for x, y in [(124, 87), (127, 85), (130.5, 81.75),
                                                           (134, 78.5), (128.75, 80), (129.5, 85)])
        assert ink(107.5, 67)  # The fruit alongside the highlight still takes both inks.
    assert card.read_bytes() == saved

    broken = {**json.loads(saved), "editsDeflate": base64.b64encode(zlib.compress(b"short")).decode()}
    card.write_text(json.dumps(broken))
    assert main(["plates", str(card), "--out", str(reprint)]) == 2
    assert "plate edit layer" in capsys.readouterr().err
    assert reprint.read_bytes() == pdf


@needs_node
def test_trap_closes_the_slipped_flag_seam_on_the_exported_masters(tmp_path, capsys):
    before, after = tmp_path / "flags.pdf", tmp_path / "trapped.pdf"
    sample = ["plates", "--sample", "harbour-flags"]
    assert main([*sample, "--out", str(before)]) == 0
    assert main([*sample, "--trap", "75", "50", "0.5", "--out", str(after)]) == 0
    printed = after.read_bytes()
    original, trapped = (master_bitmaps(pdf) for pdf in (before.read_bytes(), printed))
    assert len(original) == len(trapped) == 2
    assert original[1] == trapped[1]
    assert original[0][:3] == trapped[0][:3] == original[1][:3]
    _, width, height, _ = original[0]
    assert (width, height) == (300, 200)

    def ink(page, x, y):
        return not page[3][y * ((width + 7) // 8) + x // 8] & (128 >> (x % 8))

    changed = {(x, y) for y in range(height) for x in range(width)
               if ink(original[0], x, y) != ink(trapped[0], x, y)}
    assert changed == {(150, y) for y in range(36, 120)}
    for x, y in changed:
        assert not ink(original[0], x, y)
        assert ink(trapped[0], x, y)
        assert ink(trapped[1], x, y)  # Aligned overlap in the physical masters.
        assert not ink(trapped[1], x - 1, y)  # On a slipped pull only plate 1 covers this line.

    reverse = tmp_path / "spread-second.pdf"
    assert main([*sample, "--trap-ink", "2", "--trap", "75", "50", "1", "--out", str(reverse)]) == 0
    first, second = master_bitmaps(reverse.read_bytes())
    assert first == original[0]
    assert {(x, y) for y in range(height) for x in range(width) if ink(original[1], x, y) != ink(second, x, y)} == {
        (x, y) for y in range(36, 120) for x in [148, 149]}

    for options in [["--trap", "9", "1", "1"], ["--trap", "75", "50", "0.25"],
                    ["--trap", "75", "nan", "0.5"], ["--trap-ink", "2"]]:
        assert main([*sample, *options, "--out", str(after)]) == 2
        assert capsys.readouterr().err
        assert after.read_bytes() == printed


def test_marked_flag_scan_shows_a_half_mm_slip_and_bare_paper_at_the_join():
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("FFmpeg reads the supplied test pull")
    path = ROOT / "src/one_row_apart/second_pull_assets/harbour-flags-scan.png"
    rgb = subprocess.run([ffmpeg, "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24",
                          "-threads", "1", "-"], check=True, capture_output=True, timeout=10).stdout
    assert len(rgb) == 1680 * 2376 * 3
    first, second, paper = bytes((237, 83, 49)), bytes((23, 102, 98)), bytes((255, 244, 220))

    def row(left, right, y):
        return [rgb[i:i + 3] for i in range(3 * (y * 1680 + left), 3 * (y * 1680 + right), 3)]

    # Sight the two ticks of the 50 mm rule, then the vertical arm of each cross.
    rule = row(100, 550, 2140)
    px_per_mm = (rule.index(first, 50) - rule.index(first)) / 50
    assert px_per_mm == 8
    for x, y in [(184, 732), (1496, 1644)]:
        arms = row(x - 8, x + 12, y + 8)
        assert (arms.index(second) - arms.index(first)) / px_per_mm == 0.5
    for y in range(940, 1260):
        detail = row(832, 852, y)
        left, right = detail.index(paper), detail.index(second)
        assert (right - left) / px_per_mm == 0.5
        assert detail == [first] * left + [paper] * (right - left) + [second] * (len(detail) - right)


@needs_node
def test_a4_sheet_recovers_both_approved_fronts_at_actual_size_from_each_drum(tmp_path):
    output = tmp_path / "drums.pdf"
    assert main(["press-sheet", "--out", str(output)]) == 0
    printed = output.read_bytes()
    assert printed == (ROOT / "docs/oranges-and-leaves-drums.pdf").read_bytes()
    assert printed.count(b"/MediaBox [0 0 595.276 841.89]") == 2
    pages = re.findall(rb"\nstream\n(.*?)endstream", printed, re.S)
    assert len(pages) == 2
    singles = [["--recipe", str(ROOT / "examples/madder-indigo-oat.ink.json")], ["--sample", "bay-leaves"]]
    approved = []
    for options in singles:
        assert main(["plates", *options, "--out", str(output)]) == 0
        approved.append(master_bitmaps(output.read_bytes()))
    pt = 72 / 25.4
    for drum, (page, ink) in enumerate(zip(pages, [b"Madder", b"Indigo"])):
        assert f"DRUM {drum + 1} / 2".encode() in page and ink in page
        assert all(label in page for label in (b"Market Oranges", b"Bay Leaves", b"Oat cover", b"50 mm"))
        masks = master_bitmaps(page)
        assert len(masks) == 2
        for position, (box, width, height, bits) in enumerate(masks):
            # From the top on A4 the cuts are at 44.5, 144.5, 152.5 and 252.5 mm.
            from_bottom = [152.5, 44.5][position]
            assert box == pytest.approx(tuple(mm * pt for mm in (150, 100, 30, from_bottom)), abs=0.001)
            assert (width, height) == [(300, 200), (600, 400)][position]
            # Compare every bit, including the padding at the end of each native row.
            assert (width, height, bits) == approved[position][drum][1:]


def test_both_printed_sheets_have_eight_matching_trim_corners_and_a_clear_cutting_lane(tmp_path):
    rasterizer = shutil.which("pdftoppm")
    if not rasterizer:
        pytest.skip("Poppler sights the trim ticks on the drum masters")
    pdf = ROOT / "docs/oranges-and-leaves-drums.pdf"
    subprocess.run([rasterizer, "-gray", "-r", "203.2", pdf, tmp_path / "drum"], check=True, timeout=10)
    # Eight pixels per millimetre on the rasterized page, measured from the printed face.
    for drum in (1, 2):
        magic, size, maximum, pixels = (tmp_path / f"drum-{drum}.pgm").read_bytes().split(b"\n", 3)
        width, height = map(int, size.split())
        assert magic == b"P5" and maximum == b"255"
        assert width / 8 == pytest.approx(210, abs=0.13) and height / 8 == pytest.approx(297, abs=0.13)

        def sight(x, y):
            col, row = round(x * 8), round(y * 8)
            return min(min(pixels[r * width + col - 1:r * width + col + 2]) for r in range(row - 1, row + 2))

        for cx, sx in [(30, -1), (180, 1)]:
            for cy, sy in [(44.5, -1), (144.5, 1), (152.5, -1), (252.5, 1)]:
                assert sight(cx + sx * 4, cy) < 100 and sight(cx, cy + sy * 2.5) < 100
                assert sight(cx + sx * 4, cy + sy * 2.5) == 255
            for cy, sy in [(44.5, -1), (252.5, 1)]:
                assert sight(cx + sx * 7, cy + sy * 7) < 100
        for row in range(144 * 8 + 5, 152 * 8 + 3):
            assert min(pixels[row * width + 31 * 8:row * width + 179 * 8]) == 255
        centre = int(148.5 * 8) * width
        assert min(pixels[centre:centre + width]) == 255


@needs_node
def test_letter_sheet_turns_a_legacy_portrait_and_reprints_its_saved_layout(tmp_path):
    portrait = portrait_edition()
    landscape = {**portrait, "title": "Red field", "width": 600, "height": 400,
                 "rgbaDeflate": base64.b64encode(zlib.compress(bytes([255, 0, 0, 255]) * 600 * 400)).decode()}
    paths = [tmp_path / "top.pull", tmp_path / "bottom.pull"]
    for path, card in zip(paths, [landscape, portrait]):
        path.write_text(json.dumps(card))
    pdf = tmp_path / "pair.pdf"
    assert main(["press-sheet", *map(str, paths), "--sheet", "letter", "--gutter", "6.5",
                 "--margins", "12", "14", "8", "18", "--out", str(pdf)]) == 0
    printed = pdf.read_bytes()
    assert printed.count(b"/MediaBox [0 0 612 792]") == 2
    masks = master_bitmaps(printed)
    assert len(masks) == 4
    for i, (box, width, height, bits) in enumerate(masks):
        left, top = 34.95, 38.45 + (i % 2) * 106.5
        assert box == pytest.approx(tuple(mm * 72 / 25.4 for mm in (150, 100, left, 279.4 - top - 100)), abs=0.001)
        assert (width, height) == (150, 100)
        if i % 2:
            drum = i // 2 + 1
            for y in range(height):
                for x in range(width):
                    # Clockwise, a mark in the original lower half is now on the left.
                    first, second = y >= 50, x < 75
                    assert (bits[y * 19 + x // 8] & (128 >> (x % 8)) == 0) == (first if drum == 1 else second)
    layout = {"sheet": "letter", "gutter": 6.5, "margins": {"top": 12, "right": 14, "bottom": 8, "left": 18}}
    saved = tmp_path / "visitor.pullsheet"
    saved.write_text(json.dumps({"format": "second-pull-sheet", "version": 1,
                                 "layout": layout, "fronts": [landscape, portrait]}))
    assert main(["press-sheet", str(saved), "--out", str(pdf)]) == 0
    assert pdf.read_bytes() == printed
    assert main(["press-sheet", str(saved), "--sheet", "a4", "--out", str(pdf)]) == 0
    assert pdf.read_bytes().count(b"/MediaBox [0 0 595.276 841.89]") == 2
    assert json.loads(saved.read_bytes())["layout"] == layout


@needs_node
def test_bad_sheet_or_mismatched_stock_preserves_fronts_and_previous_drums(tmp_path, capsys):
    card = portrait_edition()
    first, second = tmp_path / "first.pull", tmp_path / "second.pull"
    first.write_text(json.dumps(card))
    second.write_text(json.dumps({**card, "settings": {**card["settings"], "stock": "#ebebeb"}}))
    output = tmp_path / "drums.pdf"
    output.write_bytes(b"previous pair")
    pair = [str(first), str(second)]
    for args, expected in [(pair, "swatches"), ([str(first)], ".pullsheet"), ([*pair, str(first)], "two .pull"),
                           (["--gutter", "nan"], "gutter"), (["--gutter", "1"], "two cuts"),
                           (["--margins", "0", "45", "0", "0"], "inside the margins")]:
        assert main(["press-sheet", *args, "--out", str(output)]) == 2
        assert expected in capsys.readouterr().err
        assert output.read_bytes() == b"previous pair"
    for path in (first, second):
        before = path.read_bytes()
        assert main(["press-sheet", *pair, "--out", str(path)]) == 2
        assert "different from the input" in capsys.readouterr().err
        assert path.read_bytes() == before


@needs_node
@pytest.mark.parametrize(("edge", "paper", "page_w", "page_h", "options"), [
    ("short", "a4", 210, 297, []),
    ("long", "letter", 215.9, 279.4, ["--gutter", "6", "--margins", "14", "8", "10", "16"]),
    ("short", "letter", 215.9, 279.4, ["--gutter", "6", "--margins", "14", "8", "10", "16"]),
])
def test_read_each_credit_and_address_rules_behind_its_printed_front(tmp_path, edge, paper, page_w, page_h, options):
    raster, text = shutil.which("pdftoppm"), shutil.which("pdftotext")
    if not raster or not text:
        pytest.skip("Poppler reads the back master and sights its trim marks")
    front, back = tmp_path / "fronts.pdf", tmp_path / "back.pdf"
    args = ["press-sheet", "--sheet", paper, *options]
    assert main([*args, "--out", str(front)]) == 0
    assert main([*args, "--back", "--turn", edge, "--out", str(back)]) == 0
    printed = back.read_bytes()
    if not options:
        assert printed == (ROOT / "docs/oranges-and-leaves-back.pdf").read_bytes()
    assert printed.count(b"/Type /Page ") == 1
    assert set(re.findall(rb"([\d.]+ [\d.]+ [\d.]+) (?:rg|RG)\b", printed)) == {b"0 0 0"}
    extracted = subprocess.run([text, "-bbox", back, "-"], check=True, capture_output=True, timeout=10).stdout
    words = {word.text: word.attrib for word in ET.fromstring(extracted).findall(".//{*}word")}
    subprocess.run([raster, "-singlefile", "-gray", "-r", "203.2", back, tmp_path / "turned"], check=True, timeout=10)
    _, dims, _, pixels = (tmp_path / "turned.pgm").read_bytes().split(b"\n", 3)
    width = int(dims.split()[0])

    def sight(x, y):
        col, row = round(x * 8), round(y * 8)
        return min(min(pixels[r * width + col - 1:r * width + col + 2]) for r in range(row - 1, row + 2))

    # Start from the actual drum's two image placements. Follow a physical cut
    # across the paper turn and read only the lettering inside that card.
    masks = master_bitmaps(front.read_bytes())[:2]
    assert [(w, h) for _, w, h, _ in masks] == [(300, 200), (600, 400)]
    pt = 72 / 25.4
    for (box, _, _, _), credit, lines in zip(masks, ["Oranges", "Leaves"], [4, 3]):
        w, h, left, from_foot = (v / pt for v in box)
        top = from_foot if edge == "short" else page_h - from_foot - h
        if edge == "long":
            left = page_w - left - w
        word = words[credit]
        assert float(word["xMin"]) / pt == pytest.approx(left + 8, abs=0.1)
        assert top + 85 < float(word["yMin"]) / pt < float(word["yMax"]) / pt < top + 92
        for cx, sx in [(left, -1), (left + w, 1)]:
            for cy, sy in [(top, -1), (top + h, 1)]:
                assert sight(cx + sx * 4, cy) < 150
                assert sight(cx, cy + sy * 2.5) < 150
                assert sight(cx + sx * 4, cy + sy * 2.5) == 255
            outside = top if top < page_h / 2 else top + h
            assert sight(cx + sx * 7, outside + (-7 if top < page_h / 2 else 7)) < 150
        for i in range(5):
            assert (sight(left + 112, top + 84 - 9 * i) < 100) == (i < lines)
        assert sight(left + 35, top + 55) == 255  # Room to write the message.


@needs_node
def test_saved_back_pass_and_custom_credits_reprint_from_legacy_editions(tmp_path, capsys):
    card = portrait_edition()
    other = {**card, "title": "Second portrait"}
    args = ["press-sheet", "--back"]
    path, output = tmp_path / "pair.pullsheet", tmp_path / "back.pdf"
    layout = {"sheet": "a4", "gutter": 8, "margins": dict.fromkeys(["top", "right", "bottom", "left"], 10)}
    legacy = {"format": "second-pull-sheet", "version": 1, "layout": layout, "fronts": [card, other]}
    path.write_text(json.dumps(legacy))
    assert main([*args, str(path), "--out", str(output)]) == 0
    files = [tmp_path / "first.pull", tmp_path / "second.pull"]
    for dest, source in zip(files, legacy["fronts"]):
        dest.write_text(json.dumps(source))
    first_print = output.read_bytes()
    assert main([*args, *map(str, files), "--out", str(output)]) == 0
    assert output.read_bytes() == first_print

    credits = ["L’été (Zoë)", "Rue des Fleurs"]
    assert main([*args, str(path), "--turn", "long", "--back-ink", "1", "--credits", *credits, "--out", str(output)]) == 0
    approved = output.read_bytes()
    assert b"DRUM 1" in approved and b"long edge" in approved and approved != first_print
    reader = shutil.which("pdftotext")
    if reader:
        words = subprocess.run([reader, "-raw", output, "-"], check=True, capture_output=True, timeout=10).stdout.decode()
        assert words.index(credits[0]) < words.index(credits[1])
    saved = {**legacy, "version": 2, "reverse": {"turn": "long", "ink": 1,
             "cards": [{"credit": credit, "lines": 4, "motif": "plain"} for credit in credits]}}
    path.write_text(json.dumps(saved))
    assert main([*args, str(path), "--out", str(output)]) == 0
    assert output.read_bytes() == approved
    for flags, error in [(["--turn", "short", "--margins", "46", "10", "0", "10"], "ticket"),
                         (["--credits", "", "Second"], "credit"), (["--credits", "☂", "Second"], "font")]:
        assert main([*args, str(path), *flags, "--out", str(output)]) == 2
        assert error in capsys.readouterr().err
        assert output.read_bytes() == approved
    assert json.loads(path.read_bytes()) == saved


@needs_node
def test_press_run_shift_handoff_and_printing_the_enclosed_masters(tmp_path, capsys):
    current = tmp_path / "order.pullrun"
    assert main(["press-run", "--order", "20", "--out", str(current)]) == 0
    for stage, good, spoiled in [("front-1", 20, 0), ("front-2", 20, 0), ("back", 18, 2)]:
        after = tmp_path / f"{stage}.pullrun"
        note = ["--note", "Two wet backs."] if spoiled else []
        assert main(["press-run", str(current), "--record", stage, str(good), str(spoiled), *note, "--out", str(after)]) == 0
        current = after
    capsys.readouterr()
    handoff = current.read_bytes()
    assert main(["press-run", str(current)]) == 0
    report = capsys.readouterr().out
    assert "Market Oranges   18 / 20 accepted" in report and "Bay Leaves   18 / 20 accepted" in report
    assert "Front 1 · Madder   20 good · 0 spoiled · 2 ready · 2 still due" in report
    assert "Front 2 · Indigo   20 good · 0 spoiled · 0 ready · 2 still due" in report
    assert "Back · Drum 2 · Indigo   18 good · 2 spoiled · 0 ready · 2 still due" in report
    assert "Two wet backs." in report
    assert current.read_bytes() == handoff
    assert main(["press-run", str(ROOT / "examples/oranges-and-leaves.pullrun")]) == 0
    bundled = capsys.readouterr().out
    assert main(["press-run"]) == 0
    assert capsys.readouterr().out == bundled
    assert "Bay Leaves   18 / 20 accepted" in bundled
    for flags, master in [([], "drums"), (["--back"], "back")]:
        pdf = tmp_path / f"{master}.pdf"
        assert main(["press-sheet", str(current), *flags, "--out", str(pdf)]) == 0
        assert pdf.read_bytes() == (ROOT / f"docs/oranges-and-leaves-{master}.pdf").read_bytes()


@needs_node
def test_press_run_counts_follow_a_legacy_sheet_and_a_bad_batch_preserves_both_files(tmp_path, capsys):
    card = portrait_edition()
    sheet = {"format": "second-pull-sheet", "version": 1, "fronts": [card, {**card, "title": "Violet"}],
             "layout": {"sheet": "letter", "gutter": 6, "margins": dict.fromkeys(["top", "right", "bottom", "left"], 10)}}
    source, run, output = (tmp_path / name for name in ["layout.pullsheet", "visitor.pullrun", "next.pullrun"])
    source.write_text(json.dumps(sheet))
    assert main(["press-run", str(source), "--order", "7", "--out", str(run)]) == 0
    assert "Violet   0 / 7 accepted" in capsys.readouterr().out
    output.write_bytes(b"previous shift")
    prior = run.read_bytes()
    for args in [["--record", "back", "1", "0"], ["--record", "front-1", "2.5", "0"],
                 ["--record", "front-1", "7", "1"], ["--note", "orphaned note"]]:
        assert main(["press-run", str(run), *args, "--out", str(output)]) == 2
        assert run.read_bytes() == prior and output.read_bytes() == b"previous shift"
    assert main(["press-run", str(run), "--record", "front-1", "3", "1", "--out", str(run)]) == 2
    assert run.read_bytes() == prior
    run.write_text("{")
    assert main(["press-run", str(run), "--out", str(output)]) == 2
    assert output.read_bytes() == b"previous shift"


@needs_node
def test_inspect_a_pull_on_the_cli_and_print_the_same_approved_sheet(tmp_path, capsys):
    waiting = tmp_path / "last-sheet.pullrun"
    assert main(["press-run", "--sample-inspection", "--out", str(waiting)]) == 0
    report = capsys.readouterr().out
    assert "Market Oranges   19 / 20 accepted" in report
    assert "One sheet reserved" in report
    top, bottom = report.split("Bottom · Bay Leaves · awaiting decision")
    assert "Top · Market Oranges · awaiting decision" in top and top.count("0 missing · 0 extra") == 2
    assert "Front 1 · Madder   0 missing · 0 extra" in bottom
    assert "Front 2 · Indigo   40538 missing · 0 extra" in bottom
    pending = json.loads(waiting.read_bytes())
    assert pending["version"] == 2 and pending["pendingPull"]["name"] == "missing-indigo.png"
    # The standalone scan an operator can open has the same pixels as the portable sample.
    if ffmpeg := shutil.which("ffmpeg"):
        scan = ROOT / "examples/missing-indigo.png"
        pixels = subprocess.run([ffmpeg, "-v", "error", "-i", scan, "-f", "rawvideo", "-pix_fmt", "rgba",
                                 "-threads", "1", "-"], check=True, capture_output=True, timeout=10).stdout
        assert pixels == zlib.decompress(base64.b64decode(pending["pendingPull"]["rgbaDeflate"]))

    sorted_run = tmp_path / "sorted.pullrun"
    assert main(["press-run", str(waiting), "--decide", "keep", "reject", "--out", str(sorted_run)]) == 0
    capsys.readouterr()
    assert main(["press-run", str(sorted_run)]) == 0
    report = capsys.readouterr().out
    assert "Market Oranges   20 / 20 accepted · 0 still due" in report
    assert "Bay Leaves   19 / 20 accepted · 1 still due" in report
    assert "Front 1 · Madder   20 good · 0 spoiled · 1 ready · 1 still due" in report
    assert "Top · Market Oranges · kept" in report and "Bottom · Bay Leaves · rejected" in report
    assert json.loads(waiting.read_bytes()) == pending
    ticket = json.loads(sorted_run.read_bytes())
    assert ticket["batches"][-1]["pull"] == pending["pendingPull"]

    for flags, master in [([], "drums"), (["--back"], "back")]:
        pdf = tmp_path / f"{master}.pdf"
        assert main(["press-sheet", str(sorted_run), *flags, "--out", str(pdf)]) == 0
        assert pdf.read_bytes() == (ROOT / f"docs/oranges-and-leaves-{master}.pdf").read_bytes()

    before = waiting.read_bytes()
    assert main(["press-run", str(sorted_run), "--decide", "keep", "reject", "--out", str(waiting)]) == 2
    assert waiting.read_bytes() == before
    assert main(["press-run", str(waiting), "--record", "back", "1", "0", "--out", str(sorted_run)]) == 2
    assert json.loads(sorted_run.read_bytes()) == ticket


@needs_node
def test_receive_the_master_files_byte_for_byte_and_order_a_separate_stock_run(tmp_path, monkeypatch, capsys):
    sample = json.loads((ROOT / "examples/oranges-and-leaves.pullpack").read_bytes())
    for side in ("drums", "back"):
        stored = sample["masters"][side]
        pdf = zlib.decompress(base64.b64decode(stored["deflate"], validate=True))
        assert len(pdf) == stored["length"]
        assert pdf == (ROOT / f"docs/oranges-and-leaves-{side}.pdf").read_bytes()

    # The first printer used their own titles, credits and turn on this run.
    ticket = sample["run"]
    ticket["sheet"]["fronts"][0]["title"] = "March oranges"
    ticket["sheet"]["reverse"]["turn"] = "long"
    ticket["sheet"]["reverse"]["cards"][0]["credit"] = "Édition de mars"
    sender, receiver = tmp_path / "first", tmp_path / "second"
    sender.mkdir()
    receiver.mkdir()
    monkeypatch.chdir(sender)
    original = Path("approved.pullrun")
    original.write_text(json.dumps(ticket))
    assert main(["press-sheet", str(original), "--out", "drums.pdf"]) == 0
    assert main(["press-sheet", str(original), "--back", "--out", "back.pdf"]) == 0
    assert main(["press-pack", str(original), "--reference-batch", "4", "--out", "march.pullpack"]) == 0
    assert json.loads(original.read_text()) == ticket

    shutil.copy("march.pullpack", receiver)
    monkeypatch.chdir(receiver)
    handoff = Path("march.pullpack")
    before = handoff.read_bytes()
    for flags, name in [([], "drums.pdf"), (["--back"], "back.pdf")]:
        assert main(["press-sheet", str(handoff), *flags, "--out", name]) == 0
        assert Path(name).read_bytes() == (sender / name).read_bytes()

    stock = ROOT / "examples/madder-indigo-blue-flax.ink.json"
    assert main(["press-run", str(handoff), "--order", "12", "--recipe", str(stock), "--out", "local.pullrun"]) == 0
    capsys.readouterr()
    assert main(["press-run", "local.pullrun", "--record", "front-1", "7", "1", "--out", "next.pullrun"]) == 0
    report = capsys.readouterr().out
    assert "20 of each accepted" in report and "March oranges   0 / 12 accepted" in report
    assert "Madder then Indigo on Blue flax" in report and "7 good · 1 spoiled · 5 ready" in report
    assert main(["press-sheet", "next.pullrun", "--out", "flax.pdf"]) == 0
    local_drums = Path("flax.pdf").read_bytes()
    assert b"Blue flax" in local_drums and b"Oat cover" not in local_drums
    assert master_bitmaps(local_drums) == master_bitmaps(Path("drums.pdf").read_bytes())
    assert main(["press-sheet", "next.pullrun", "--back", "--out", "flax-back.pdf"]) == 0
    assert Path("flax-back.pdf").read_bytes().replace(b"Blue flax", b"Oat cover") == Path("back.pdf").read_bytes()
    assert json.loads(Path("next.pullrun").read_text())["reference"] == json.loads(before)
    assert handoff.read_bytes() == before


@needs_node
def test_an_invalid_shop_handoff_or_recipe_preserves_the_output(tmp_path, capsys):
    sample = ROOT / "examples/oranges-and-leaves.pullpack"
    output = tmp_path / "previous"
    output.write_bytes(b"previous work")
    broken = tmp_path / "damaged.pullpack"
    file = json.loads(sample.read_bytes())
    file["masters"]["back"]["deflate"] = "missing"
    broken.write_text(json.dumps(file))
    recipe = tmp_path / "bad.ink.json"
    recipe.write_text("null")
    for args in [
        ["press-sheet", str(broken), "--back"],
        ["press-sheet", str(sample), "--gutter", "10"],
        ["press-run", str(sample), "--order", "2", "--recipe", str(recipe)],
        ["press-run", str(sample), "--record", "back", "1", "0"],
        ["press-pack", str(ROOT / "examples/oranges-and-leaves.pullrun")],
    ]:
        assert main([*args, "--out", str(output)]) == 2
        assert capsys.readouterr().err and output.read_bytes() == b"previous work"
    assert main(["press-pack", str(broken), "--out", str(broken)]) == 2
    assert json.loads(broken.read_text()) == file


@needs_node
def test_measure_back_pass_from_both_sample_rasters_at_their_own_scales(tmp_path, capsys):
    """Take all sixteen readings from the two PNGs, independently of the sample's saved points."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("FFmpeg reads the two face scans")
    assets = ROOT / "src/one_row_apart/second_pull_assets"

    def sight(face):
        path = assets / f"cut-check-{face}.png"
        header = path.read_bytes()[:24]
        width, height = (int.from_bytes(header[i:i + 4], "big") for i in (16, 20))
        rgb = subprocess.run([ffmpeg, "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24",
                              "-threads", "1", "-"], capture_output=True, check=True, timeout=10).stdout
        # The scanner bed is dark. Find the first and last paper pixels along both axes.
        def red(x, y):
            return rgb[(y * width + x) * 3]

        xs = [x for x in range(width) if red(x, height // 2) > 160]
        ys = [y for y in range(height) if red(width // 2, y) > 160]
        left, right, top, foot = min(xs), max(xs) + 1, min(ys), max(ys) + 1
        sx, sy = (right - left) / 210, (foot - top) / 297
        corners = [[left, top], [right, top], [right, foot], [left, foot]]

        # Search around each nominal cross. The longest dark row and column meet at its printed centre.
        def cross(mm_x, mm_y):
            columns, rows = Counter(), Counter()
            for y in range(round(top + (mm_y - 3.5) * sy), round(top + (mm_y + 3.5) * sy)):
                for x in range(round(left + (mm_x - 3.5) * sx), round(left + (mm_x + 3.5) * sx)):
                    if red(x, y) < 218:
                        columns[x] += 1
                        rows[y] += 1
            centre = []
            for counts in (columns, rows):
                peak = max(counts.values())
                assert peak > 3 * min(sx, sy)
                band = [pos for pos, hits in counts.items() if hits >= peak / 2]
                centre.append((min(band) + max(band) + 1) / 2)
            return centre

        frame = [(23, 37.5), (187, 37.5), (187, 259.5), (23, 259.5)]
        return {"name": path.name, "width": width, "height": height, "paper": corners,
                "crosses": [cross(x, y) for x, y in frame]}

    readings = {"format": "second-pull-back-registration", "version": 1, "turn": "short",
                "layout": {"sheet": "a4", "gutter": 8, "margins": dict.fromkeys(("left", "right", "top", "bottom"), 10)},
                "front": sight("front"), "back": sight("back")}
    saved = tmp_path / "back-readings.json"
    saved.write_text(json.dumps(readings))
    assert main(["register", "--back", str(saved)]) == 0
    report = capsys.readouterr().out
    assert "short-edge turn · as seen from the back" in report
    for line in report.splitlines()[2:]:
        before = line.split(" / ")[0]
        y = re.search(r"([\d.]+) mm (up|down)", before)
        assert y and float(y[1]) == pytest.approx(2, abs=0.2)
        assert y[2] == ("up" if line.startswith("Move back pass") else "down")
        x = re.search(r"([\d.]+) mm (left|right)", before)
        assert x is None or float(x[1]) < 0.2
    assert main(["register", str(saved)]) == 0
    assert capsys.readouterr().out == report
    assert main(["register", "--back"]) == 0
    sample = capsys.readouterr().out
    assert "Move back pass  2 mm up" in sample and sample.count("In register") == 4


@needs_node
def test_back_report_rejects_partial_readings_without_suggesting_a_move(tmp_path, capsys):
    path = tmp_path / "partial.json"
    path.write_text(json.dumps({"format": "second-pull-back-registration", "version": 1, "turn": "long",
                                "layout": {"sheet": "letter", "gutter": 6,
                                           "margins": dict.fromkeys(("top", "right", "bottom", "left"), 10)},
                                "front": {"width": 900, "height": 1100, "paper": [None] * 4}}))
    assert main(["register", "--back", str(path)]) == 2
    result = capsys.readouterr()
    assert not result.out and "Front scan" in result.err and "paper corners" in result.err


def cut_piles(ticket, width, height):
    """Execute the printed gauge settings on paper. Read no geometry from the diagram."""
    stops = [float(n) for n in re.findall(rb"\(([\d.]+) mm\) Tj", ticket)]
    edges = re.findall(rb"\((?:Original|Trimmed) (right|left|top|bottom) edge against the gauge\.\) Tj", ticket)
    names = iter(re.findall(rb"\((?:Set|Keep) pile ([AB]) (?:aside from|at) the gauge\.\) Tj", ticket))
    assert len(stops) == len(edges) == 6
    active = (0, 0, width, height)
    piles, waste = {}, []
    for n, (edge, stop) in enumerate(zip(edges, stops, strict=True)):
        left, top, right, bottom = active
        if edge == b"right":
            at = right - stop
            held, free = (at, top, right, bottom), (left, top, at, bottom)
        elif edge == b"left":
            at = left + stop
            held, free = (left, top, at, bottom), (at, top, right, bottom)
        elif edge == b"top":
            at = top + stop
            held, free = (left, top, right, at), (left, at, right, bottom)
        else:
            at = bottom - stop
            held, free = (left, at, right, bottom), (left, top, right, at)
        for l, t, r, b in (held, free):
            assert left <= l < r <= right and top <= t < b <= bottom
        if n >= 4:
            piles[next(names)] = held
        if n == 4:
            active = free
        else:
            waste.append(free)
            active = held
    assert sum((r - l) * (b - t) for l, t, r, b in [*piles.values(), *waste]) == pytest.approx(width * height)
    return stops, piles, waste


@needs_node
@pytest.mark.parametrize(("flags", "turn", "shift", "expected", "first_pile"), [
    ([], None, 0, [176, 150, 248.5, 208, 100, 100], b"B"),
    (["--back"], "short", 0, [176, 150, 256.5, 208, 100, 100], b"A"),
    (["--back", "--turn", "long"], "long", 0, [184, 150, 248.5, 208, 100, 100], b"B"),
    (["--back", "--front-trim", "35", "49.5"], "short", 1, [175, 150, 257.5, 208, 100, 100], b"A"),
])
def test_cut_ticket_yields_the_two_printed_fronts(tmp_path, flags, turn, shift, expected, first_pile):
    source = ROOT / "examples/trim-stack.pullsheet"
    before = source.read_bytes()
    ticket, drums = tmp_path / "cuts.pdf", tmp_path / "drums.pdf"
    assert main(["press-sheet", str(source), "--cut-ticket", *flags, "--out", str(ticket)]) == 0
    pdf = ticket.read_bytes()
    assert pdf.count(b"/Type /Page ") == 1
    assert b"Market Oranges" in pdf and b"Bay Leaves" in pdf
    assert b"Back / Leaves" in pdf and b"Back / Oranges" in pdf
    if flags == ["--back"]:
        assert pdf == (ROOT / "docs/trim-stack-ticket.pdf").read_bytes()
    if shift:
        assert b"Measured front trim" in pdf
    stops, piles, waste = cut_piles(pdf, 210, 297)
    assert stops == expected and list(piles)[0] == first_pile
    assert waste[-1][3] - waste[-1][1] == 8

    assert main(["press-sheet", str(source), "--out", str(drums)]) == 0
    images = master_bitmaps(drums.read_bytes())
    assert len(images) == 4
    for i, pile in enumerate([b"A", b"B"]):
        left, top, right, bottom = piles[pile]
        if turn == "short":
            top, bottom = 297 - bottom, 297 - top
        elif turn == "long":
            left, right = 210 - right, 210 - left
        assert (right - left, bottom - top) == (150, 100)
        for placement, *_ in images[i::2]:
            w, h, x, y = [pt * 25.4 / 72 for pt in placement]
            assert (left, top, right, bottom) == pytest.approx(
                (x + shift, 297 - y - h + shift, x + w + shift, 297 - y + shift), abs=.001)
    assert source.read_bytes() == before


@needs_node
def test_cut_tickets_from_legacy_fronts_and_both_shop_handoffs(tmp_path):
    card = portrait_edition()
    first, second = tmp_path / "top.pull", tmp_path / "bottom.pull"
    first.write_text(json.dumps(card))
    second.write_text(json.dumps({**card, "title": "Second portrait"}))
    ticket = tmp_path / "cut.pdf"
    args = ["press-sheet", str(first), str(second), "--sheet", "letter", "--gutter", "6.5",
            "--margins", "12", "14", "8", "18", "--cut-ticket", "--back", "--out", str(ticket)]
    assert main(args) == 0
    stops, piles, waste = cut_piles(ticket.read_bytes(), 215.9, 279.4)
    assert stops == pytest.approx([180.95, 150, 244.95, 206.5, 100, 100])
    assert piles[b"B"] == pytest.approx((34.95, 34.45, 184.95, 134.45))
    assert waste[-1][3] - waste[-1][1] == pytest.approx(6.5)
    assert json.loads(first.read_text()) == card
    assert main(["press-sheet", "--cut-ticket", "--out", str(ticket)]) == 0
    original = ticket.read_bytes()
    for ext in ("pullrun", "pullpack"):
        handoff = ROOT / f"examples/oranges-and-leaves.{ext}"
        assert main(["press-sheet", str(handoff), "--cut-ticket", "--out", str(ticket)]) == 0
        assert ticket.read_bytes() == original


@needs_node
def test_invalid_cut_layout_or_measured_trim_preserves_the_previous_ticket(tmp_path, capsys):
    source = ROOT / "examples/trim-stack.pullsheet"
    saved = tmp_path / "stack.pullsheet"
    saved.write_bytes(source.read_bytes())
    out = tmp_path / "cuts.pdf"
    out.write_bytes(b"previous cut ticket")
    for flags in [
        ["--cut-ticket", "--gutter", "60"], ["--cut-ticket", "--front-trim", "nan", "49"],
        ["--cut-ticket", "--front-trim", "35", "95"], ["--front-trim", "35", "49.5"],
        ["--cut-ticket", "--back", "--front-trim", "-1", "40"],
    ]:
        assert main(["press-sheet", str(saved), *flags, "--out", str(out)]) == 2
        assert capsys.readouterr().err and out.read_bytes() == b"previous cut ticket"
    assert main(["press-sheet", str(saved), "--cut-ticket", "--out", str(saved)]) == 2
    assert saved.read_bytes() == source.read_bytes()
