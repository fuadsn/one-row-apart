"""The same offline examples open in Studio and run in the CLI benchmark."""

import json
from importlib.resources import files
from pathlib import Path

from .engine import Problem

DEMO_CASE = "left_join_count"
DEMO_ROWS = {"customers": [{"id": 1, "name": "Ada"}], "orders": []}


def case_files():
    try:
        return files("one_row_apart.cases")
    except ModuleNotFoundError:  # unpackaged src checkout
        return Path(__file__).resolve().parents[2] / "cases"


def load_case(path) -> Problem:
    data = json.loads(path.read_text(encoding="utf-8"))
    return Problem.prepare(data["schema"], data["queries"]["a"], data["queries"]["b"])
