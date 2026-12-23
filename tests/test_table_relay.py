import shutil
import subprocess
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname

import pytest

from one_row_apart import table_relay
from one_row_apart.cli import main


def test_default_command_opens_the_offline_host_board_outside_the_checkout(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    opened = []
    monkeypatch.setattr(table_relay.webbrowser, "open", opened.append)
    assert main([]) == 0
    url, = opened
    assert urlparse(url).scheme == "file"
    page = Path(url2pathname(urlparse(url).path))
    assert "Table Relay" in page.read_text(encoding="utf-8")
    assert "Table Relay" in capsys.readouterr().out
    for asset in ("relay.css", "host.js", "seating.js"):
        assert page.with_name(asset).is_file()
    assert not list(tmp_path.iterdir())

    assert main(["host", "--no-browser"]) == 0
    assert url in capsys.readouterr().out
    assert main(["--no-browser"]) == 0
    assert url in capsys.readouterr().out
    assert opened == [url]


def test_seating_engine():
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node.js 18+ runs the seating engine tests")
    suite = Path(__file__).with_name("table_relay.test.js")
    result = subprocess.run([node, str(suite)], capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stdout + result.stderr
