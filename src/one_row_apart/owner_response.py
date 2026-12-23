"""Carry one owner's response with the revision and SQLite evidence they reviewed."""

import json
import re
import sqlite3
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import PurePosixPath

from . import reader
from .contract import maintained_path
from .impact import Finding, Reading, Suite
from .reader import InputError
from .room import MAX_ENTRIES, ROOM_BYTES, text_fields
from .suite import expected_rows, required_text, signed_fixture

FORMAT = "one-row-apart.owner-response"
VERSION = 1
RESPONSE_BYTES = 2 * ROOM_BYTES
ACTION_LABELS = {"request-fix": "Fix requested", "propose-expectation": "Replacement proposed"}


def row_list(counts):
    # A reply identifies a multiset independently of SQLite's iteration order.
    return sorted((reader.json_row(row) for row in counts.elements()), key=json.dumps)


def evidence(ancestor, tip, finding):
    def result(reading):
        return {"sql": reading.sql, "columns": list(reading.columns), "rows": row_list(reading.rows)}

    return {
        "merge_base": ancestor, "head_commit": tip,
        "suite": asdict(finding.suite), "decision": finding.number,
        "metric": finding.metric, "promise": finding.promise, "query_path": finding.path,
        "schema": finding.schema, "rows": finding.fixture, "expected": row_list(finding.expected),
        "baseline": result(finding.before), "proposed": result(finding.after),
    }


def decision(data):
    answer = required_text(data, "action", "reviewer", "reason", "responded_at")
    if answer["action"] not in ACTION_LABELS:
        raise InputError("Choose a fix request or a proposed replacement expectation.")
    try:
        at = datetime.fromisoformat(answer["responded_at"])
    except ValueError:
        at = None
    if at is None or at.tzinfo is None:
        raise InputError("The response needs a timestamp with a time zone.")
    if answer["action"] == "propose-expectation":
        answer.update(required_text(data, "replacement_promise"))
    elif "replacement_promise" in data:
        raise InputError("A fix request must keep the original promise.")
    if data.keys() - answer.keys():
        raise InputError("The owner response contains unknown decision fields.")
    return answer


@dataclass
class Receipt:
    ancestor: str
    tip: str
    finding: Finding


def canonical(data):
    return json.dumps(data, sort_keys=True, allow_nan=False, separators=(",", ":"))


def replay_response(data):
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise InputError("Choose a One Row Apart owner response JSON file.")
    if type(data.get("version")) is not int or data["version"] != VERSION:
        raise InputError("This owner response version is unsupported.")
    answer = decision(data.get("response"))
    proof = data.get("evidence")
    refs = text_fields(proof, "merge_base", "head_commit")
    if not all(re.fullmatch(r"[0-9a-f]{40}(?:[0-9a-f]{24})?", oid) for oid in refs.values()):
        raise InputError("The response must include both full Git commit IDs.")
    source = proof.get("suite")
    suite = Suite(**text_fields(source, "path"), **required_text(source, "name", "owner", "signed_at"))
    # This is the literal Git tree path, including any backslashes in a filename.
    tree_path = PurePosixPath(suite.path)
    if not tree_path.name or tree_path.is_absolute() or ".." in tree_path.parts or "\0" in suite.path:
        raise InputError("The response must identify a repository-relative suite path.")
    number = proof.get("decision")
    if type(number) is not int or not 1 <= number <= MAX_ENTRIES:
        raise InputError("The response must identify its decision in the signed suite.")
    fields = required_text(proof, "metric", "promise")
    path = maintained_path(proof.get("query_path"), required=True)
    expected = Counter(expected_rows(proof.get("expected")))
    sql_a = text_fields(proof.get("baseline"), "sql")["sql"]
    sql_b = text_fields(proof.get("proposed"), "sql")["sql"]
    with signed_fixture(proof) as (db, fixture):
        run = reader.query_pair(db, sql_a, sql_b)
    finding = Finding(suite, path, **fields, fixture=fixture, expected=expected, number=number,
                      schema=proof["schema"], before=Reading(Counter(run.a), columns=run.columns_a, sql=sql_a),
                      after=Reading(Counter(run.b), columns=run.columns_b, sql=sql_b), response=answer)
    ancestor, tip = refs["merge_base"], refs["head_commit"]
    if canonical(proof) != canonical(evidence(ancestor, tip, finding)):
        raise InputError("The recorded evidence does not reproduce on its SQL and signed fixture.")
    if not finding.needs_response:
        raise InputError("The proposed result must differ from the signed expectation.")
    return Receipt(ancestor, tip, finding)


def parse_response(raw):
    if len(raw) > RESPONSE_BYTES:
        raise InputError("An owner response must fit in 16 MiB.")
    try:
        return replay_response(json.loads(raw.decode("utf-8")))
    except RecursionError as exc:
        raise InputError("The response JSON is nested too deeply.") from exc


def load_response(path):
    try:
        with path.open("rb") as source:
            return parse_response(source.read(RESPONSE_BYTES + 1))
    except (ValueError, sqlite3.Error) as exc:
        raise InputError(f"{path}: {exc}") from exc


def attach_responses(report, replies):
    """Match complete evidence so a reply can never waive a different finding."""
    findings = {(f.suite.path, f.number): f for f in report.findings if f.needs_response}
    pending = {}
    for label, reply in replies:
        try:
            if (reply.ancestor, reply.tip) != (report.ancestor, report.tip):
                raise InputError("This response is for different revisions. "
                                 f"Use --base {reply.ancestor} --head {reply.tip} to open its review.")
            original = reply.finding
            key = (original.suite.path, original.number)
            current = findings.get(key)
            if current is None:
                raise InputError(f"No failed decision {original.number} from {original.suite.path} in this review.")
            committed = evidence(report.ancestor, report.tip, current)
            reviewed = evidence(reply.ancestor, reply.tip, original)
            if canonical(committed) != canonical(reviewed):
                raise InputError("The response evidence differs from the committed signed example or SQL.")
            previous = pending.get(key, current.response)
            if previous and previous != original.response:
                raise InputError(f"Conflicting responses for {current.metric}. Choose one response for this decision.")
            pending[key] = original.response
        except InputError as exc:
            raise InputError(f"{label}: {exc}") from exc
    for key, answer in pending.items():
        findings[key].response = answer


def display_response(receipt):
    finding = receipt.finding
    answer = finding.response
    change = reader.Outputs(list(finding.expected.elements()), list(finding.after.rows.elements()))
    lines = [
        f"{ACTION_LABELS[answer['action']]}  {finding.metric} · {answer['reviewer']} · {answer['responded_at']}",
        f"Signed by {finding.suite.owner}  {finding.suite.path} · decision {finding.number}",
        f"Report {finding.path}", f"Merge base {receipt.ancestor}", f"Proposed commit {receipt.tip}",
        f"Signed promise  {finding.promise}", f"Input rows  {json.dumps(finding.fixture)}",
        change.display(("Signed only", "Proposed only")), f"Reason  {answer['reason']}",
    ]
    target = finding.expected
    if answer["action"] == "propose-expectation":
        lines.append(f"Revised promise  {answer['replacement_promise']}")
        target = finding.after.rows
    lines.extend(f"Requested row ({count}x)  {json.dumps(reader.json_row(row))}" for row, count in target.items())
    if not target:
        lines.append("Requested result is empty.")
    return "\n".join([*lines, "Both saved queries replayed in SQLite."])
