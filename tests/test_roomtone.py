"""Exercise the shipped radio entrance and read actual masters in an independent WAV decoder."""

import shutil
import struct
import subprocess
import wave
import webbrowser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname

import pytest

from one_row_apart.cli import main


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script":
            self.paths.append(attrs["src"])
        if tag == "link" and attrs.get("rel") == "stylesheet":
            self.paths.append(attrs["href"])


def test_default_opens_complete_editor_from_disk_outside_checkout(monkeypatch, tmp_path, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)
    assert main([]) == 0
    url, = opened
    assert "Roomtone" in capsys.readouterr().out
    parts = urlparse(url)
    assert parts.scheme == "file"
    page = Path(url2pathname(parts.path))
    html = page.read_text(encoding="utf-8")
    assert "<h1>Roomtone</h1>" in html
    assets = Assets()
    assets.feed(html)
    assert {"audio.js", "editor.js", "project.js", "roomtone.css"} <= set(assets.paths)
    for path in assets.paths:
        assert page.with_name(path).is_file()
    for args in (["--no-browser"], ["radio", "--no-browser"]):
        assert main(args) == 0
        assert "Radio editor  " + url in capsys.readouterr().out
    assert opened == [url]
    assert list(tmp_path.iterdir()) == []


@pytest.fixture
def node():
    executable = shutil.which("node")
    if not executable:
        pytest.skip("Node.js 18+ runs the audio engine tests")
    return executable


def test_audio_engine(node):
    suite = Path(__file__).with_name("roomtone.test.js")
    subprocess.run([node, str(suite)], check=True, timeout=30)


def write_tape(path, rate, channels, frames):
    with wave.open(str(path), "wb") as tape:
        tape.setparams((channels, 2, rate, 0, "NONE", "not compressed"))
        tape.writeframes(frames)


def test_two_recorders_to_pcm_master_and_handoff_without_original_files(node, tmp_path):
    assets = Path(__file__).resolve().parents[1] / "src/one_row_apart/roomtone_assets"
    first, second = tmp_path / "field desk", tmp_path / "presenter"
    first.mkdir()
    second.mkdir()
    write_tape(first / "voice.wav", 24000, 2,
               struct.pack("<hh", 1000, 3000) * 12000 + struct.pack("<hh", 3000, 5000) * 12000)
    write_tape(first / "bell.wav", 48000, 1, struct.pack("<h", -1000) * 24000)
    write_tape(first / "wind.wav", 48000, 1, struct.pack("<4h", 100, -100, 300, -300))
    setup = """
        const fs = require("node:fs");
        const audio = require(process.argv[1] + "/audio.js");
        const editor = require(process.argv[1] + "/project.js");
    """
    assemble = """
        const sources = ["voice", "bell", "wind"].map(name => ({
            name, pcm: audio.readWave(fs.readFileSync(name + ".wav")),
        }));
        const piece = editor.revise(editor.empty("Ferry dispatch"), {
            sources, cuts: [{source: 1, start: 6000, end: 18000}, {source: 0, start: 12000, end: 36000}],
            fadeMs: 100, bed: 2, bedLevel: 50,
        });
        fs.writeFileSync("dispatch.wav", audio.wave(editor.mix(piece)));
        fs.writeFileSync("dispatch.roomtone", editor.pack(piece));
    """
    subprocess.run([node, "-e", setup + assemble, str(assets)], cwd=first, check=True, timeout=15)
    with wave.open(str(first / "dispatch.wav"), "rb") as master:
        assert (master.getframerate(), master.getnchannels(), master.getsampwidth()) == (48000, 1, 2)
        assert master.getnframes() == 31200
        samples = struct.unpack("<31200h", master.readframes(31200))
        assert samples[:4] == (-950, -1050, -850, -1150)
        assert samples[7200] == -950      # First sample of the crossfade.
        assert samples[11999] == 1850     # Last sample of the crossfade.
        assert samples[19200] == 4050     # The stereo voice changes level.
        assert samples[-1] == 3850

    shutil.copy(first / "dispatch.roomtone", second)
    reopen = """
        const piece = editor.unpack(fs.readFileSync("dispatch.roomtone"));
        fs.writeFileSync("reopened.wav", audio.wave(editor.mix(piece)));
        const recut = editor.revise(piece, {cuts: [...piece.cuts].reverse()});
        fs.writeFileSync("voice-first.wav", audio.wave(editor.mix(recut)));
    """
    subprocess.run([node, "-e", setup + reopen, str(assets)], cwd=second, check=True, timeout=15)
    assert (second / "reopened.wav").read_bytes() == (first / "dispatch.wav").read_bytes()
    with wave.open(str(second / "voice-first.wav"), "rb") as recut:
        assert recut.getnframes() == 31200
        assert struct.unpack("<h", recut.readframes(1)) == (2050,)
