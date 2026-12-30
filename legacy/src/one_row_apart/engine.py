"""Prepare schemas and evaluate each proposed dataset on a fresh connection."""

from __future__ import annotations

import errno
import json
import math
import re
import shutil
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from . import reader
from .reader import InputError, Outputs

MAX_ROWS = 20


def identifier(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


@contextmanager
def database(schema: str):
    with closing(sqlite3.connect(":memory:", cached_statements=0)) as db:
        reader.limit_connection(db)
        db.execute("PRAGMA foreign_keys = ON")
        functions = reader.safe_functions(db)

        def authorize_ddl(action, first, second, db_name, source):
            if action == sqlite3.SQLITE_FUNCTION and second in functions:
                return sqlite3.SQLITE_OK
            if db_name == "main":
                if action in (sqlite3.SQLITE_CREATE_TABLE, sqlite3.SQLITE_CREATE_INDEX,
                              sqlite3.SQLITE_READ, sqlite3.SQLITE_REINDEX):
                    return sqlite3.SQLITE_OK
                if action in (sqlite3.SQLITE_INSERT, sqlite3.SQLITE_UPDATE) and first == "sqlite_master":
                    return sqlite3.SQLITE_OK
            return sqlite3.SQLITE_DENY

        db.set_authorizer(authorize_ddl)
        for sql, tokens in reader.statements(schema):
            prefix = [token.upper() for token in tokens[:3]]
            if prefix[:2] not in (["CREATE", "TABLE"], ["CREATE", "INDEX"]) and prefix != [
                "CREATE", "UNIQUE", "INDEX"
            ]:
                raise InputError("schema accepts only CREATE TABLE and CREATE [UNIQUE] INDEX")
            db.execute(sql)
        db.set_authorizer(None)
        names = reader.ordinary_tables(db)
        if not 1 <= len(names) <= 2:
            raise InputError("schema must declare one or two ordinary tables")
        yield db


def writable_columns(db: sqlite3.Connection, table: str) -> list[tuple]:
    return [column for column in db.execute(f"PRAGMA main.table_xinfo({identifier(table)})")
            if column[6] == 0]  # omit generated columns from INSERTs


def table_columns(db):
    return {name: tuple(column[1] for column in writable_columns(db, name))
            for name in reader.ordinary_tables(db)}


@dataclass
class Problem:
    schema: str
    a: str
    b: str
    tables: dict[str, tuple[str, ...]]

    @classmethod
    def prepare(cls, schema: str, a: str, b: str) -> Problem:
        with database(schema) as db:
            tables = table_columns(db)
            reader.query_pair(db, a, b, explain=True)
        return cls(schema, a, b, tables)


def cell(value):
    if value is None or isinstance(value, str):
        return value
    if isinstance(value, int) and -(2**63) <= value < 2**63:
        return value
    if isinstance(value, float) and math.isfinite(value):
        return value
    if isinstance(value, dict) and value.keys() == {"$blob"}:
        hex_value = value["$blob"]
        if isinstance(hex_value, str) and re.fullmatch(r"(?:[0-9a-fA-F]{2})*", hex_value):
            return bytes.fromhex(hex_value)
    raise InputError("cell must be null, text, a finite SQLite number, boolean or a hex $blob")


def populate(db: sqlite3.Connection, tables: dict, rows: dict) -> None:
    if not isinstance(rows, dict) or rows.keys() - tables.keys():
        raise InputError("rows must be an object keyed by declared table names")
    functions = reader.safe_functions(db)
    allow_read = reader.read_authorizer(tables, functions)

    def authorize_insert(action, first, second, db_name, source):
        if action == sqlite3.SQLITE_TRANSACTION:
            return sqlite3.SQLITE_OK
        if action == sqlite3.SQLITE_INSERT and db_name == "main" and first in tables:
            return sqlite3.SQLITE_OK
        return allow_read(action, first, second, db_name, source)

    # Validate foreign keys at commit so either table can appear first in the JSON.
    db.execute("PRAGMA defer_foreign_keys = ON")
    db.set_authorizer(authorize_insert)
    reader.reset_timer(db)
    try:
        with db:
            for table, records in rows.items():
                if not isinstance(records, list) or len(records) > MAX_ROWS:
                    raise InputError(f"{table} must be an array of at most {MAX_ROWS} rows")
                for record in records:
                    if not isinstance(record, dict) or record.keys() - set(tables[table]):
                        raise InputError(f"each {table} row must use its declared writable columns")
                    insert = f"INSERT OR ABORT INTO {identifier(table)}"
                    if record:
                        columns = ", ".join(map(identifier, record))
                        placeholders = ", ".join("?" for _ in record)
                        db.execute(f"{insert} ({columns}) VALUES ({placeholders})",
                                   tuple(map(cell, record.values())))
                    else:
                        db.execute(f"{insert} DEFAULT VALUES")
    finally:
        db.set_authorizer(None)


def publish_directory(stage: Path, directory: Path) -> Path:
    """Move a complete artifact into place, numbering siblings on collision."""
    index = 1
    while True:
        dest = directory if index == 1 else directory.with_name(f"{directory.name}-{index}")
        try:
            stage.rename(dest)
            return dest
        except OSError as exc:
            if exc.errno not in (errno.EEXIST, errno.ENOTEMPTY, errno.ENOTDIR):
                raise
            index += 1


def save_bundle(directory: Path, db: sqlite3.Connection, manifest: dict) -> Path:
    if not directory.name:
        directory = directory / "counterexample"
    directory.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=directory.parent) as scratch:
        stage = Path(scratch) / "bundle"
        stage.mkdir()
        try:
            with closing(sqlite3.connect(stage / "counterexample.sqlite")) as target:
                db.backup(target)
        except sqlite3.Error as exc:
            raise OSError(f"could not save the counterexample database: {exc}") from exc
        (stage / "counterexample.json").write_text(
            json.dumps(manifest, indent=2, allow_nan=False) + "\n", encoding="utf-8"
        )
        # The standalone Python runner is the same code used by the installed CLI.
        shutil.copyfile(reader.__file__, stage / "replay.py")
        script = stage / "replay.sh"
        script.write_text('#!/bin/sh\nexec python3 "$(dirname "$0")/replay.py"\n', encoding="utf-8")
        script.chmod(0o755)
        return publish_directory(stage, directory)


def evaluate(problem: Problem, rows: dict, directory: Path | None = None) -> tuple[Outputs, Path | None]:
    with database(problem.schema) as db:
        populate(db, problem.tables, rows)
        outputs = reader.query_pair(db, problem.a, problem.b)
        bundle = None
        if directory is not None and outputs.different:
            bundle = save_bundle(directory, db, {
                "schema": problem.schema, "queries": {"a": problem.a, "b": problem.b},
                "rows": {name: rows.get(name, []) for name in problem.tables},
                "outputs": outputs.as_json(),
            })
        return outputs, bundle
