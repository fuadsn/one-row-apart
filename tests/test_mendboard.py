"""Open Mendboard by name and verify the packaged board is complete."""

import shutil
import subprocess
import webbrowser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname

import pytest

from one_row_apart.cli import main


class LocalAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.names = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and "src" in attrs:
            self.names.append(attrs["src"])
        elif tag == "link" and attrs.get("rel") == "stylesheet":
            self.names.append(attrs["href"])


def test_default_and_mend_launch_the_offline_floor_board(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)

    for args in ([], ["--no-browser"], ["mend"], ["mend", "--no-browser"]):
        assert main(args) == 0
        assert capsys.readouterr().out == f"Mendboard · Repair café floor board\nFloor board  {opened[0]}\n"

    assert opened == [opened[0], opened[0]]
    url = urlparse(opened[0])
    assert url.scheme == "file"
    page = Path(url2pathname(url.path))
    html = page.read_text(encoding="utf-8")
    assert "<h1>Mendboard</h1>" in html
    assert "Check in an item" in html
    assets = LocalAssets()
    assets.feed(html)
    assert assets.names == ["board.css", "clinic.js", "slip.js", "board.js"]
    assert all((page.parent / name).is_file() for name in assets.names)
    assert not list(tmp_path.iterdir())


@pytest.fixture
def node():
    exe = shutil.which("node")
    if not exe:
        pytest.skip("Node.js 18+ runs the Mendboard engine tests")
    return exe


def test_repair_cafe_flow_and_saved_handoff(node):
    subprocess.run([node, str(Path(__file__).with_name("mendboard.test.js"))], check=True, timeout=30)
