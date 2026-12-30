"""Review the SQL changes a Git branch introduces, using committed blobs and local fixtures."""

import json
import os
import sqlite3
import subprocess
from collections import Counter
from dataclasses import dataclass
from html import escape
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from textwrap import indent

from .engine import Problem, database, publish_directory
from .offline import MAX_FIXTURES, search_offline
from .reader import SQL_BYTES, InputError

REGULAR_MODES = {"100644", "100755"}


def git(repo, *args) -> bytes:
    result = subprocess.run(["git", "--literal-pathspecs", *args], cwd=repo, capture_output=True,
                            env={**os.environ, "GIT_NO_LAZY_FETCH": "1"})
    if result.returncode:
        message = result.stderr.decode(errors="replace").strip()
        raise InputError(message or f"git {args[0]} failed")
    return result.stdout


def commit_id(repo, ref):
    try:
        return git(repo, "rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()
    except InputError as exc:
        raise InputError(f"could not resolve {ref!r} to a local Git commit") from exc


def read_blob(repo, oid, limit, label):
    if int(git(repo, "cat-file", "-s", oid)) > limit:
        raise InputError(f"{label} exceeds the {limit}-byte limit")
    return git(repo, "cat-file", "blob", oid)


def read_sql(repo, oid):
    return read_blob(repo, oid, SQL_BYTES, "SQL").decode("utf-8")


def schema_at_head(repo, head, path):
    entry = git(repo, "ls-tree", "-z", head, "--", path)
    info = entry.partition(b"\t")[0].split()
    if not info or info[0].decode() not in REGULAR_MODES:
        raise InputError(f"schema must be a regular file in the head commit: {path}")
    schema = read_sql(repo, info[2].decode())
    with database(schema):
        return schema


@dataclass
class QueryChange:
    old_path: str
    new_path: str
    old_mode: str
    new_mode: str
    old_oid: str
    new_oid: str


def changed_files(repo, base, head):
    # Raw, NUL-delimited records preserve paths and identify the actual blobs on both sides.
    diff = git(repo, "diff", "--raw", "-z", "--no-abbrev", "--no-ext-diff", "--no-textconv",
               "--find-renames", base, head, "--")
    fields = iter(diff.split(b"\0")[:-1])
    for header in fields:
        old_mode, new_mode, old_oid, new_oid, status = header[1:].decode().split()
        old_path = os.fsdecode(next(fields))
        new_path = os.fsdecode(next(fields)) if status.startswith(("R", "C")) else old_path
        yield QueryChange(old_path, new_path, old_mode, new_mode, old_oid, new_oid)


def changed_queries(repo, base, head, schema_path):
    for change in changed_files(repo, base, head):
        paths = (change.old_path, change.new_path)
        if schema_path not in paths and any(p.lower().endswith(".sql") for p in paths):
            yield change


def code_label(text):
    # Keep a filename on one line, including Git paths containing newlines or markup.
    return "<code>" + escape(repr(text)[1:-1]) + "</code>"


def counted(number, noun):
    return f"{number} {noun}" + ("" if number == 1 else "s")


def skip_reason(change):
    if change.old_mode == "000000":
        return "Added on the branch. There is no earlier query to compare."
    if change.new_mode == "000000":
        return "Deleted on the branch. There is no head query to compare."
    if change.old_mode not in REGULAR_MODES or change.new_mode not in REGULAR_MODES:
        return "Only regular files can be compared."
    if change.old_oid == change.new_oid:
        return "The SQL contents are identical in both commits."
    return None


def compare(repo, change, schema, attempts, directory):
    reason = skip_reason(change)
    if reason:
        return "Skipped", reason
    try:
        problem = Problem.prepare(schema, read_sql(repo, change.old_oid), read_sql(repo, change.new_oid))
        result = search_offline(problem, attempts=attempts, directory=directory)
    except (ValueError, sqlite3.Error) as exc:
        return "Error", indent(str(exc), "    ")
    if result.outputs is None:
        return "No witness", f"No counterexample found after {counted(result.attempts, 'fixture')}."

    manifest = result.bundle / "counterexample.json"
    rows = json.loads(manifest.read_text(encoding="utf-8"))["rows"]
    detail = [
        f"Fixture {result.attempts} produced different results.",
        indent(json.dumps(rows, ensure_ascii=True), "    "),
        indent(result.outputs.display(), "    "),
        f"[Fixture and queries]({result.bundle.name}/{manifest.name}) · "
        f"[Standalone replay]({result.bundle.name}/replay.py)",
    ]
    return "Difference", "\n\n".join(detail)


def branch_commits(base_ref, head_ref):
    repo = os.fsdecode(git(None, "rev-parse", "--show-toplevel").removesuffix(b"\n"))
    head = commit_id(repo, head_ref)
    base_tip = commit_id(repo, base_ref)
    try:
        base = git(repo, "merge-base", base_tip, head).decode().strip()
    except InputError as exc:
        raise InputError(f"no merge base available locally for {base_ref!r} and {head_ref!r}") from exc
    return repo, base, head


def branch_inputs(base_ref, head_ref, schema_path):
    path = PurePosixPath(schema_path)
    if path.is_absolute() or ".." in path.parts or not path.name:
        raise InputError("--schema must name a path relative to the repository root")
    repo, base, head = branch_commits(base_ref, head_ref)
    schema = schema_at_head(repo, head, str(path))
    return repo, base, head, schema, changed_queries(repo, base, head, str(path))


def review_branch(base_ref, head_ref, schema_path, attempts, directory):
    if not 1 <= attempts <= MAX_FIXTURES:
        raise InputError(f"--attempts must be between 1 and {MAX_FIXTURES}")
    repo, base, head, schema, changes = branch_inputs(base_ref, head_ref, schema_path)

    if not directory.name:
        directory = directory / "sql-review"
    directory.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=directory.parent) as scratch:
        stage = Path(scratch) / "review"
        stage.mkdir()
        sections = []
        files = []
        counts = Counter()
        for i, change in enumerate(changes, start=1):
            status, detail = compare(repo, change, schema, attempts, stage / f"query-{i}")
            counts[status] += 1
            label = code_label(change.new_path)
            if change.old_path != change.new_path:
                label = f"{code_label(change.old_path)} → {label}"
            sections.append(f"## {status} · {label}\n\n{detail}")
            files.append(f"{status}  {change.new_path!r}")

        summary = (f"{counted(counts['Difference'], 'difference')}, {counts['No witness']} without a witness, "
                   f"{counts['Skipped']} skipped, {counted(counts['Error'], 'error')}.")
        report = [
            "# SQL change review",
            f"A is the merge base with {code_label(base_ref)} at {code_label(base)}. "
            f"B is {code_label(head_ref)} at {code_label(head)}.",
            f"Both queries use {code_label(str(PurePosixPath(schema_path)))} from the head commit. "
            f"The offline search tries up to {counted(attempts, 'fixture')} per pair.",
            summary,
            *(sections or ["No changed SQL queries."]),
        ]
        (stage / "review.md").write_text("\n\n".join(report) + "\n", encoding="utf-8")
        dest = publish_directory(stage, directory)
    code = 2 if counts["Error"] else int(counts["Difference"] > 0)
    return code, "\n".join([*files, summary]), dest / "review.md"
