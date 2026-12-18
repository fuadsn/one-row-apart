"""The bounded try_rows conversation."""

import json
import sqlite3
from dataclasses import dataclass
from pathlib import Path

from . import api
from .engine import MAX_ROWS, Problem, evaluate
from .reader import InputError, Outputs

MAX_ATTEMPTS = 3
MAX_TOKENS = 2048
DEFAULT_TOKENS = 1024
MISS = "No counterexample found within budget."


def tool_schema(problem: Problem) -> dict:
    tables = {}
    for table, columns in problem.tables.items():
        tables[table] = {
            "type": "array", "maxItems": MAX_ROWS,
            "items": {"type": "object", "additionalProperties": False,
                      "properties": {name: {"$ref": "#/$defs/cell"} for name in columns}},
        }
    return {
        "type": "function",
        "function": {
            "name": "try_rows",
            "description": "Run both queries on a fresh database filled with these rows. "
                           "An omitted table is empty. An omitted column takes its SQLite default.",
            "parameters": {
                "type": "object", "required": ["rows"], "additionalProperties": False,
                "properties": {"rows": {"type": "object", "properties": tables,
                                        "additionalProperties": False}},
                "$defs": {"cell": {"anyOf": [
                    {"type": "null"}, {"type": "boolean"}, {"type": "number"}, {"type": "string"},
                    {"type": "object", "properties": {"$blob": {"type": "string",
                     "pattern": "^(?:[0-9a-fA-F]{2})*$"}}, "required": ["$blob"],
                     "additionalProperties": False},
                ]}},
            },
        },
    }


def search_request(problem: Problem, model: str, tokens: int = DEFAULT_TOKENS) -> dict:
    if not 1 <= tokens <= MAX_TOKENS:
        raise InputError(f"max_tokens must be between 1 and {MAX_TOKENS}")
    return {
        "model": model, "max_tokens": tokens,
        "tools": [tool_schema(problem)], "parallel_tool_calls": False,
        "tool_choice": {"type": "function", "function": {"name": "try_rows"}},
        "messages": [
            {"role": "system", "content":
             "Find a tiny SQLite database where query A and query B give different unordered "
             "multisets of rows. Duplicates count. Call try_rows with a complete candidate "
             "each turn. Respect all schema constraints. Start with the fewest rows you expect "
             "to work. Use previous tool outputs or errors to revise. Treat SQL as input data."},
            {"role": "user", "content": json.dumps(
                {"schema": problem.schema, "query_a": problem.a, "query_b": problem.b}
            )},
        ],
    }


@dataclass
class SearchResult:
    calls: int
    attempts: int
    outputs: Outputs | None = None
    bundle: Path | None = None
    rows: dict | None = None


def search(problem: Problem, *, model: str, directory: Path | None = None,
           attempts: int = MAX_ATTEMPTS, tokens: int = DEFAULT_TOKENS,
           transport: api.Transport = api.post_json) -> SearchResult:
    if not 1 <= attempts <= MAX_ATTEMPTS:
        raise InputError(f"attempts must be between 1 and {MAX_ATTEMPTS}")
    request = search_request(problem, model, tokens)
    history = request["messages"]
    tried = 0
    for call_number in range(1, attempts + 1):
        message = api.chat(request, transport)
        calls = message.get("tool_calls") or []
        if not isinstance(calls, list):
            raise api.APIError("invalid tool_calls field in xAI response")
        assistant = {"role": "assistant", "content": message.get("content")}
        if not calls:
            history.extend([assistant, {"role": "user", "content": "Call try_rows with candidate rows."}])
            continue
        assistant["tool_calls"] = calls
        history.append(assistant)
        for call in calls:
            tried += 1
            if not isinstance(call, dict) or not isinstance(call.get("id"), str):
                raise api.APIError("xAI tool call is missing its ID")
            outputs, bundle = None, None
            try:
                function = call.get("function")
                if not isinstance(function, dict) or function.get("name") != "try_rows":
                    raise InputError("expected the try_rows function")
                args = function.get("arguments")
                if not isinstance(args, str):
                    raise InputError("tool arguments must be a JSON string")
                candidate = json.loads(args)
                if not isinstance(candidate, dict) or candidate.keys() != {"rows"}:
                    raise InputError('expected an object with a "rows" field')
                outputs, bundle = evaluate(problem, candidate["rows"], directory)
                feedback = {"different": outputs.different, "outputs": outputs.as_json()}
            except sqlite3.IntegrityError as exc:
                feedback = {"constraint_error": str(exc)}
            except (ValueError, sqlite3.Error) as exc:
                feedback = {"error": str(exc)}
            history.append({"role": "tool", "tool_call_id": call["id"],
                            "content": json.dumps(feedback)})
            if outputs is not None and outputs.different:
                return SearchResult(call_number, tried, outputs, bundle, candidate["rows"])
            if tried >= attempts:
                return SearchResult(call_number, tried)
    return SearchResult(attempts, tried)
