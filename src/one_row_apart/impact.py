"""Replay the signed promises a Git branch touches, using evidence from its merge base."""

import os
import sqlite3
from collections import Counter
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import PurePosixPath

from . import reader
from .contract import maintained_path
from .review import REGULAR_MODES, branch_commits, changed_files, counted, git, read_blob, read_sql
from .room import ROOM_BYTES
from .suite import expected_rows, parse_suite, required_text, signed_fixture


@dataclass
class Suite:
    path: str
    name: str
    owner: str
    signed_at: str


@dataclass
class Reading:
    rows: Counter | None
    error: str = ""
    columns: tuple[str, ...] = ()
    sql: str = ""


@dataclass
class Finding:
    suite: Suite
    path: str
    metric: str
    promise: str
    fixture: dict
    expected: Counter
    before: Reading
    after: Reading
    number: int
    schema: str
    response: dict | None = None

    @property
    def status(self):
        if self.before.error or self.after.error:
            return "Check error"
        if self.after.rows == self.expected:
            return "Held" if self.before.rows == self.expected else "Restored"
        return "New failure" if self.before.rows == self.expected else "Existing failure"

    @property
    def needs_response(self):
        return self.status in ("New failure", "Existing failure")


@dataclass
class ImpactReport:
    base_ref: str
    head_ref: str
    ancestor: str
    tip: str
    suites: list[Suite] = field(default_factory=list)
    findings: list[Finding] = field(default_factory=list)
    uncovered: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)

    @property
    def counts(self):
        return Counter(f.status for f in self.findings)

    @property
    def exit_code(self):
        counts = self.counts
        if self.problems or counts["Check error"]:
            return 2
        return int(bool(counts["New failure"] or counts["Existing failure"]))

    def summary(self):
        counts = self.counts
        return ", ".join((counted(counts["New failure"], "new failure"),
                          counted(counts["Existing failure"], "existing failure"),
                          f'{counts["Held"]} held', f'{counts["Restored"]} restored',
                          counted(counts["Check error"] + len(self.problems), "error"),
                          f"{len(self.uncovered)} uncovered")) + "."


def suite_entries(repo, report, sources):
    """Resolve literal suite files or directories in the merge base, once per Git path."""
    entries = {}
    for source in sources or ["contracts"]:
        path = str(PurePosixPath(source))
        if not source or path != ".":
            try:
                maintained_path(source, required=True)
            except reader.InputError as exc:
                raise reader.InputError("Choose a suite file or directory relative to the repository root.") from exc
        tree = git(repo, "ls-tree", "-r", "-z", report.ancestor, "--", path)
        found = False
        for line in tree.split(b"\0")[:-1]:
            info, raw_path = line.split(b"\t", 1)
            name = os.fsdecode(raw_path)
            if name == path or name.lower().endswith(".json"):
                mode, _, oid = info.decode().split()
                entries[name] = mode, oid
                found = True
        if not found:
            report.problems.append(f"No metric suite at {path!r} in the merge base. "
                                   "Choose a committed suite file or a directory of suite JSON files.")
    return entries


def load_suites(repo, report, sources):
    for source, (mode, oid) in sorted(suite_entries(repo, report, sources).items()):
        try:
            if mode not in REGULAR_MODES:
                raise reader.InputError("A suite must be a regular file in the merge base.")
            data = parse_suite(read_blob(repo, oid, ROOM_BYTES, "Metric suite"))
        except (ValueError, OSError) as exc:
            report.problems.append(f"{source}: {exc}")
            continue
        suite = Suite(source, **required_text(data, "name", "owner", "signed_at"))
        report.suites.append(suite)
        yield suite, data["contracts"]


def change_label(change):
    if change.old_path != change.new_path:
        return f"{change.old_path} → {change.new_path}"
    if change.new_mode == "000000":
        return f"{change.old_path} (deleted)"
    if change.old_mode == "000000":
        return f"{change.new_path} (added)"
    return change.new_path


def read_result(db, blob, load_sql, missing):
    if blob is None:
        return Reading(None, missing)
    mode, oid = blob
    if mode not in REGULAR_MODES:
        return Reading(None, "The signed path must name a regular SQL file.")
    try:
        sql = load_sql(oid)
        reader.reset_timer(db)
        (rows, columns), = reader.query_results(db, [sql])
        return Reading(Counter(rows), columns=columns, sql=sql)
    except (ValueError, OSError, sqlite3.Error) as exc:
        return Reading(None, str(exc))


def branch_impact(base_ref, head_ref, sources=()):
    repo, base, head = branch_commits(base_ref, head_ref)
    report = ImpactReport(base_ref, head_ref, base, head)
    changes = list(changed_files(repo, base, head))
    before = {c.old_path: (c.old_mode, c.old_oid) for c in changes if c.old_mode != "000000"}
    after = {c.new_path: (c.new_mode, c.new_oid) for c in changes if c.new_mode != "000000"}
    moves = {c.old_path: c.new_path for c in changes if c.old_path != c.new_path}
    signed_paths = set()

    @lru_cache(maxsize=128)
    def load_sql(oid):
        return read_sql(repo, oid)

    for suite, contracts in load_suites(repo, report, sources):
        for index, contract in enumerate(contracts, 1):
            context = f"{suite.path}, decision {index} ({suite.owner})"
            try:
                fields = required_text(contract, "metric", "promise")
                path = str(PurePosixPath(maintained_path(contract.get("query_path"), required=True)))
                signed_paths.add(path)
                if path not in before and path not in after:
                    continue
                context += f" · {fields['metric']} ({path})"
                expected = Counter(expected_rows(contract.get("expected")))
                with signed_fixture(contract) as (db, fixture):
                    old = read_result(db, before.get(path), load_sql, "No report at this path in the merge base.")
                    missing = (f"Moved to {moves[path]}. The suite still names {path}." if path in moves
                               else "The proposed commit removed the signed report.")
                    new = read_result(db, after.get(path), load_sql, missing)
                report.findings.append(Finding(suite, path, **fields, fixture=fixture, expected=expected,
                                               before=old, after=new, number=index, schema=contract["schema"]))
            except (ValueError, OSError, sqlite3.Error) as exc:
                report.problems.append(f"{context}: {exc}")

    for change in changes:
        is_sql = any(path.lower().endswith(".sql") for path in (change.old_path, change.new_path))
        if is_sql and change.new_path not in signed_paths:
            report.uncovered.append(change_label(change))
    return report
