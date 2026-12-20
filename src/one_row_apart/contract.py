"""Export a reviewed result and its materialized database as a portable Python test."""

import io
import json
import sqlite3
from contextlib import closing
from importlib.resources import files
from pathlib import Path, PurePosixPath, PureWindowsPath
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from . import reader
from .engine import database, populate
from .reader import InputError
from .workspace import evidence, fixture_rows


def maintained_path(path, *, required=False):
    if required and (not isinstance(path, str) or not path.strip()):
        raise InputError("Enter the maintained SQL file for this decision.")
    if not isinstance(path, str) or (path and (
        not PurePosixPath(path).name or PureWindowsPath(path).anchor or
        ".." in PureWindowsPath(path).parts or "\0" in path
    )):
        raise InputError("The maintained query path must be relative to the repository root.")
    return path


def decision_details(data):
    accepted = data.get("accepted")
    if accepted not in ("a", "b"):
        raise InputError("Choose the baseline or proposed result to approve.")
    path = maintained_path(data.get("query_path", ""))
    title, note = data.get("title", ""), data.get("note", "")
    if not isinstance(title, str) or not isinstance(note, str):
        raise InputError("The comparison name and decision note must be text.")
    return {"accepted": accepted, "note": note, "query_path": path}


def export_contract(problem, data):
    details = decision_details(data)
    accepted = details["accepted"]
    rows = fixture_rows(data.get("cells"))
    archive = io.BytesIO()
    with database(problem.schema) as db, TemporaryDirectory() as scratch:
        populate(db, problem.tables, rows)
        outputs = reader.query_pair(db, problem.a, problem.b)
        if not outputs.different:
            raise InputError("Approval requires a fixture with different results.")
        if "evidence" in data and evidence(outputs) != data["evidence"]:
            raise InputError("The recorded evidence does not reproduce on this fixture.")
        fixture = Path(scratch) / "fixture.sqlite"
        with closing(sqlite3.connect(fixture)) as target:
            db.backup(target)
        decision = {"format": 1, "title": data.get("title", ""), **details,
                    "expected": outputs.as_json()[accepted],
                    "schema": problem.schema, "rows": rows, "queries": {"a": problem.a, "b": problem.b}}
        assets = files("one_row_apart")
        with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
            bundle.write(fixture, "fixture.sqlite")
            # Distinct contract directories can be collected together by default pytest.
            bundle.writestr("__init__.py", "")
            bundle.writestr("decision.json", json.dumps(decision, indent=2, allow_nan=False) + "\n")
            bundle.writestr("approved.sql", decision["queries"][accepted])
            bundle.writestr("sqlite_reader.py", assets.joinpath("reader.py").read_bytes())
            bundle.writestr("test_sql_contract.py",
                            assets.joinpath("studio_assets/test_contract.py.txt").read_bytes())
    return archive.getvalue()
