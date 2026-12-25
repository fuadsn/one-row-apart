"""Run the writer's engine and read the imposed paper independently of the app."""
import json
import re
import shutil
import subprocess
import webbrowser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname
from xml.etree import ElementTree

import pytest

from one_row_apart.cli import main

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src/one_row_apart/pennyfold_assets"
SVG = "{http://www.w3.org/2000/svg}"


class Dependencies(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" or (tag == "link" and attrs.get("rel") == "stylesheet"):
            self.files.append(attrs.get("src") or attrs["href"])


def test_default_and_named_press_open_from_an_empty_directory(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)
    for args in ([], ["--no-browser"], ["fold"], ["fold", "--no-browser"]):
        assert main(args) == 0
        assert capsys.readouterr().out == f"Pennyfold · Pocket gamebook press\nPocket book  {opened[0]}\n"
    assert opened == [opened[0], opened[0]]
    url = urlparse(opened[0])
    assert url.scheme == "file"
    path = Path(url2pathname(url.path))
    html = path.read_text(encoding="utf-8")
    assert "<h1>Pennyfold</h1>" in html
    deps = Dependencies()
    deps.feed(html)
    assert set(deps.files) == {"bindery.css", "book.js", "night-post.js", "press.js", "bindery.js"}
    assert all(path.with_name(f).is_file() for f in deps.files)
    assert list(tmp_path.iterdir()) == []


@pytest.fixture
def node():
    executable = shutil.which("node")
    if not executable:
        pytest.skip("Node.js 18+ exercises the book and press")
    return executable


def test_rules_draft_validation_and_proof(node):
    subprocess.run([node, str(Path(__file__).with_name("pennyfold.test.js"))],
                   check=True, timeout=15)


def run_press(node, directory, code, *args):
    setup = """
        const fs = require("node:fs");
        const B = require(process.argv[1] + "/book.js");
        const P = require(process.argv[1] + "/press.js");
        const nightPost = require(process.argv[1] + "/night-post.js");
    """
    return subprocess.run([node, "-e", setup + code, str(ASSETS), *args], cwd=directory,
                          check=True, text=True, capture_output=True, timeout=15).stdout


def test_a_writer_hands_a_revised_draft_to_an_independent_print_table(node, tmp_path):
    writer, printer = tmp_path / "writer", tmp_path / "printer"
    writer.mkdir()
    printer.mkdir()
    run_press(node, writer, """
        const story = nightPost();
        story.title = "Le courrier & la lune";
        story.pages[1].choices[1].label = "Follow the moon";
        story.pages[5].title = "An early reply";
        story.pages[5].body = "A note says <come in>.";
        fs.writeFileSync("moon.pennyfold.json", JSON.stringify(story));
    """)
    shutil.copyfile(writer / "moon.pennyfold.json", printer / "received.json")
    stdout = run_press(node, printer, """
        const story = B.open(fs.readFileSync("received.json", "utf8"));
        const sheet = P.impose(story, "letter");
        console.log(JSON.stringify([B.review(story), sheet.overflow]));
        fs.writeFileSync("edition.html", sheet.html);
    """)
    assert json.loads(stdout) == [{"positions": 8, "endings": [6, 7, 8], "issues": []}, []]
    printed = (printer / "edition.html").read_text(encoding="utf-8")
    deps = Dependencies()
    deps.feed(printed)
    assert deps.files == []
    assert "@page { size: 279.4mm 215.9mm; margin: 0; }" in printed
    sheet = ElementTree.fromstring(printed[printed.index("<svg"):printed.index("</svg>") + 6])
    assert (sheet.get("width"), sheet.get("height")) == ("279.4mm", "215.9mm")
    leaves = {int(leaf.get("data-page")): leaf for leaf in sheet.findall(".//" + SVG + "g[@data-page]")}
    assert list(leaves) == [5, 4, 3, 2, 6, 7, 8, 1]
    # Each transformed rectangle must land in its physical slot, including the overturned top row.
    w, h = 279.4 / 4, 215.9 / 2
    for index, leaf in enumerate(leaves.values()):
        transform = leaf.get("transform")
        x, y = map(float, re.search(r"translate\(([\d.]+) ([\d.]+)\)", transform).groups())
        assert y == pytest.approx(h)
        inverted = index < 4
        assert ("rotate(180)" in transform) is inverted
        assert x == pytest.approx(((index % 4) + int(inverted)) * w)
    slit = sheet.find(SVG + "path[@id='cut']").get("d")
    x, y, length = map(float, re.fullmatch(r"M([\d.]+) ([\d.]+)h([\d.]+)", slit).groups())
    assert (x, y, length) == pytest.approx((w, h, w * 2))

    def text_lines(number):
        return [item.text for item in leaves[number].iter(SVG + "text")]

    # This reader has just the visible ink. Follow destinations and apply conditions from the sheet.
    assert "Set a coin heads up. Start on page 2." in " ".join(text_lines(1))
    assert "Le courrier & la lune" in " ".join(text_lines(1))
    at, side = 2, "heads"
    for label in ("Ride the last tram", "Pay the fare", "Follow the moon"):
        lines = text_lines(at)
        index, = [i for i, line in enumerate(lines) if line.startswith(label + " → p. ")]
        at = int(lines[index].split(" → p. ")[1])
        rule = lines[index + 1] if index + 1 < len(lines) else ""
        if "only" in rule:
            assert side + " only" in rule
        if "turn coin over" in rule:
            side = "tails" if side == "heads" else "heads"
    assert (at, side) == (7, "tails")
    assert text_lines(at) == ["PAGE 7", "An early reply", "A note says <come in>.", "THE END"]


def test_sample_pdf_is_one_landscape_a4_sheet_with_the_playable_routes():
    pdfinfo, extract = shutil.which("pdfinfo"), shutil.which("pdftotext")
    if not pdfinfo or not extract:
        pytest.skip("Poppler reads the published sample")
    pdf = ROOT / "docs/the-night-post.pdf"
    metadata = subprocess.check_output([pdfinfo, str(pdf)], text=True)
    assert re.search(r"^Pages:\s+1$", metadata, re.MULTILINE)
    assert re.search(r"^Page size:\s+841\.\d+ x 595\.\d+ pts \(A4\)", metadata, re.MULTILINE)
    words = subprocess.check_output([extract, "-layout", str(pdf), "-"], text=True)
    for line in ("Pay the fare → p. 3", "Open the roof hatch → p. 7", "turn coin over",
                 "tails only", "heads only", "The roof garden", "CUT THIS SOLID LINE"):
        assert line in words
