"""Load review desks and evaluate browser edits against disposable SQLite databases."""

import json
import sqlite3
from collections import Counter

from .engine import MAX_ROWS, Problem, database, evaluate, table_columns
from .examples import DEMO_CASE, DEMO_ROWS, case_files
from .offline import search_offline
from .reader import InputError, json_value
from .review import branch_inputs, read_sql, skip_reason


def cell_text(value):
    # Transport literals as text so a JavaScript Number never rounds a 64-bit SQLite key.
    return json.dumps(json_value(value), ensure_ascii=False, allow_nan=False)


def editable_cells(rows):
    return {table: [{col: cell_text(value) for col, value in row.items()} for row in records]
            for table, records in rows.items()}


def checked_cells(cells):
    """Validate the editor's shape while preserving incomplete literals for handoff."""
    if not isinstance(cells, dict):
        raise InputError("The fixture must contain tables and their rows.")
    for table, records in cells.items():
        if not isinstance(records, list):
            raise InputError(f"Expected a list of rows for {table}.")
        if len(records) > MAX_ROWS:
            raise InputError(f"{table} must be an array of at most {MAX_ROWS} rows")
        for index, record in enumerate(records, 1):
            if not isinstance(record, dict):
                raise InputError(f"Expected cells for {table} row {index}.")
            if not all(isinstance(text, str) for text in record.values()):
                raise InputError("Fixture cells must contain JSON literals as text.")
    return cells


def fixture_rows(cells):
    rows = {}
    for table, records in checked_cells(cells).items():
        rows[table] = []
        for index, record in enumerate(records, 1):
            row = {}
            for column, text in record.items():
                if text.strip():
                    try:
                        row[column] = json.loads(text)
                    except ValueError as exc:
                        raise InputError(f"{table}, row {index}, {column}: enter a JSON value "
                                         'such as 1, "Ada" or null.') from exc
            rows[table].append(row)
    return rows


def draft_columns(schema):
    """Keep the fixture editable when the current query or a literal cannot run."""
    try:
        with database(schema) as db:
            return table_columns(db)
    except (ValueError, sqlite3.Error):
        return {}


def load_workspace(base=None, head=None, schema_path=None):
    if base is None and head is None and schema_path is None:
        items = []
        paths = (p for p in case_files().iterdir() if p.name.endswith(".json"))
        for path in sorted(paths, key=lambda p: (p.name != DEMO_CASE + ".json", p.name)):
            data = json.loads(path.read_text(encoding="utf-8"))
            item = {"title": data["title"], "schema": data["schema"], **data["queries"]}
            if path.name == DEMO_CASE + ".json":
                item["cells"] = editable_cells(DEMO_ROWS)
            items.append(item)
        return {"name": "Example library", "items": items}

    if not base or not schema_path:
        raise InputError("Open a branch with --base REF and --schema PATH together.")
    head = head or "HEAD"
    repo, ancestor, tip, schema, changes = branch_inputs(base, head, schema_path)
    items = []
    for change in changes:
        item = {"title": change.new_path, "path": change.new_path, "old_path": change.old_path}
        reason = skip_reason(change)
        if reason:
            item.update(status="Skipped", detail=reason)
        else:
            try:
                item.update(schema=schema, a=read_sql(repo, change.old_oid), b=read_sql(repo, change.new_oid))
            except ValueError as exc:
                item.update(status="Error", detail=str(exc))
        items.append(item)
    return {"name": "Branch review", "base": base, "head": head, "ancestor": ancestor,
            "tip": tip, "schema_path": schema_path, "items": items}


def minimize(problem, rows, outputs):
    """Reach a fixture where no single valid row deletion keeps the queries different."""
    if not outputs.different:
        raise InputError("Minimizing requires a fixture that produces a difference.")
    removed = 0
    while True:
        before = removed
        for table in rows:
            for index in reversed(range(len(rows[table]))):
                trial = {**rows, table: rows[table][:index] + rows[table][index + 1:]}
                try:
                    result, _ = evaluate(problem, trial)
                except (InputError, sqlite3.Error):
                    continue
                if result.different:
                    rows, outputs = trial, result
                    removed += 1
        # A child removed late in a pass may have freed a parent visited earlier.
        if removed == before:
            return rows, outputs, removed


def counted_rows(counter):
    rows = [{"values": [cell_text(value) for value in row], "count": count}
            for row, count in counter.items()]
    # Review rooms compare these multisets across runs, independent of SQLite's row order.
    return sorted(rows, key=lambda row: row["values"])


def evidence(outputs):
    extra_a, extra_b = outputs.differences()

    def side(names, rows, extra):
        return {"columns": list(names), "total": len(rows), "all": counted_rows(Counter(rows)),
                "only": counted_rows(extra)}

    return {"different": bool(extra_a or extra_b),
            "a": side(outputs.columns_a, outputs.a, extra_a),
            "b": side(outputs.columns_b, outputs.b, extra_b)}


def prepare_draft(data):
    if not isinstance(data, dict) or not all(isinstance(data.get(key), str) for key in ("schema", "a", "b")):
        raise InputError("Supply a schema, a baseline query and a proposed query.")
    return Problem.prepare(data["schema"], data["a"], data["b"])


def compare_draft(action, problem, data):
    reply = {"tables": problem.tables}
    if action == "find":
        result = search_offline(problem)
        reply["attempts"] = result.attempts
        if result.outputs is None:
            return reply
        rows, outputs = result.rows, result.outputs
    else:
        rows = fixture_rows(data.get("cells"))
        outputs, _ = evaluate(problem, rows)
        if action == "minimize":
            rows, outputs, reply["removed"] = minimize(problem, rows, outputs)
    reply.update(evidence=evidence(outputs), cells=editable_cells(rows))
    return reply
