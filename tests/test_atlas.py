"""Exercise the installed entrances and measure the ink paths in a class's kit."""
import json
import re
import shutil
import subprocess
import webbrowser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

import pytest

from one_row_apart.cli import main

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "examples/kestrel-saddle.csv"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(not NODE, reason="Node.js 18+ runs the headless pattern maker")


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "link" and attrs.get("rel") == "stylesheet":
            self.paths.append(attrs["href"])
        if tag == "script":
            self.paths.append(attrs["src"])


def test_default_and_atlas_launch_a_complete_offline_workshop(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    launched = []
    monkeypatch.setattr(webbrowser, "open", launched.append)
    for args in ([], ["--no-browser"], ["atlas"], ["atlas", "--no-browser"]):
        assert main(args) == 0
        assert capsys.readouterr().out.splitlines() == [
            "Slot Atlas · Cardboard terrain workshop", f"Terrain workshop  {launched[0]}"
        ]
    assert launched == [launched[0], launched[0]]
    url = urlsplit(launched[0])
    assert url.scheme == "file"
    path = Path(unquote(url.path))
    source = path.read_text(encoding="utf-8")
    assert "<h1>Slot Atlas</h1>" in source
    refs = Assets()
    refs.feed(source)
    assert refs.paths == ["workshop.css", "terrain.js", "relief.js", "patterns.js", "workshop.js"]
    for ref in refs.paths:
        assert path.with_name(ref).stat().st_size > 0
    assert list(tmp_path.iterdir()) == []


@needs_node
def test_terrain_geometry_and_pattern_layout():
    subprocess.run([NODE, str(Path(__file__).with_name("atlas.test.js"))], check=True, timeout=20)


def cut_outlines(data):
    """Read the closed stroked outlines from the PDF in print order, in mm above the table."""
    pdf = data.decode("ascii")
    xref = int(re.search(r"startxref\n(\d+)", pdf)[1])
    assert pdf[xref:].startswith("xref\n")
    for index, offset in enumerate(re.findall(r"^(\d{10}) 00000 n ", pdf[xref:], flags=re.M), 1):
        assert pdf[int(offset):].startswith(f"{index} 0 obj\n")
    streams = re.findall(r"<< /Length (\d+) >>\nstream\n(.*?)endstream", pdf, flags=re.S)
    assert all(len(stream) == int(size) for size, stream in streams)
    outlines = {}
    for _, stream in streams[1:]:
        ids = re.findall(r"/F2 12 Tf [\d. ]+ Td \(([RC]\d+)\)", stream)
        shapes = re.findall(r"([\d.]+) ([\d.]+) m\n((?:[\d.]+ [\d.]+ l\n)+)h S", stream)
        for label, (start_x, start_y, edges) in zip(ids, shapes, strict=True):
            points = [(float(start_x), float(start_y))]
            points.extend((float(x), float(y)) for x, y in re.findall(r"([\d.]+) ([\d.]+) l", edges))
            left, base = min(x for x, _ in points), min(y for _, y in points)
            assert label not in outlines
            outlines[label] = [(round((x - left) * 25.4 / 72, 3), round((y - base) * 25.4 / 72, 3))
                               for x, y in points]
    return outlines


def card_at(piece, distance):
    """Intersect a vertical line with the printed polygon, independently of the model engine."""
    edge_heights = []
    for (x1, z1), (x2, z2) in zip(piece, piece[1:] + piece[:1]):
        if min(x1, x2) <= distance < max(x1, x2):
            edge_heights.append(z1 + (z2 - z1) * (distance - x1) / (x2 - x1))
    return sorted(edge_heights)


@needs_node
def test_published_kit_rebuilds_from_csv_and_all_35_printed_joints_fit(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    out = tmp_path / "class kit.pdf"
    assert main(["cut", str(EXAMPLE), "--out", str(out)]) == 0
    data = out.read_bytes()
    assert data == (ROOT / "docs/kestrel-saddle.pdf").read_bytes()
    assert data.count(b"/Type /Page ") == 6
    assert data.count(b"/MediaBox [0 0 841.89 595.276]") == 6
    assert b"(Fit pair)" in data
    pieces = cut_outlines(data)
    heights = [list(map(int, row.split(","))) for row in EXAMPLE.read_text().splitlines()]
    assert len(pieces) == 12
    for r, row in enumerate(heights):
        for c, elevation in enumerate(row):
            crest = 12 + 48 * (elevation - 100) / 400
            piece_r, piece_c = pieces[f"R{r + 1}"], pieces[f"C{c + 1}"]
            assert max(x for x, _ in piece_r) == pytest.approx(168, abs=.002)
            assert max(x for x, _ in piece_c) == pytest.approx(120, abs=.002)
            x, y = (c + .5) * 24, (r + .5) * 24
            for delta in [-.98, 0, .98]:
                assert card_at(piece_r, x + delta) == pytest.approx([0, crest / 2], abs=.002)
                assert card_at(piece_c, y + delta)[0] == pytest.approx(crest / 2, abs=.002)
            assert card_at(piece_c, y)[1] == pytest.approx(crest, abs=.002)
            for delta in [-1.02, 1.02]:
                assert card_at(piece_r, x + delta)[1] > crest / 2
                assert card_at(piece_c, y + delta)[0] == 0


@needs_node
def test_received_design_and_stock_override_reach_the_letter_cut_paths(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    heights = [[int(x) for x in line.split(",")] for line in EXAMPLE.read_text().splitlines()]
    heights[2][3] = 400
    Path("received.json").write_text(json.dumps({
        "format": "slot-atlas", "version": 1, "name": "Saddle study", "heights": heights,
        "pitch": 24, "stock": 2, "relief": 48, "paper": "letter",
    }))
    assert main(["cut", "received.json", "--stock", "3"]) == 0
    data = Path("received.pdf").read_bytes()
    assert b"/MediaBox [0 0 792 612]" in data
    pieces = cut_outlines(data)
    assert card_at(pieces["R3"], 84) == pytest.approx([0, 24], abs=.002)
    assert card_at(pieces["C4"], 60) == pytest.approx([24, 48], abs=.002)
    assert card_at(pieces["R3"], 85.49)[1] == pytest.approx(24, abs=.002)
    assert card_at(pieces["R3"], 85.51)[1] > 24
    assert card_at(pieces["C4"], 58.51)[0] == pytest.approx(24, abs=.002)
    assert card_at(pieces["C4"], 58.49)[0] == 0


@needs_node
def test_unsized_or_invalid_job_preserves_previous_edition_and_survey(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    out = Path("kit.pdf")
    out.write_bytes(b"Class copy")
    assert main(["cut", str(EXAMPLE), "--pitch", "36", "--paper", "letter", "--out", str(out)]) == 2
    assert "35.9 mm or less" in capsys.readouterr().err
    survey = Path("field.csv")
    survey.write_text("1,2,3\n4,,6\n7,8,9")
    assert main(["cut", str(survey), "--out", str(out)]) == 2
    assert "R2/C2" in capsys.readouterr().err
    assert out.read_bytes() == b"Class copy"
    assert main(["cut", str(survey), "--out", str(survey)]) == 2
    assert "different from the input" in capsys.readouterr().err
    assert survey.read_text() == "1,2,3\n4,,6\n7,8,9"


def test_missing_node_points_to_the_browser_workshop(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(shutil, "which", lambda _name: None)
    assert main(["cut", str(EXAMPLE), "--out", str(tmp_path / "kit.pdf")]) == 2
    assert "one-row-apart atlas" in capsys.readouterr().err
    assert list(tmp_path.iterdir()) == []
