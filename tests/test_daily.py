import importlib.util
import json
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path
from unittest.mock import Mock

import pytest

from conftest import ROOT

SCRIPT = ROOT / "scripts" / "daily_improve.py"
spec = importlib.util.spec_from_file_location("daily_improve", SCRIPT)
daily = importlib.util.module_from_spec(spec)
spec.loader.exec_module(daily)

PROPOSAL = {
    "title": "Exercise nullable composite foreign keys",
    "case": "The benchmark lacks a partially NULL composite key.",
    "change": "Add a case where the first key column matches and the second is NULL.",
    "files": ["cases/composite_null.json", "tests/test_replay_bench.py"],
    "acceptance_test": "test_composite_null accepts a partial NULL key and observes an unmatched join.",
    "risk": "Both key columns need INTEGER affinity.",
    "est_minutes": 25,
}


def test_cli_mock_response_dates_both_files_and_reuses_todays_proposal(tmp_path):
    fixture = tmp_path / "fixture.json"
    fixture.write_text(json.dumps(PROPOSAL))
    command = [sys.executable, str(SCRIPT), "--repo", str(tmp_path)]
    first = subprocess.run([*command, "--mock-response", str(fixture)], text=True,
                           capture_output=True, check=True, cwd=tmp_path)
    dated = tmp_path / "proposals" / f"{date.today().isoformat()}.json"
    latest = dated.with_name("latest.json")
    assert first.stdout.strip() == str(dated)
    assert json.loads(dated.read_text()) == PROPOSAL
    assert latest.read_bytes() == dated.read_bytes()
    latest.unlink()
    subprocess.run(command, check=True, capture_output=True)
    assert latest.read_bytes() == dated.read_bytes()


@pytest.mark.parametrize("bad, error", [
    ([], "one JSON object"),
    ({key: value for key, value in PROPOSAL.items() if key != "risk"}, "risk"),
    ({**PROPOSAL, "surprise": 1}, "surprise"),
    ({**PROPOSAL, "change": " "}, "change"),
    ({**PROPOSAL, "files": "case.py"}, "files"),
    ({**PROPOSAL, "files": []}, "files"),
    ({**PROPOSAL, "files": [""]}, "files"),
    ({**PROPOSAL, "est_minutes": True}, "est_minutes"),
    ({**PROPOSAL, "est_minutes": 0}, "est_minutes"),
    ({"choices": [{"message": {"role": "assistant", "content": "incomplete {"}}]}, "invalid proposal JSON"),
])
def test_invalid_response_is_explained_before_writing(tmp_path, capsys, bad, error):
    fixture = tmp_path / "bad.json"
    fixture.write_text(json.dumps(bad))
    assert daily.main(["--repo", str(tmp_path), "--mock-response", str(fixture)]) == 2
    assert error in capsys.readouterr().err
    assert not (tmp_path / "proposals").exists()


def test_request_has_tracked_context_log_tails_and_prior_proposals(tmp_path, capsys):
    if not shutil.which("git"):
        pytest.skip("needs the Git index to check tracked-file selection")
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    for name, content in {
        "src/pkg/check.py": "tracked source", "src/pkg/studio.js": "tracked browser interface",
        "src/pkg/voice.pcm.js": "embedded tape bytes",
        "tests/test_check.py": "tracked test",
        "README.md": "overview", "VISION.md": "who reviews SQL", "ROADMAP.md": "roadmap",
        "CHANGELOG.md": "old\nnew",
        "DAILY_LOG.md": "old miss\nobserved miss", "tests/local.py": "untracked",
        ".env": "private local settings",
    }.items():
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
    subprocess.run(["git", "add", "src", "tests/test_check.py"], cwd=tmp_path, check=True)
    proposals = tmp_path / "proposals"
    proposals.mkdir()
    (proposals / "prior.json").write_text(json.dumps(PROPOSAL))
    (proposals / "latest.json").write_text(json.dumps(PROPOSAL))
    assert daily.main(["--repo", str(tmp_path), "--tail-lines", "1", "--dry-run"]) == 0
    payload = json.loads(capsys.readouterr().out)
    response_format = payload["response_format"]
    assert response_format["type"] == "json_schema"
    assert response_format["json_schema"]["strict"] is True
    schema = response_format["json_schema"]["schema"]
    assert set(schema["required"]) == set(schema["properties"]) == set(PROPOSAL)
    assert schema["additionalProperties"] is False
    repo = json.loads(payload["messages"][1]["content"])
    assert repo["files"] == {
        "src/pkg/check.py": "tracked source", "src/pkg/studio.js": "tracked browser interface",
        "tests/test_check.py": "tracked test",
        "README.md": "overview", "VISION.md": "who reviews SQL", "ROADMAP.md": "roadmap",
        "CHANGELOG.md": "new", "DAILY_LOG.md": "observed miss",
    }
    assert repo["previous_proposals"] == [{
        "file": "prior.json", "title": PROPOSAL["title"],
        "case": PROPOSAL["case"], "change": PROPOSAL["change"],
    }]
    assert not (proposals / f"{date.today().isoformat()}.json").exists()


