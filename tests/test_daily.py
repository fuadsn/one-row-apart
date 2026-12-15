import importlib.util
import json
import shutil
import subprocess
import sys
from datetime import date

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
        "src/pkg/check.py": "tracked source", "tests/test_check.py": "tracked test",
        "README.md": "overview", "ROADMAP.md": "roadmap", "CHANGELOG.md": "old\nnew",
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
        "src/pkg/check.py": "tracked source", "tests/test_check.py": "tracked test",
        "README.md": "overview", "ROADMAP.md": "roadmap",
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
