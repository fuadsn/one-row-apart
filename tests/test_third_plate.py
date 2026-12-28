"""Open the observing table and measure an independently encoded telescope triplet."""
import json
import re
import shutil
import struct
import subprocess
import webbrowser
from pathlib import Path
from urllib.parse import unquote, urlsplit

import pytest

from one_row_apart.cli import main


ASSETS = Path(__file__).resolve().parents[1] / "src/one_row_apart/third_plate_assets"
NODE = shutil.which("node")
requires_node = pytest.mark.skipif(not NODE, reason="Node.js 18+ runs the observing instrument")


def test_default_and_blink_open_from_outside_the_checkout(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)
    for args, openings in [(["--no-browser"], 0), ([], 1), (["blink"], 2), (["blink", "--no-browser"], 2)]:
        assert main(args) == 0
        banner, location = capsys.readouterr().out.splitlines()
        assert banner == "Third Plate · Blink comparator"
        url = location.removeprefix("Observing table  ")
        assert urlsplit(url).scheme == "file"
        assert opened == [url] * openings
    page = Path(unquote(urlsplit(url).path))
    html = page.read_text()
    assert "<h1>Third Plate</h1>" in html
    resources = re.findall(r'(?:src|href)="([^"]+)"', html)
    assert {"fits.js", "observe.js", "eyepiece.js", "table.js"} <= set(resources)
    for ref in resources:
        assert page.with_name(ref).stat().st_size > 0
    assert not list(tmp_path.iterdir())
    with pytest.raises(SystemExit) as help_exit:
        main(["--help"])
    assert help_exit.value.code == 0
    assert "Third Plate is a blink comparator" in capsys.readouterr().out


@requires_node
def test_observation_engine_and_fits_decoder():
    subprocess.run([NODE, Path(__file__).with_name("third_plate.test.js")], check=True, timeout=30)


@pytest.fixture
def exposures(tmp_path):
    """Signed 16-bit images with a two-block header and a UTC day boundary."""
    width, height = 96, 72
    times = ["2026-12-27T23:58:00", "2026-12-28T00:02:00", "2026-12-28T00:12:00"]
    guides = [(10, 10), (25, 55), (71, 9), (73, 57), (45, 40), (16, 31), (60, 48), (44, 9)]
    files = []
    for name, timestamp, (dx, dy), target in zip(
        ["late-name.fit", "first-name.fit", "middle-name.fit"], times,
        [(0, 0), (3, -2), (-4, 3)], [(27, 23), (31, 25), (42, 30)], strict=True
    ):
        cards = [
            ("SIMPLE", "T"), ("BITPIX", "16"), ("NAXIS", "2"), ("NAXIS1", str(width)),
            ("NAXIS2", str(height)), ("DATE-OBS", f"'{timestamp}'"), ("OBJECT", "'Club / West'"),
            ("BZERO", "32768"), ("BSCALE", "2"), ("BLANK", "-32768"),
        ]
        header = "".join(f"{key:<8}= {value}".ljust(80) for key, value in cards)
        header += "COMMENT additional observing notes".ljust(80) * 28 + "END".ljust(80)
        pixels = [-10000] * (width * height)
        for n, (cx, cy) in enumerate(guides + [target], start=1):
            for j in range(-1, 2):
                for i in range(-1, 2):
                    weight = (2 - abs(i)) * (2 - abs(j))
                    pixels[(cy + dy + j - 1) * width + cx + dx + i - 1] += (40 + n) * weight
        pixels[0] = -32768
        data = struct.pack(f">{len(pixels)}h", *pixels)
        path = tmp_path / name
        path.write_bytes(header.ljust(5760).encode("ascii") + data + bytes(-len(data) % 2880))
        files.append(path)
    return files


