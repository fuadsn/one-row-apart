"""Exercise both launchers and take the actual screening file to a second cutting table."""

import json
import shutil
import struct
import subprocess
import webbrowser
import zlib
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname

import pytest

from one_row_apart.cli import main

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src" / "one_row_apart" / "stillturn_assets"


class LocalAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.names = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script":
            self.names.append(attrs["src"])
        elif tag == "link" and attrs.get("rel") == "stylesheet":
            self.names.append(attrs["href"])


def test_default_named_and_headless_launchers_locate_the_complete_desk(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)
    for args in ([], ["animate"], ["--no-browser"], ["animate", "--no-browser"]):
        assert main(args) == 0
        assert capsys.readouterr().out == f"Stillturn · Tabletop stop motion\nCamera desk  {opened[0]}\n"
    assert opened == [opened[0], opened[0]]
    url = urlparse(opened[0])
    assert url.scheme == "file"
    page = Path(url2pathname(url.path))
    html = page.read_text(encoding="utf-8")
    assert "<h1>Stillturn</h1>" in html
    assets = LocalAssets()
    assets.feed(html)
    assert {"reel.js", "apng.js", "starter.js", "desk.js", "desk.css"} == set(assets.names)
    assert all((page.parent / name).is_file() for name in assets.names)
    assert not list(tmp_path.iterdir())


@pytest.fixture
def node():
    executable = shutil.which("node")
    if not executable:
        pytest.skip("Node.js 18+ runs the film engine")
    return executable


def test_exposure_editing_image_fitting_and_lossless_codec(node):
    subprocess.run([node, str(Path(__file__).with_name("stillturn.test.js"))], check=True, timeout=30)


def read_animation(path):
    """Inspect animation controls and independently inflate the actual PNG pixel streams."""
    data = path.read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    offset = 8
    sequence = 0
    frames = []
    holds = []
    while offset < len(data):
        size, tag = struct.unpack_from(">I4s", data, offset)
        start = offset + 8
        body = data[start:start + size]
        assert zlib.crc32(tag + body) == struct.unpack_from(">I", data, start + size)[0]
        offset = start + size + 4
        if tag == b"IHDR":
            assert struct.unpack(">IIBBBBB", body) == (480, 320, 8, 6, 0, 0, 0)
        elif tag == b"iTXt":
            prefix = b"Stillturn\0\0\0\0\0"
            assert body.startswith(prefix)
            title = json.loads(body[len(prefix):])["title"]
        elif tag == b"acTL":
            frame_count, loops = struct.unpack(">II", body)
            assert loops == 0
        elif tag == b"fcTL":
            seq, w, h, x, y, ticks, rate, dispose, blend = struct.unpack(">IIIIIHHBB", body)
            assert (seq, w, h, x, y, dispose, blend) == (sequence, 480, 320, 0, 0, 0, 0)
            sequence += 1
            holds.append((ticks, rate))
        elif tag in (b"IDAT", b"fdAT"):
            if tag == b"fdAT":
                assert int.from_bytes(body[:4], "big") == sequence
                sequence += 1
                body = body[4:]
            else:
                assert not frames
            rows = zlib.decompress(body)
            assert len(rows) == 320 * (480 * 4 + 1)
            assert rows[::480 * 4 + 1] == bytes([1]) * 320
            frames.append(rows)
        elif tag == b"IEND":
            assert size == 0 and offset == len(data)
            break
    assert tag == b"IEND" and len(holds) == len(frames) == frame_count
    return title, holds, frames


def pixel(rows, x, y):
    # Reverse PNG's horizontal Sub filter at this pixel in each channel.
    start = y * (480 * 4 + 1) + 1
    return tuple(sum(rows[start + c:start + x * 4 + c + 1:4]) % 256 for c in range(4))


def test_readme_film_screens_all_eight_distinct_poses_at_the_advertised_times():
    title, holds, poses = read_animation(ROOT / "docs/air-mail.png")
    assert title == "Air Mail" and holds == [(2, 8)] + [(1, 8)] * 6 + [(4, 8)]
    assert len(set(poses)) == 8
    assert all(pixel(pose, 10, 10) == (176, 208, 206, 255) for pose in poses)
    assert pixel(poses[0], 85, 104) == (255, 240, 212, 255)
    assert pixel(poses[-1], 85, 104) == (176, 208, 206, 255)


def test_screening_copy_alone_goes_to_another_animator_for_a_new_cut(node, tmp_path):
    shoot, cut = tmp_path / "shoot", tmp_path / "cut"
    shoot.mkdir()
    cut.mkdir()
    setup = """
        const fs = require("node:fs");
        const R = require(process.argv[1] + "/reel.js");
        const png = require(process.argv[1] + "/apng.js");
    """
    first = """
        const starter = require(process.argv[1] + "/starter.js").film();
        const held = R.expose(starter, 7, 8);
        fs.writeFileSync("landing.png", await png.encode(held));
    """
    second = """
        const film = await png.decode(fs.readFileSync("landing.png"));
        const cut = R.move(film, 7, 0);
        const retitled = {...cut, title: "Le retour · 飛行", fps: 12};
        fs.writeFileSync("return.png", await png.encode(retitled));
    """

    def run(script, cwd):
        command = setup + "(async () => {" + script + "})().catch(e => {console.error(e); process.exitCode = 1;});"
        subprocess.run([node, "-e", command, str(ASSETS)], cwd=cwd, check=True, timeout=20)

    run(first, shoot)
    shutil.copyfile(shoot / "landing.png", cut / "landing.png")
    run(second, cut)
    _, _, original = read_animation(ROOT / "docs/air-mail.png")
    title, holds, held = read_animation(shoot / "landing.png")
    assert title == "Air Mail" and holds == [(2, 8)] + [(1, 8)] * 6 + [(8, 8)]
    assert held == original
    title, new_holds, recut = read_animation(cut / "return.png")
    assert title == "Le retour · 飛行" and new_holds == [(8, 12), (2, 12)] + [(1, 12)] * 6
    assert recut == [original[-1], *original[:-1]]
