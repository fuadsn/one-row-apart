"""Launch the packaged booth and verify the caller's take in a second subtitle reader."""
import json
import re
import shutil
import subprocess
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import url2pathname

import pytest

from one_row_apart.cli import main


ROOT = Path(__file__).resolve().parents[1]


def test_cueglass_owns_the_default_and_named_entrance(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)
    for args, launches in [(["--no-browser"], 0), ([], 1), (["booth"], 2), (["booth", "--no-browser"], 2)]:
        assert main(args) == 0
        banner, location = capsys.readouterr().out.splitlines()
        assert banner == "Cueglass · Live surtitle booth"
        url = location.removeprefix("Operator booth  ")
        assert urlsplit(url).scheme == "file"
        assert opened == [url] * launches
    page = Path(url2pathname(urlsplit(url).path))
    html = page.read_text(encoding="utf-8")
    assert "<h1>Cueglass</h1>" in html
    files = re.findall(r'(?:src|href)="([^"]+)"', html)
    assert files == ["booth.css", "script.js", "performance.js", "audience.js", "booth.js"]
    assert all(page.with_name(name).is_file() for name in files)
    assert not list(tmp_path.iterdir())
    with pytest.raises(SystemExit) as help_exit:
        main(["--help"])
    assert help_exit.value.code == 0
    help_text = capsys.readouterr().out
    assert "Cueglass is a live surtitle booth" in help_text
    assert "blink   Third Plate" in help_text


def test_script_and_calling_engine():
    node = shutil.which("node")
    if not node:
        pytest.skip("Node.js 18+ runs the caption booth engine tests")
    subprocess.run([node, Path(__file__).with_name("cueglass.test.js")], check=True, timeout=20)


def test_media_reader_preserves_the_blackout_in_the_sample_take():
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        pytest.skip("FFprobe independently reads the distributed subtitle track")
    data = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "packet=pts_time,duration_time", "-of", "json",
         str(ROOT / "examples/parcel-room-rehearsal.vtt")],
        check=True, capture_output=True, timeout=10,
    )
    packets = json.loads(data.stdout)["packets"]
    times = [(float(p["pts_time"]), float(p["duration_time"])) for p in packets]
    assert times == [(1.25, 2.75), (4.0, 2.5), (8.25, .75), (9.0, 1.5), (10.5, 1.5)]