@requires_node
def test_real_fits_bytes_sort_by_date_and_predict_over_midnight(exposures):
    script = """
const fs = require('node:fs');
const {read} = require('./fits.js');
const {Observation} = require('./observe.js');
const frames = process.argv.slice(1).map(p => read(fs.readFileSync(p), p));
const run = new Observation(frames);
run.mark(0, {x: 28, y: 23});
run.mark(1, {x: 31, y: 24});
const result = run.reveal();
console.log(JSON.stringify({times: run.frames.map(f => f.time), result, drift: run.views[1].drift,
  sky: run.views[0].data.sky, blank: Number.isNaN(frames[0].pixels[0])}));
"""
    output = subprocess.run([NODE, "-e", script, *reversed(exposures)], cwd=ASSETS,
                            check=True, text=True, capture_output=True, timeout=30)
    data = json.loads(output.stdout)
    a, b, c = data["times"]
    assert ((b - a) / 60000, (c - a) / 60000) == (4, 14)
    assert data["sky"] == 12768 and data["blank"]
    assert data["drift"] == pytest.approx({"x": 3, "y": -2, "count": 8, "rms": 0})
    result = data["result"]
    assert result["status"] == "recovered"
    assert result["predicted"] == pytest.approx({"x": 41, "y": 30, "vx": 1, "vy": 0.5})
    assert result["observed"] == pytest.approx({"x": 42, "y": 30})
    assert result["error"] == pytest.approx(1)


def test_browser_blinks_opens_c_and_preserves_the_observation_on_bad_import(exposures, capsys):
    pw = pytest.importorskip("playwright.sync_api", reason="the browser-test extra operates the eyepiece")
    assert main(["--no-browser"]) == 0
    url = capsys.readouterr().out.splitlines()[1].split("  ", 1)[1]
    with pw.sync_playwright() as driver:
        executable = shutil.which("chromium") or shutil.which("google-chrome")
        with driver.chromium.launch(executable_path=executable) as browser:
            page = browser.new_page(offline=True, viewport={"width": 390, "height": 844})
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(url)
            expect = pw.expect
            expect(page.locator("#plate-c")).to_be_disabled()
            before = page.locator("#sky").evaluate("c => c.toDataURL()")
            page.locator("#blink").click()
            expect(page.locator("#view-name")).to_have_text("Plate B")
            page.locator("#blink").click()
            page.locator("#pair").click()
            assert page.locator("#sky").evaluate("c => c.toDataURL()") != before
            expect(page.locator("#view-time")).to_contain_text("Amber A")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            # Locate the two coloured lights in the displayed pixels and tap them.
            sky = page.locator("#sky")
            for direction in [1, -1]:
                position = sky.evaluate("""(c, sign) => {
                  const {data} = c.getContext('2d').getImageData(0, 0, c.width, c.height);
                  let best = -1, peak = 0;
                  for (let i = 0; i < data.length; i += 4) {
                    const colour = sign * (data[i] - data[i + 2]);
                    if (colour > peak) { peak = colour; best = i / 4; }
                  }
                  const r = c.getBoundingClientRect();
                  return {x: (best % c.width + 0.5) * r.width / c.width,
                          y: (Math.floor(best / c.width) + 0.5) * r.height / c.height};
                }""", direction)
                sky.click(position=position)
            expect(page.locator("#plate-c")).to_be_disabled()
            page.locator("#reveal").click()
            expect(page.locator("#finding")).to_contain_text("0.71 px")
            page.locator("#files").set_input_files(list(reversed(exposures)))
            expect(page.locator("#title")).to_have_text("Club / West")
            expect(page.locator("#time-c")).to_have_text("+14 min")
            page.locator("#coordinates summary").click()
            for plate, point in [("A", (27, 23)), ("B", (31, 25))]:
                expect(page.locator("#mark-button")).to_have_text("Mark " + plate)
                page.locator("#x").fill(str(point[0]))
                page.locator("#y").fill(str(point[1]))
                page.locator("#mark-button").click()
            expect(page.locator("#plate-c")).to_be_disabled()
            expect(page.locator("#prediction")).to_have_text("41.0, 30.0")
            page.locator("#reveal").click()
            expect(page.locator("#verdict")).to_have_text("Light recovered on C")
            expect(page.locator("#finding")).to_contain_text("1.00 px")
            expect(page.locator("#plate-c")).to_be_enabled()
            page.locator("#files").set_input_files([
                {"name": f"same-time-{i}.fit", "mimeType": "application/fits", "buffer": exposures[0].read_bytes()}
                for i in range(3)
            ])
            expect(page.locator("#import-note")).to_contain_text("distinct observation times")
            expect(page.locator("#finding")).to_contain_text("1.00 px")
            page.locator("#reset").click()
            expect(page.locator("#mark-a")).to_have_text("—")
            expect(page.locator("#plate-c")).to_be_disabled()
            page.locator("#pass").click()
            expect(page.locator("#verdict")).to_have_text("No candidate recorded")
            assert not errors
