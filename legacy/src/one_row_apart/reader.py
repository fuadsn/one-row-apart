"""Read-only SQLite execution and replay. Shipped in each bundle as replay.py."""

from __future__ import annotations

import json
import math
import re
import sqlite3
import sys
import time
from collections import Counter
from contextlib import closing
from dataclasses import dataclass, field
from pathlib import Path

SQL_BYTES = 32_768
RESULT_ROWS = 1_000
RESULT_BYTES = 32_768
VM_STEPS = 250_000
SECONDS = 1.0


class InputError(ValueError):
    """The input cannot be evaluated within the supported SQLite subset."""


# Keep quoted strings and identifiers intact when locating statement boundaries.
# SQLite itself parses the resulting statement and authorizes every operation.
_TOKENS = re.compile(
    r"""--[^\n]*|/\*.*?(?:\*/|\Z)|\s+|'(?:''|[^'])*'|"(?:""|[^"])*"|"""
    r"""`(?:``|[^`])*`|\[[^\]]*\]|[\w$]+|.""",
    re.DOTALL,
)


def statements(sql: str) -> list[tuple[str, list[str]]]:
    if not isinstance(sql, str) or "\0" in sql or len(sql.encode()) > SQL_BYTES:
        raise InputError(f"SQL must be text of at most {SQL_BYTES} bytes without NUL")
    result = []
    tokens: list[str] = []
    start = 0
    for match in _TOKENS.finditer(sql):
        token = match[0]
        if token.isspace() or token.startswith(("--", "/*")):
            continue
        if token == ";":
            if tokens:
                result.append((sql[start:match.start()], tokens))
                tokens = []
            start = match.end()
        else:
            tokens.append(token)
    if tokens:
        result.append((sql[start:], tokens))
    return result


def require_select(sql: str) -> None:
    parts = statements(sql)
    if len(parts) != 1:
        raise InputError("expected one SELECT statement per query")
    _, tokens = parts[0]
    if tokens[0].upper() == "SELECT":
        return
    if tokens[0].upper() == "WITH":
        depth = 0
        for token in tokens[1:]:
            if token == "(":
                depth += 1
            elif token == ")":
                depth -= 1
            elif depth == 0 and token.upper() in {
                "SELECT", "INSERT", "UPDATE", "DELETE", "REPLACE", "VALUES"
            }:
                if token.upper() == "SELECT":
                    return
                break
    raise InputError("expected a read-only SELECT or WITH … SELECT")


def limit_connection(db: sqlite3.Connection) -> None:
    db.setlimit(sqlite3.SQLITE_LIMIT_ATTACHED, 0)
    db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 256 * 1024)
    db.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH, SQL_BYTES + 16)  # room for EXPLAIN
    db.setlimit(sqlite3.SQLITE_LIMIT_COLUMN, 128)
    db.execute("PRAGMA trusted_schema = OFF")
    db.execute("PRAGMA temp_store = MEMORY")
    reset_timer(db)


def reset_timer(db: sqlite3.Connection) -> None:
    deadline = time.monotonic() + SECONDS
    steps = 0

    def interrupted() -> bool:
        nonlocal steps
        steps += 1_000
        return steps >= VM_STEPS or time.monotonic() >= deadline

    db.set_progress_handler(interrupted, 1_000)


def ordinary_tables(db: sqlite3.Connection) -> list[str]:
    return [name for (name,) in db.execute(
        "SELECT name FROM main.sqlite_master WHERE type = 'table' "
        "AND sql LIKE 'CREATE TABLE %' AND name NOT GLOB 'sqlite_*' ORDER BY name"
    )]


def safe_functions(db: sqlite3.Connection) -> set[str]:
    # SQLite marks pure scalar functions DETERMINISTIC and safe built-ins INNOCUOUS.
    # Built-in aggregates/windows also require deterministic inputs and ordering.
    clock_functions = {"date", "time", "datetime", "julianday", "unixepoch", "strftime",
                       "timediff"}
    return {
        name for name, builtin, kind, _, _, flags in db.execute("PRAGMA function_list")
        if builtin and flags & 0x200000 and (flags & 0x800 or kind in {"a", "w"})
        and name not in clock_functions and not name.startswith("sqlite_")
    }


