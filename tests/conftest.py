import json
from pathlib import Path

import pytest

from one_row_apart import api
from one_row_apart.cli import DEMO_CASE, case_files, load_case

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.delenv("XAI_API_KEY", raising=False)

    def unexpected(*args, **kwargs):
        pytest.fail("a test attempted a network request")

    monkeypatch.setattr(api, "urlopen", unexpected)


@pytest.fixture
def demo():
    return load_case(case_files().joinpath(DEMO_CASE + ".json"))


def tool_call(call_id, rows):
    return {"id": call_id, "type": "function",
            "function": {"name": "try_rows", "arguments": json.dumps({"rows": rows})}}


def answer(*calls):
    return {"choices": [{"message": {"role": "assistant", "content": None, "tool_calls": list(calls)}}]}


@pytest.fixture
def fake_http(monkeypatch):
    monkeypatch.setenv("XAI_API_KEY", "offline-test")

    class Fake:
        def __init__(self, replies):
            self.replies = iter(replies)
            self.requests = []

        def __call__(self, request):
            assert request.full_url == "https://api.x.ai/v1/chat/completions"
            assert request.get_method() == "POST"
            assert request.get_header("Content-type") == "application/json"
            assert request.get_header("Authorization") == "Bearer offline-test"
            self.requests.append(json.loads(request.data))
            return next(self.replies)

    return Fake
