"""Publish an owner's approved examples and check them against a checkout's live SQL."""

import json
import sqlite3
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import PurePosixPath
from textwrap import indent

from . import reader
from .contract import maintained_path
from .engine import cell, database, populate, table_columns
from .reader import InputError
from .room import MAX_ENTRIES, ROOM_BYTES, review_record, text_fields
from .workspace import fixture_rows

FORMAT = "one-row-apart.metric-suite"
VERSION = 1


def required_text(data, *names):
    fields = text_fields(data, *names)
    for key, value in fields.items():
        fields[key] = value.strip()
        if not fields[key]:
            raise InputError(f"Enter a value for {key.replace('_', ' ')}.")
    return fields


def contract_list(data, key):
    items = data.get(key)
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_ENTRIES:
        raise InputError(f"A metric suite needs between 1 and {MAX_ENTRIES} {key}.")
    return items


def signed_contract(entry):
    fields = required_text(entry, "metric", "promise")
    path = maintained_path(entry.get("query_path"), required=True)
    comparison = text_fields(entry, "comparison")
    record = review_record(entry.get("record"))  # Replays the recorded SQL and fixture.
    if record["kind"] != "decision":
        raise InputError("Only approved decisions can be signed off.")
    proof = record["snapshot"]
    approved = proof["evidence"][record["accepted"]]
    expected = []
    for group in approved["all"]:
        values = [json.loads(value) for value in group["values"]]
        expected.extend([values] * group["count"])
    return {**fields, "query_path": path, **comparison, "accepted": record["accepted"],
            "schema": proof["schema"], "rows": fixture_rows(proof["cells"]), "expected": expected}


def publish_suite(data):
    suite = {"format": FORMAT, "version": VERSION, **required_text(data, "name", "owner"),
            "signed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "contracts": []}
    seen = {}
    for index, entry in enumerate(contract_list(data, "decisions"), 1):
        try:
            contract = signed_contract(entry)
            # A room can retain both an earlier decision and its replacement.
            rows = {table: records for table, records in contract["rows"].items() if records}
            key = (PurePosixPath(contract["query_path"]), contract["schema"], json.dumps(rows, sort_keys=True))
            outcome = Counter(expected_rows(contract["expected"]))
            previous, expected = seen.setdefault(key, (index, outcome))
            if expected != outcome:
                raise InputError(f"Decision {previous} expects different rows for {contract['query_path']} "
                                 "on the same fixture. Select the decision you want to protect.")
            suite["contracts"].append(contract)
        except (ValueError, sqlite3.Error) as exc:
            raise InputError(f"Decision {index}: {exc}") from exc
    content = (json.dumps(suite, indent=2, allow_nan=False) + "\n").encode()
    if len(content) > ROOM_BYTES:
        raise InputError("A metric suite must fit in 8 MiB. Select fewer decisions.")
    return content


def load_suite(path):
    with path.open("rb") as source:
        return parse_suite(source.read(ROOM_BYTES + 1))


def parse_suite(raw):
    if len(raw) > ROOM_BYTES:
        raise InputError("A metric suite must fit in 8 MiB.")
    try:
        data = json.loads(raw.decode("utf-8"))
    except RecursionError as exc:
        raise InputError("The suite JSON is nested too deeply.") from exc
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise InputError("Choose a signed One Row Apart metric suite.")
    if type(data.get("version")) is not int or data["version"] != VERSION:
        raise InputError("This metric suite version is unsupported.")
    required_text(data, "name", "owner", "signed_at")
    contract_list(data, "contracts")
    return data


def output_value(value):
    if value == {"$real": "+inf"}:
        return float("inf")
    if value == {"$real": "-inf"}:
        return float("-inf")
    return cell(value)


def expected_rows(rows):
    if not isinstance(rows, list) or len(rows) > reader.RESULT_ROWS:
        raise InputError("Invalid expected result rows in the suite.")
    result = []
    for row in rows:
        if not isinstance(row, list) or not row or (result and len(row) != len(result[0])):
            raise InputError("Each expected row must have the same nonzero number of columns.")
        result.append(tuple(map(output_value, row)))
    return result


def live_sql(root, path):
    target = (root / maintained_path(path, required=True)).resolve(strict=True)
    if not target.is_relative_to(root) or not target.is_file():
        raise InputError("The maintained SQL must be a regular file inside the checkout.")
    with target.open("rb") as source:
        raw = source.read(reader.SQL_BYTES + 1)
    if len(raw) > reader.SQL_BYTES:
        raise InputError(f"SQL exceeds the {reader.SQL_BYTES}-byte limit.")
    return raw.decode("utf-8")


@contextmanager
def signed_fixture(contract):
    text_fields(contract, "schema")
    with database(contract["schema"]) as db:
        tables = table_columns(db)
        rows = contract.get("rows")
        populate(db, tables, rows)
        yield db, {table: rows.get(table, []) for table in tables}


def check_contract(contract, root):
    expected = expected_rows(contract.get("expected"))
    sql = live_sql(root, contract.get("query_path"))
    with signed_fixture(contract) as (db, fixture):
        (actual, _), = reader.query_results(db, [sql])
    result = reader.Outputs(expected, actual)
    if not result.different:
        return "PASS", ""
    return "FAIL", "Input rows  " + json.dumps(fixture) + "\n" + result.display(("Expected only", "Actual only"))


def check_suite(path, root):
    suite = load_suite(path)
    root = root.resolve(strict=True)
    if not root.is_dir():
        raise InputError("--root must name a checkout directory.")
    print(f"{suite['name']} · signed by {suite['owner']} · {suite['signed_at']}")
    counts = Counter()
    for index, contract in enumerate(suite["contracts"], 1):
        label = f"Decision {index}"
        promise = ""
        try:
            fields = required_text(contract, "metric", "promise")
            promise = fields["promise"]
            label = f"{index}. {fields['metric']}  ({contract.get('query_path', '')})"
            status, detail = check_contract(contract, root)
        except (OSError, ValueError, sqlite3.Error, RuntimeError) as exc:
            status, detail = "ERROR", str(exc)
        print(f"{status}  {label}")
        if status != "PASS":
            print(indent("\n".join(filter(None, (promise, detail))), "  "))
        counts[status] += 1
    print(f"{counts['PASS']} passed, {counts['FAIL']} failed, {counts['ERROR']} errors.")
    if counts["ERROR"]:
        return 2
    return 1 if counts["FAIL"] else 0