def read_authorizer(tables, functions):
    def authorize(action, first, second, database, source):
        if action in (sqlite3.SQLITE_SELECT, sqlite3.SQLITE_RECURSIVE):
            return sqlite3.SQLITE_OK
        if action == sqlite3.SQLITE_READ and database in (None, "main") and first in tables:
            return sqlite3.SQLITE_OK
        if action == sqlite3.SQLITE_FUNCTION and second in functions:
            return sqlite3.SQLITE_OK
        return sqlite3.SQLITE_DENY

    return authorize


def json_value(value):
    if isinstance(value, bytes):
        return {"$blob": value.hex()}
    if isinstance(value, float) and math.isinf(value):
        return {"$real": "+inf" if value > 0 else "-inf"}
    return value


def json_row(row):
    return [json_value(value) for value in row]


@dataclass
class Outputs:
    a: list[tuple]
    b: list[tuple]
    columns_a: tuple[str, ...] = field(default=(), compare=False)
    columns_b: tuple[str, ...] = field(default=(), compare=False)

    @property
    def different(self) -> bool:
        return Counter(self.a) != Counter(self.b)

    def as_json(self) -> dict:
        return {"a": [json_row(row) for row in self.a], "b": [json_row(row) for row in self.b]}

    def differences(self) -> tuple[Counter, Counter]:
        a, b = Counter(self.a), Counter(self.b)
        return a - b, b - a

    def display(self, labels=("A only", "B only")) -> str:
        lines = []
        for label, extra in zip(labels, self.differences()):
            for row, count in extra.items():
                lines.append(f"{label} ({count}x)  {json.dumps(json_row(row))}")
        return "\n".join(lines) if lines else "The result multisets match."


def query_results(db: sqlite3.Connection, queries, *, explain=False):
    tables, functions = ordinary_tables(db), safe_functions(db)
    db.execute("PRAGMA query_only = ON")
    db.set_authorizer(read_authorizer(tables, functions))
    outputs = []
    try:
        for sql in queries:
            require_select(sql)
            reset_timer(db)
            if explain:
                db.execute("EXPLAIN " + sql).close()  # compile without evaluating rows
                outputs.append(([], ()))
                continue
            rows = []
            size = 0
            cursor = db.execute(sql)
            columns = tuple(column[0] for column in cursor.description)
            for row in cursor:
                size += len(json.dumps(json_row(row))) + 2
                if len(rows) >= RESULT_ROWS or size > RESULT_BYTES:
                    raise InputError("query output exceeds the row or byte limit")
                rows.append(row)
            outputs.append((rows, columns))
    finally:
        db.set_authorizer(None)
    return outputs


def query_pair(db: sqlite3.Connection, a: str, b: str, *, explain=False) -> Outputs:
    (first, names_a), (second, names_b) = query_results(db, (a, b), explain=explain)
    return Outputs(first, second, names_a, names_b)


def replay(directory: Path) -> Outputs:
    manifest = json.loads((directory / "counterexample.json").read_text(encoding="utf-8"))
    queries = manifest.get("queries") if isinstance(manifest, dict) else None
    if not isinstance(queries, dict) or not {"a", "b"} <= queries.keys():
        raise InputError("counterexample.json must contain queries.a and queries.b")
    uri = (directory / "counterexample.sqlite").resolve().as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        limit_connection(db)
        return query_pair(db, queries["a"], queries["b"])


if __name__ == "__main__":
    try:
        result = replay(Path(__file__).resolve().parent)
        print(result.display())
        sys.exit(0 if result.different else 1)
    except (OSError, ValueError, sqlite3.Error) as exc:
        print(f"replay: {exc}", file=sys.stderr)
        sys.exit(2)
