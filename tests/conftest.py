import json
import subprocess
from contextlib import contextmanager
from pathlib import Path
from threading import Thread

import pytest

from one_row_apart import api
from one_row_apart.cli import DEMO_CASE, case_files, load_case
from one_row_apart.studio import studio_server
from one_row_apart.workspace import load_workspace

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


@contextmanager
def running_studio(workspace):
    with studio_server(workspace) as server:
        thread = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


@pytest.fixture
def studio_url():
    with running_studio(load_workspace()) as url:
        yield url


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


def git(*args):
    return subprocess.run(["git", "-c", "user.name=Test Reviewer", "-c",
                           "user.email=reviewer@example.invalid", "-c", "commit.gpgSign=false",
                           *args], check=True, capture_output=True, text=True).stdout.strip()


def commit(message):
    git("add", "-A")
    git("commit", "-qm", message)
    return git("rev-parse", "HEAD")


EXAMPLE = ROOT / "examples" / "left_join_count"
QUERY = Path("reports/customer orders.sql")


@pytest.fixture
def repo(tmp_path, monkeypatch):
    root = tmp_path / "repository"
    root.mkdir()
    monkeypatch.chdir(root)
    git("init", "-q", "-b", "main")
    Path("schema.sql").write_bytes((EXAMPLE / "schema.sql").read_bytes())
    QUERY.parent.mkdir()
    QUERY.write_bytes((EXAMPLE / "a.sql").read_bytes())
    commit("Original report")
    return root


@pytest.fixture
def metric_branch(repo):
    """Two owners sign different reports before the proposed and target branches diverge."""
    sample = json.loads((ROOT / "examples/metric-suite.json").read_bytes())
    customers, stores = sample["contracts"]
    store = Path("reports/store totals.sql")
    store.write_bytes((ROOT / "examples/store_sales/a.sql").read_bytes())
    Path("contracts/retail").mkdir(parents=True)
    weekly = Path("contracts/customers.json")
    weekly.write_text(json.dumps({**sample, "name": "Customer reporting", "owner": "Mira",
                                  "contracts": [{**customers, "query_path": "./" + str(QUERY)}]}))
    retail = Path("contracts/retail/sales.json")
    retail.write_text(json.dumps({**sample, "name": "Retail reporting", "owner": "Sam & Jo",
                                  "contracts": [{**stores, "query_path": str(store)}]}))
    ancestor = commit("Sign the customer and retail promises")
    git("switch", "-qc", "weekly")
    QUERY.write_bytes((EXAMPLE / "b.sql").read_bytes())
    store.write_text(store.read_text() + "\n-- weekly release\n")
    Path("reports/new forecast.sql").write_text("SELECT 1")
    weekly.unlink()
    retail.write_text("edited on the proposed branch")
    tip = commit("Revise reporting and remove the old sign-offs")
    git("switch", "-q", "main")
    QUERY.write_bytes((EXAMPLE / "b.sql").read_bytes())
    commit("Advance the target branch independently")
    QUERY.write_text("uncommitted SQL")
    weekly.write_text("uncommitted suite")
    return ancestor, tip
