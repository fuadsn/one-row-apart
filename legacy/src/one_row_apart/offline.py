"""A bounded, deterministic fixture search for one or two SQLite tables."""

import json
import sqlite3
from itertools import islice, product
from pathlib import Path

from .engine import Problem, database, evaluate, identifier, writable_columns
from .reader import InputError, statements
from .search import SearchResult

MAX_FIXTURES = 64


def sample_values(problem: Problem):
    """Pair a few integer and quoted text literals in query order, then try common values."""
    numbers, words = [], []
    for sql in (problem.a, problem.b):
        for _, tokens in statements(sql):
            for i, token in enumerate(tokens):
                if token.startswith("'") and len(token) <= 128 and len(words) < 4:
                    word = token[1:-1].replace("''", "'")
                    if word not in words:
                        words.append(word)
                elif token.isascii() and token.isdecimal() and len(token) <= 19 and len(numbers) < 4:
                    number = int(token)
                    if i and tokens[i - 1] == "-":
                        number = -number
                    if -(2**63) <= number < 2**63 and number not in numbers:
                        numbers.append(number)
    yield 1, None
    yield from product(numbers or [1], words or [None])
    yield 0, ""
    yield -1, None


def sample_cell(declared_type, number, word, alternate):
    kind = declared_type.upper()
    if alternate:
        number += 1 if number < 2**63 - 1 else -1
    if "INT" in kind:
        return number
    if any(t in kind for t in ("CHAR", "CLOB", "TEXT")) or (kind in ("", "ANY") and word is not None):
        text = "x" if word is None else word
        return text + "2" if alternate else text
    if "BLOB" in kind:
        return {"$blob": "02" if alternate else "01"}
    return number


def records(columns, number, word, *, with_nulls=False):
    first, repeated, distinct = {}, {}, {}
    for _, name, declared, required, default, primary_key, _ in columns:
        if with_nulls and required and default is not None:
            continue  # let SQLite supply the declared default
        first[name] = (None if with_nulls and not (required or primary_key)
                       else sample_cell(declared, number, word, False))
        distinct[name] = sample_cell(declared, number, word, True)
        # Repeated non-key values expose multiplicity even with a declared primary key.
        repeated[name] = distinct[name] if primary_key else first[name]
    return first, repeated, distinct


def composite_keys(db, tables):
    """Read the columns of compound PRIMARY KEY and UNIQUE indexes we can populate."""
    for table, writable in tables.items():
        indexes = db.execute(f"PRAGMA main.index_list({identifier(table)})")
        for _, index, unique, _, _ in indexes:
            if not unique:
                continue
            info = db.execute(f"PRAGMA main.index_info({identifier(index)})")
            parts = tuple(name for _, _, name in info)
            if len(parts) > 1 and all(name in writable for name in parts):
                yield table, parts


def layouts(records_by_table, keys=()):
    singles = {table: [first] for table, (first, _, _) in records_by_table.items()}
    for table, rows in singles.items():
        yield {table: rows}
    if len(singles) == 2:
        yield singles
    for table, (first, repeated, distinct) in records_by_table.items():
        yield {table: [first, repeated]}
        yield {table: [first, distinct]}
        if len(singles) == 2:
            yield {**singles, table: [first, repeated]}
            yield {**singles, table: [distinct]}

    for table, key in keys:
        first, repeated, distinct = records_by_table[table]
        shared = {name: first[name] for name in key}
        # Try matching payloads first, then change them for independent UNIQUE constraints.
        for base in (repeated, distinct):
            for name in key:
                second = {**base, **shared, name: distinct[name]}
                pair = {table: [first, second]}
                yield pair
                if len(singles) == 2:
                    yield {**singles, **pair}


def candidates(problem: Problem):
    yield {}
    with database(problem.schema) as db:
        columns = {table: writable_columns(db, table) for table in problem.tables}
        keys = list(composite_keys(db, problem.tables))
    yield from layouts({table: ({}, {}, {}) for table in columns})
    yield from layouts({table: records(cols, 1, None, with_nulls=True)
                        for table, cols in columns.items()})
    for number, word in sample_values(problem):
        yield from layouts({table: records(cols, number, word) for table, cols in columns.items()}, keys)


def unique_candidates(problem: Problem):
    seen = set()
    for rows in candidates(problem):
        key = json.dumps(rows)
        if key not in seen:
            seen.add(key)
            yield rows


def search_offline(problem: Problem, *, attempts: int = MAX_FIXTURES,
                   directory: Path | None = None) -> SearchResult:
    if not 1 <= attempts <= MAX_FIXTURES:
        raise InputError(f"offline attempts must be between 1 and {MAX_FIXTURES}")
    tried = 0
    for tried, rows in enumerate(islice(unique_candidates(problem), attempts), start=1):
        try:
            outputs, bundle = evaluate(problem, rows, directory)
        except (InputError, sqlite3.Error):
            continue  # a constraint, query error or output limit can reject this fixture
        if outputs.different:
            return SearchResult(0, tried, outputs, bundle, rows)
    return SearchResult(0, tried)