def test_daily_uses_one_capped_request(fake_http, tmp_path, capsys):
    envelope = {"choices": [{"message": {"role": "assistant", "content": json.dumps(PROPOSAL)}}]}
    fake = fake_http([envelope])
    assert daily.main(["--repo", str(tmp_path)], transport=fake) == 0
    assert json.loads((tmp_path / "proposals/latest.json").read_text()) == PROPOSAL
    assert len(fake.requests) == 1
    assert fake.requests[0]["max_tokens"] == 1024


def test_repeated_proposal_and_missing_key(tmp_path, capsys):
    assert daily.main(["--repo", str(tmp_path)]) == 2
    assert "XAI_API_KEY" in capsys.readouterr().err
    previous = tmp_path / "proposals" / "prior.json"
    previous.parent.mkdir()
    previous.write_text(json.dumps(PROPOSAL))
    assert daily.main(["--repo", str(tmp_path), "--mock-response", str(previous)]) == 2
    assert "repeats prior.json" in capsys.readouterr().err
    assert not previous.with_name("latest.json").exists()


@pytest.fixture
def codex_run(monkeypatch):
    # Keep the Git file listing separate from the planner subprocess under test.
    monkeypatch.setattr(daily, "source_paths", lambda root: [])
    run = Mock()
    monkeypatch.setattr(daily.subprocess, "run", run)
    return run


def test_codex_planner_receives_context_and_saves_only_the_final_message(tmp_path, codex_run, monkeypatch):
    (tmp_path / "VISION.md").write_text("Give SQL reviewers a portable witness.")
    monkeypatch.setenv("ONE_ROW_APART_MODEL", "grok-override")

    def reply(command, **kwargs):
        assert command[:6] == ["codex", "exec", "-m", "gpt-6.2-astra", "-c", 'model_reasoning_effort="max"']
        assert command[-1] == "-"
        assert command[command.index("--sandbox") + 1] == "read-only"
        assert kwargs["cwd"] == tmp_path and kwargs["check"] is True
        assert "Give SQL reviewers a portable witness." in kwargs["input"]
        schema = Path(command[command.index("--output-schema") + 1])
        assert json.loads(schema.read_text()) == daily.SCHEMA
        final = Path(command[command.index("--output-last-message") + 1])
        final.write_text(json.dumps(PROPOSAL))
        return subprocess.CompletedProcess(command, 0, stdout="CLI progress", stderr="more progress")

    codex_run.side_effect = reply
    args = ["--planner", "codex", "--repo", str(tmp_path)]
    assert daily.main(args) == 0
    dated = tmp_path / "proposals" / f"{date.today().isoformat()}.json"
    latest = dated.with_name("latest.json")
    assert json.loads(dated.read_text()) == PROPOSAL
    latest.unlink()
    assert daily.main(args) == 0
    assert latest.read_bytes() == dated.read_bytes()
    codex_run.assert_called_once()


def test_codex_dry_run_and_mock_response_bypass_process(tmp_path, codex_run, capsys):
    args = ["--planner", "codex", "--repo", str(tmp_path)]
    assert daily.main([*args, "--model", "preview-model", "--dry-run"]) == 0
    preview = json.loads(capsys.readouterr().out)
    assert preview["command"][:4] == ["codex", "exec", "-m", "preview-model"]
    assert preview["output_schema"] == daily.SCHEMA
    assert not (tmp_path / "proposals").exists()
    fixture = tmp_path / "mock.json"
    fixture.write_text(json.dumps(PROPOSAL))
    assert daily.main([*args, "--mock-response", str(fixture)]) == 0
    assert json.loads((tmp_path / "proposals/latest.json").read_text()) == PROPOSAL
    codex_run.assert_not_called()


@pytest.mark.parametrize("failure,diagnostic", [
    (FileNotFoundError(), "codex executable"),
    (subprocess.CalledProcessError(5, ["codex"]), "status 5"),
    (subprocess.TimeoutExpired(["codex"], 600), "timed out"),
])
def test_codex_subprocess_failure_leaves_proposals_untouched(tmp_path, codex_run, capsys, failure, diagnostic):
    proposals = tmp_path / "proposals"
    proposals.mkdir()
    latest = proposals / "latest.json"
    latest.write_text(json.dumps(PROPOSAL))
    codex_run.side_effect = failure
    assert daily.main(["--repo", str(tmp_path), "--planner", "codex"]) == 2
    assert diagnostic in capsys.readouterr().err
    assert list(proposals.iterdir()) == [latest]
    assert json.loads(latest.read_text()) == PROPOSAL


@pytest.mark.parametrize("response,error", [
    (None, "final proposal"),
    ("not JSON", "invalid proposal JSON"),
    (json.dumps({**PROPOSAL, "est_minutes": 0}), "est_minutes"),
])
def test_codex_validates_final_output_before_saving(tmp_path, codex_run, capsys, response, error):
    def reply(command, **kwargs):
        if response is not None:
            Path(command[command.index("--output-last-message") + 1]).write_text(response)
        return subprocess.CompletedProcess(command, 0)

    codex_run.side_effect = reply
    assert daily.main(["--repo", str(tmp_path), "--planner", "codex"]) == 2
    assert error in capsys.readouterr().err
    assert not (tmp_path / "proposals").exists()
