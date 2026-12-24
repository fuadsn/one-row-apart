"""The default entrance and a two-weaver handoff from separate working directories."""

import json
import shutil
import subprocess
import webbrowser
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname

import pytest

from one_row_apart.cli import main


def test_default_and_weave_open_the_complete_local_workbench(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(webbrowser, "open", opened.append)
    for args in ([], ["weave"]):
        assert main(args) == 0
        assert "Shuttleloom" in capsys.readouterr().out
    assert len(opened) == 2 and opened[0] == opened[1]
    url = urlparse(opened[0])
    assert url.scheme == "file"
    page = Path(url2pathname(url.path))
    html = page.read_text(encoding="utf-8")
    assert "<h1>Shuttleloom</h1>" in html
    for asset in ("workbench.css", "draft.js", "loom.js", "cloth.js", "workbench.js"):
        assert f'"{asset}"' in html
        assert page.with_name(asset).is_file()
    for args in (["--no-browser"], ["weave", "--no-browser"]):
        assert main(args) == 0
        assert "Weaving workbench  " + opened[0] in capsys.readouterr().out
    assert len(opened) == 2
    assert list(tmp_path.iterdir()) == []


@pytest.fixture
def node():
    executable = shutil.which("node")
    if not executable:
        pytest.skip("Node.js 18+ runs the weaving engine tests")
    return executable


def test_weaving_engines(node):
    subprocess.run([node, str(Path(__file__).with_name("shuttleloom.test.js"))],
                   check=True, timeout=30)


def test_next_shift_can_finish_all_thirty_remaining_picks_from_the_file_alone(node, tmp_path):
    first, second = tmp_path / "designer", tmp_path / "loom"
    first.mkdir()
    second.mkdir()
    assets = Path(__file__).resolve().parents[1] / "src/one_row_apart/shuttleloom_assets"
    setup = """
        const fs = require("node:fs");
        const drafts = require(process.argv[1] + "/draft.js");
        const loom = require(process.argv[1] + "/loom.js");
    """
    weave_six = """
        let project = loom.start(loom.create(drafts.starter("twill")));
        for (let pick = 1; pick <= 6; pick++) project = loom.move(project, 1);
        project.draft = drafts.starter("plain");
        fs.writeFileSync("shift.shuttleloom", JSON.stringify(project));
    """
    subprocess.run([node, "-e", setup + weave_six, str(assets)], cwd=first, check=True, timeout=10)
    shutil.copyfile(first / "shift.shuttleloom", second / "shift.shuttleloom")
    finish = """
        let project = loom.open(fs.readFileSync("shift.shuttleloom", "utf8"));
        const picks = [];
        for (let cue; (cue = loom.cue(project.onLoom));) {
            picks.push([cue.number, cue.treadle, cue.shafts, cue.yarn.name]);
            project = loom.move(project, 1);
        }
        console.log(JSON.stringify({picks, next: project.draft.title, woven: project.onLoom.woven}));
    """
    result = subprocess.run([node, "-e", setup + finish, str(assets)], cwd=second,
                            capture_output=True, text=True, check=True, timeout=10)
    throws = [(1, [1, 2], "Flax"), (2, [2, 3], "Flax"), (3, [3, 4], "Flax"),
              (4, [1, 4], "Flax"), (3, [3, 4], "Sage"), (2, [2, 3], "Sage")]
    assert json.loads(result.stdout) == {
        "picks": [[number, *throws[(number - 1) % 6]] for number in range(7, 37)],
        "next": "Gingham study", "woven": 36,
    }
