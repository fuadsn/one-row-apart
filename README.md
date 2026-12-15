# One Row Apart

Give Grok two SQLite queries and a schema. It proposes a tiny database where the queries might disagree.
SQLite checks the rows locally and saves any difference so a reviewer can replay it offline.

A SQL refactor can pass a test suite simply because the fixtures lack one customer with zero orders. A replayable counterexample gives both authors of a review a specific row to discuss.

## Install

Use Python 3.11 or newer. From this directory, run

```sh
pip install -e .
```

To install from GitHub in an isolated environment, run

```sh
pipx install 'git+https://github.com/fuadsn/one-row-apart.git'
```

## Demo

Customer 1 has no orders. A `LEFT JOIN` still produces one joined row. Its order ID is NULL, so `COUNT(o.id)` gives zero and `COUNT(*)` gives one. The demo supplies the rows and works offline.

**Example output (illustrative until a real run is recorded)**

```text
$ one-row-apart demo --out counterexample
One customer, zero orders.
A only (1x)  [1, 0]
B only (1x)  [1, 1]
Saved counterexample

$ one-row-apart replay counterexample
A only (1x)  [1, 0]
B only (1x)  [1, 1]
```

Send the whole bundle to a reviewer. From any directory, they can run `python3 path/to/counterexample/replay.py` with Python 3.11+ alone, or use the included `replay.sh` wrapper. The script opens the saved database read-only and shows the rows whose counts differ. The JSON manifest includes the DDL, both queries, the proposed rows and both full outputs.

## Usage

With `XAI_API_KEY` set in your environment, search a query pair from three SQL files.

```sh
case_dir=examples/left_join_count
one-row-apart find --schema "$case_dir/schema.sql" \
  --query-a "$case_dir/a.sql" --query-b "$case_dir/b.sql" --out counterexample
```

Add `--dry-run` to print the exact initial request and its tool schema offline. Run `one-row-apart --dry-run` on its own to preview the demo request. Set `ONE_ROW_APART_MODEL` or pass `--model` to choose a model. The default is `grok-4.7`. [xAI model card](https://docs.x.ai/developers/models/grok-4.7)

| Example directory | Query change |
| --- | --- |
| `examples/left_join_count` | Count a nullable order ID or count every joined row |
| `examples/not_in_null` | Exclude a nullable blocklist with `NOT IN` or `NOT EXISTS` |
| `examples/join_union` | Combine overlapping order reports with `UNION` or `UNION ALL` |

`one-row-apart bench` runs a fresh Grok search for each of the six fixed cases in `cases/*.json`. It prints each catch or miss, a total, and saves caught cases under `bench-results/`. `one-row-apart bench --attempts 1` uses at most six calls. Preview all six requests with `one-row-apart bench --dry-run`.

Successful searches and demos print the bundle path. An occupied output directory gets a numbered sibling so earlier evidence stays available. For `find` and `replay`, exit code 0 means a difference, 1 means a search miss or a matching replay, and 2 means an error. A completed benchmark exits 0 and reports its catch count.

## How the search works

1. SQLite builds the DDL and compiles both SELECTs before the first API call. The CLI sends the schema, queries and a table-specific `try_rows` function definition to `https://api.x.ai/v1/chat/completions`. [Chat Completions reference](https://docs.x.ai/developers/rest-api-reference/inference/chat-completions)
2. Grok calls `try_rows` with JSON objects keyed by table name. The CLI binds values into a fresh in-memory database. SQLite checks primary keys, uniqueness, foreign keys, `NOT NULL` and `CHECK` constraints. Foreign keys are checked after both tables have been populated.
3. The CLI compares complete outputs as unordered multisets. Each extra copy of a row appears in the diff. If a candidate fails, Grok receives both outputs or the SQLite error as a tool message with the original call ID. A verified difference ends the search immediately. [xAI function calling](https://docs.x.ai/developers/tools/function-calling)
4. Each pair has at most three API calls and three candidate attempts. `--attempts` can lower both limits. The default `max_tokens` per call is 1,024, adjustable with `--max-tokens` up to 2,048. Provider accounting for reasoning and tool tokens can differ from this output setting. [Token parameters](https://docs.x.ai/developers/rest-api-reference/inference/chat-completions)

## Daily improvement loop

Run `python scripts/daily_improve.py` to request one small change with a concrete acceptance test. It writes a dated proposal and `proposals/latest.json`. Codex implements the proposal and test, runs pytest, and the maintainer commits on the day it passes. Preview the repository context with `--dry-run`. [Daily loop](docs/DAILY_LOOP.md)

## Limits

- Supply one or two ordinary SQLite tables. Ordinary and unique indexes are supported. Each candidate can contain up to 20 rows per table. Omitted columns use their declared defaults.
- Supply a single deterministic `SELECT` or `WITH … SELECT` per file. The read-only connection and SQLite authorizer restrict reads to the supplied tables and allow safe built-in functions. Clock-dependent functions (including SQLite's date/time family), random functions, extensions, `ATTACH` and `PRAGMA` are excluded. Use a deterministic tie-breaker for order-sensitive operations such as `LIMIT`.
- Comparison uses returned values and multiplicities. Column labels and row order are ignored. SQL NULLs compare equal across outputs, equal integer and real values compare equal, and blobs are rendered as hex objects with a `$blob` key.
- Each query has an instruction and time limit, and each output is capped at 1,000 rows and 32 KiB of JSON. Exceeding a limit rejects the candidate. A budget miss prints **No counterexample found within budget.** Equivalence remains an open question.

## Development

```sh
pip install -e '.[test]'
python -m pytest -q
```

The tests inject a fake HTTP transport. The sample GitHub Actions workflow runs the tests and uploads an offline demo bundle on pull requests. It lives outside the active workflows directory. [Sample workflow](examples/one-row-apart-pr.yml)

## License

MIT © 2026 Fuad Sanin. [License](LICENSE)
