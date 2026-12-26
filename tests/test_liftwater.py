"""Exercise the exhibit through the public launcher and its offline simulation."""
import shutil
import subprocess
import webbrowser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname

import pytest

from one_row_apart.cli import main


class ExhibitFiles(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script":
            self.files.append(attrs["src"])
        if tag == "link" and attrs.get("rel") == "stylesheet":
            self.files.append(attrs["href"])


def test_default_launch_and_named_canal_reach_the_complete_exhibit(tmp_path, capsys, monkeypatch):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)
    for args in ([], ["--no-browser"], ["canal"], ["canal", "--no-browser"]):
        assert main(args) == 0
        assert capsys.readouterr().out.splitlines() == [
            "Liftwater · Working canal model", f"Canal exhibit  {opened[0]}"
        ]
    assert opened == [opened[0]] * 2
    url = urlparse(opened[0])
    assert url.scheme == "file"
    page = Path(url2pathname(url.path))
    html = page.read_text(encoding="utf-8")
    assert "<h1>Liftwater</h1>" in html
    doc = ExhibitFiles()
    doc.feed(html)
    assert doc.files == ["exhibit.css", "canal.js", "crossings.js", "section.js", "exhibit.js"]
    for name in doc.files:
        assert page.with_name(name).stat().st_size > 0
    assert list(tmp_path.iterdir()) == []


def test_water_model_and_recorded_experiments():
    node = shutil.which("node")
    if not node:
        pytest.skip("Node.js 18+ runs the offline model")
    subprocess.run([node, str(Path(__file__).with_name("liftwater.test.js"))],
                   check=True, timeout=20)
