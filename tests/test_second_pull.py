"""Reprint an edition and read its marks and physical registration in other tools."""

import base64
import json
import re
import shutil
import subprocess
import webbrowser
import zlib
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


def portrait_edition():
    """A second shop's independent file. Each quadrant needs a different set of inks."""
    width, height = 400, 600
    paper, red, blue, both = (bytes((*c, 255)) for c in [(255,255,255), (255,0,0), (0,0,255), (0,0,0)])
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
