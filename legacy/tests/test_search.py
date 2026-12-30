import json

import pytest

from conftest import ROOT, answer, tool_call
from one_row_apart import api
from one_row_apart.cli import DEMO_ROWS, main
from one_row_apart.search import DEFAULT_TOKENS, MAX_TOKENS, MISS, search

EXAMPLE = ROOT / "examples" / "left_join_count"
FIND = ["find", "--schema", str(EXAMPLE / "schema.sql"),
        "--query-a", str(EXAMPLE / "a.sql"), "--query-b", str(EXAMPLE / "b.sql")]


def test_revision_after_constraint_and_matching_outputs(fake_http, tmp_path, capsys):
    orphan = {"orders": [{"customer_id": 9}]}
    joined = {**DEMO_ROWS, "orders": [{"id": 3, "customer_id": 1}]}
    fake = fake_http([answer(tool_call("orphan", orphan)), answer(tool_call("equal", joined)),
                      answer(tool_call("different", DEMO_ROWS))])
    dest = tmp_path / "found"
    assert main([*FIND, "--model", "test-model", "--out", str(dest)], transport=fake) == 0
    assert "Counterexample found on attempt 3." in capsys.readouterr().out
    assert len(fake.requests) == 3
    assert all(req["model"] == "test-model" and req["max_tokens"] == DEFAULT_TOKENS
               and req["parallel_tool_calls"] is False for req in fake.requests)
    initial = fake.requests[0]
    assert initial["tool_choice"]["function"]["name"] == "try_rows"
    assert set(initial["tools"][0]["function"]["parameters"]["properties"]["rows"]["properties"]
               ) == {"customers", "orders"}
    history = fake.requests[-1]["messages"]
    assert [turn["role"] for turn in history] == ["system", "user", "assistant", "tool",
                                                 "assistant", "tool"]
    assert history[3]["tool_call_id"] == history[2]["tool_calls"][0]["id"] == "orphan"
    assert "FOREIGN KEY" in json.loads(history[3]["content"])["constraint_error"]
    assert history[-1]["tool_call_id"] == "equal"
    assert json.loads(history[-1]["content"]) == {"different": False, "outputs": {
        "a": [[1, 1]], "b": [[1, 1]]}}
    manifest = json.loads((dest / "counterexample.json").read_text())
    assert manifest["rows"] == DEMO_ROWS
    assert manifest["outputs"] == {"a": [[1, 0]], "b": [[1, 1]]}


def test_miss_is_bounded_and_has_no_bundle(fake_http, tmp_path, capsys):
    empty = answer(tool_call("empty", {}))
    fake = fake_http([empty, empty, empty])
    dest = tmp_path / "miss"
    assert main([*FIND, "--out", str(dest)], transport=fake) == 1
    assert capsys.readouterr().out.strip() == MISS
    assert len(fake.requests) == 3
    assert not dest.exists()


def test_no_tool_call_still_consumes_a_call(fake_http, demo):
    text_only = {"choices": [{"message": {"role": "assistant", "content": "I think they match."}}]}
    result = search(demo, model="test", attempts=2, transport=fake_http([text_only, text_only]))
    assert (result.calls, result.attempts, result.outputs) == (2, 0, None)


def test_excess_parallel_calls_cannot_bypass_budget(fake_http, demo):
    calls = [tool_call(str(i), {}) for i in range(3)] + [tool_call("fourth", DEMO_ROWS)]
    fake = fake_http([answer(*calls)])
    result = search(demo, model="test", transport=fake)
    assert (result.calls, result.attempts, result.outputs) == (1, 3, None)


def test_invalid_tool_arguments_consume_attempt_and_receive_feedback(fake_http, demo):
    broken = tool_call("bad", {})
    broken["function"]["arguments"] = '{"rows":'
    fake = fake_http([answer(broken), answer(tool_call("fixed", DEMO_ROWS))])
    result = search(demo, model="test", attempts=2, transport=fake)
    assert result.attempts == 2 and result.outputs.different
    assert "error" in json.loads(fake.requests[1]["messages"][-1]["content"])


def test_dry_run_model_and_limits_without_credentials(monkeypatch, capsys):
    monkeypatch.setenv("ONE_ROW_APART_MODEL", "model-from-env")
    assert main(["--dry-run", "--max-tokens", "512"]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["model"] == "model-from-env"
    assert payload["max_tokens"] == 512
    assert len(payload["messages"]) == 2
    assert main([*FIND, "--max-tokens", str(MAX_TOKENS + 1)]) == 2
    assert "max_tokens" in capsys.readouterr().err
    assert main(FIND) == 2
    assert "XAI_API_KEY" in capsys.readouterr().err


def test_bad_protocol_is_an_error(fake_http, demo):
    with pytest.raises(api.APIError, match="choices"):
        search(demo, model="test", transport=fake_http([{"choices": []}]))


def test_invalid_sql_is_rejected_before_transport(fake_http, tmp_path, capsys):
    path = tmp_path / "unsafe.sql"
    path.write_text("PRAGMA table_info(customers)")
    fake = fake_http([])
    assert main([*FIND, "--query-b", str(path)], transport=fake) == 2
    assert "SELECT" in capsys.readouterr().err
    assert fake.requests == []
