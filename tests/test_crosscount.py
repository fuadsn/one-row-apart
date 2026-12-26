"""Launch the rehearsal floor and take a revised dance track to a second machine."""
import json
import shutil
import subprocess
import webbrowser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import url2pathname

import pytest

from one_row_apart.cli import main

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src/one_row_apart/crosscount_assets"


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.resources = []
        self.calls = []
        self.in_call = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and "src" in attrs:
            self.resources.append(attrs["src"])
        if tag == "link" and attrs.get("rel") == "stylesheet":
            self.resources.append(attrs["href"])
        if tag == "article":
            self.in_call = True
            self.calls.append([])

    def handle_endtag(self, tag):
        if tag == "article":
            self.in_call = False

    def handle_data(self, data):
        if self.in_call and data.strip():
            self.calls[-1].append(data.strip())


def test_default_and_block_launch_from_outside_the_checkout(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)
    for args in ([], ["--no-browser"], ["block"], ["block", "--no-browser"]):
        assert main(args) == 0
        assert capsys.readouterr().out.splitlines() == [
            "Crosscount · Dance rehearsal floor", f"Rehearsal floor  {opened[0]}"
        ]
    assert opened == [opened[0]] * 2
    url = urlsplit(opened[0])
    assert url.scheme == "file"
    page = Path(url2pathname(url.path))
    html = page.read_text(encoding="utf-8")
    assert "<h1>Crosscount</h1>" in html
    doc = Page()
    doc.feed(html)
    assert doc.resources == ["rehearsal.css", "score.js", "spacing.js", "calls.js", "floor.js", "rehearsal.js"]
    assert all(page.with_name(ref).stat().st_size > 0 for ref in doc.resources)
    assert list(tmp_path.iterdir()) == []


@pytest.fixture
def node():
    exe = shutil.which("node")
    if not exe:
        pytest.skip("Node.js 18+ runs the offline choreography engine")
    return exe


def test_floor_paths_passing_marks_and_personal_calls(node):
    subprocess.run([node, str(Path(__file__).with_name("crosscount.test.js"))], check=True, timeout=20)


def test_published_card_gives_the_dancer_four_walkable_calls_without_external_files():
    card = Page()
    card.feed((ROOT / "docs/side-door-nia.html").read_text(encoding="utf-8"))
    assert card.resources == []
    assert [(call[0], call[1], call[-2]) for call in card.calls] == [
        ("Count 0", "Places", "2 m from left · 2 m from front"),
        ("Count 4", "Passing mark", "5 m from left · 3.5 m from front"),
        ("Count 8", "Exchange", "8 m from left · 2 m from front"),
        ("Count 16", "Curtain line", "8 m from left · 3 m from front"),
    ]


def test_a_second_captain_can_teach_from_just_the_transferred_score(node, tmp_path):
    first = tmp_path / "hall"
    second = tmp_path / "stage"
    first.mkdir()
    second.mkdir()
    setup = """
        const fs = require("node:fs");
        const base = process.argv[1];
        const score = require(base + "/score.js");
        const {passes} = require(base + "/spacing.js");
        const {card} = require(base + "/calls.js");
    """
    subprocess.run([node, "-e", setup + """
        const draft = score.sideDoor();
        const [pass] = passes(draft);
        const formation = score.setFormation(draft, pass.count, "Pass behind Sol");
        const revised = score.place(formation, pass.count, pass.a, 5, 3.5);
        fs.writeFileSync("company.json", JSON.stringify(revised));
    """, str(ASSETS)], cwd=first, check=True, timeout=10)
    shutil.copyfile(first / "company.json", second / "received.json")
    result = subprocess.run([node, "-e", setup + """
        const piece = score.read(JSON.parse(fs.readFileSync("received.json", "utf8")));
        fs.writeFileSync("call-card.html", card(piece, piece.cast.indexOf("Nia")));
        console.log(JSON.stringify({passes: passes(piece), cast: piece.cast, end: piece.formations.at(-1).count}));
    """, str(ASSETS)], cwd=second, check=True, text=True, capture_output=True, timeout=10)
    assert json.loads(result.stdout) == {"passes": [], "cast": ["Nia", "Sol", "Kit", "Paz"], "end": 16}

    # Recover what a dancer receives from the portable HTML, independently of the score engine.
    doc = Page()
    doc.feed((second / "call-card.html").read_text(encoding="utf-8"))
    assert doc.resources == []
    assert [call[0] for call in doc.calls] == ["Count 0", "Count 4", "Count 8", "Count 16"]
    assert doc.calls[1] == [
        "Count 4", "Pass behind Sol", "Front tape · audience", "5 m from left · 3.5 m from front",
        "Over 4 counts, travel 3 m toward the right tape and 1.5 m toward the back tape.",
    ]
    assert doc.calls[-1][-2:] == ["8 m from left · 3 m from front", "Over 8 counts, travel 1 m toward the back tape."]
