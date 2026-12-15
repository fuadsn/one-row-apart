"""Command-line entry points for search, offline replay and the fixed benchmark."""

import argparse
import json
import sqlite3
import sys
from importlib.resources import files
from pathlib import Path

from . import api
from .engine import Problem, evaluate
from .reader import InputError, replay
from .search import DEFAULT_TOKENS, MAX_ATTEMPTS, MAX_TOKENS, MISS, search, search_request

DEMO_CASE = "left_join_count"
DEMO_ROWS = {"customers": [{"id": 1, "name": "Ada"}], "orders": []}


def case_files():
    try:
        return files("one_row_apart.cases")
    except ModuleNotFoundError:  # unpackaged src checkout
        return Path(__file__).resolve().parents[2] / "cases"


def load_case(path) -> Problem:
    data = json.loads(path.read_text(encoding="utf-8"))
    return Problem.prepare(data["schema"], data["queries"]["a"], data["queries"]["b"])


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(prog="one-row-apart", description=__doc__)
    commands = root.add_subparsers(dest="command", required=True)
    find = commands.add_parser("find", help="search for a counterexample with Grok")
    find.add_argument("--schema", type=Path, help="SQLite DDL file")
    find.add_argument("--query-a", "--a", type=Path, help="first SELECT file")
    find.add_argument("--query-b", "--b", type=Path, help="second SELECT file")
    find.add_argument("--out", type=Path, default=Path("counterexample"), help="bundle directory")
    demo = commands.add_parser("demo", help="run the one-customer example offline")
    demo.add_argument("--out", type=Path, default=Path("counterexample"))
    playback = commands.add_parser("replay", help="rerun a saved database and display its diff")
    playback.add_argument("directory", type=Path)
    bench = commands.add_parser("bench", help="search each of the six known differences")
    bench.add_argument("--out", type=Path, default=Path("bench-results"))
    for command in (find, bench):
        command.add_argument("--dry-run", action="store_true", help="print request JSON offline")
        command.add_argument("--model", default=api.model_name(), help="override ONE_ROW_APART_MODEL")
        command.add_argument("--attempts", type=int, choices=range(1, MAX_ATTEMPTS + 1),
                             default=MAX_ATTEMPTS, help="call and candidate cap per query pair")
        command.add_argument("--max-tokens", type=int, default=DEFAULT_TOKENS,
                             help=f"max_tokens per API call (1–{MAX_TOKENS})")
    return root


def main(argv=None, *, transport: api.Transport = api.post_json) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if args and args[0].startswith("-") and args[0] not in {"-h", "--help"}:
        args.insert(0, "find")
    opts = parser().parse_args(args)
    try:
        if opts.command == "replay":
            outputs = replay(opts.directory)
            print(outputs.display())
            return 0 if outputs.different else 1
        if opts.command == "demo":
            problem = load_case(case_files().joinpath(DEMO_CASE + ".json"))
            outputs, path = evaluate(problem, DEMO_ROWS, opts.out)
            print(f"One customer, zero orders.\n{outputs.display()}\nSaved {path}")
            return 0
        if opts.command == "bench":
            paths = sorted((p for p in case_files().iterdir() if p.name.endswith(".json")),
                           key=lambda p: p.name)
            caught = 0
            requests = {}
            for path in paths:
                name = path.name.removesuffix(".json")
                problem = load_case(path)
                if opts.dry_run:
                    requests[name] = search_request(problem, opts.model, opts.max_tokens)
                    continue
                result = search(problem, model=opts.model, attempts=opts.attempts,
                                tokens=opts.max_tokens, directory=opts.out / name, transport=transport)
                if result.outputs is not None:
                    caught += 1
                    print(f"{name}  CAUGHT  {result.bundle}")
                else:
                    print(f"{name}  MISSED  {MISS}")
            print(json.dumps(requests, indent=2) if opts.dry_run else f"Caught {caught}/{len(paths)} cases.")
            return 0

        paths = (opts.schema, opts.query_a, opts.query_b)
        if all(path is None for path in paths) and opts.dry_run:
            problem = load_case(case_files().joinpath(DEMO_CASE + ".json"))
        elif all(path is not None for path in paths):
            problem = Problem.prepare(*(path.read_text(encoding="utf-8") for path in paths))
        else:
            raise InputError("supply --schema, --query-a and --query-b together")
        if opts.dry_run:
            print(json.dumps(search_request(problem, opts.model, opts.max_tokens), indent=2))
            return 0
        result = search(problem, model=opts.model, attempts=opts.attempts,
                        tokens=opts.max_tokens, directory=opts.out, transport=transport)
        if result.outputs is None:
            print(MISS)
            return 1
        print(f"Counterexample found on attempt {result.attempts}.\n"
              f"{result.outputs.display()}\nSaved {result.bundle}")
        return 0
    except (api.APIError, OSError, ValueError, sqlite3.Error) as exc:
        print(f"one-row-apart: {exc}", file=sys.stderr)
        return 2
