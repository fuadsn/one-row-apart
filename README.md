# One Row Apart

Review a Git branch for SQLite queries whose results changed. One Row Apart compares the branch with its merge base, searches for a tiny database that exposes each difference and writes a Markdown report with replayable evidence.

A reviewer can see exactly which customer's total changed and rerun both queries with Python alone. You can also search two query files directly with deterministic fixtures or Grok. [Product vision](VISION.md)

## Install

Use Python 3.11 or newer. From this directory, run

```sh
pip install -e .
```

To install from GitHub in an isolated environment, run

```sh
pipx install 'git+https://github.com/fuadsn/one-row-apart.git'
```

## Review a Git branch

From a Git checkout containing a proposed SQL change, run

```sh
one-row-apart review --base main --schema db/schema.sql
```

The command reads committed files from the merge base and `HEAD`. To review another local branch without checking it out, add `--head feature/reporting`. The schema path is relative to the repository root and comes from the head commit. Both queries run against that same schema. Local edits stay outside the comparison. Git, Python and SQLite are sufficient.

For a branch that replaces `COUNT(o.id)` with `COUNT(*)` in a customer report, the terminal shows

```text
Difference  'reports/customer orders.sql'
1 difference, 0 without a witness, 0 skipped, 0 errors.
Report sql-review/review.md
```

Open the report to see the fixture and the rows returned only by the merge-base query (A) or only by the branch query (B). In this example one customer has no orders. A returns `[1, 0]` and B returns `[1, 1]`. Send the entire `sql-review/` directory to a teammate. They can run the linked `replay.py` with Python 3.11+ in their own checkout or outside Git entirely.

The review covers changed `.sql` files, including Git-detected renames. It lists additions, deletions, non-regular files and byte-identical renames or mode changes as skipped. An invalid query gets its own error entry so the other files can still be reviewed. Use `--attempts N` to set the offline fixture budget per pair (default 64) and `--out DIR` to choose the report directory. Repeated runs preserve earlier reports.

For `review`, exit code 1 means at least one verified difference. Code 0 means the search found none in the compared files. Check the report for misses and skipped files. Code 2 means an input or comparison error and takes precedence over a difference.

## Demo

Customer 1 has no orders. A `LEFT JOIN` still produces one joined row. Its order ID is NULL, so `COUNT(o.id)` gives zero and `COUNT(*)` gives one. The demo supplies the rows and works offline.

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

Search your own SQL locally with `find --offline`. This example checks what happens when a blocklist contains NULL.

```sh
case_dir=examples/not_in_null
one-row-apart find --offline --schema "$case_dir/schema.sql" \
  --query-a "$case_dir/a.sql" --query-b "$case_dir/b.sql" --out counterexample
```

The saved diff is `B only (1x)  [1]`. With a single NULL on the blocklist, `NOT EXISTS` returns candidate 1 and `NOT IN` returns no rows. Run `one-row-apart replay counterexample` to reproduce it, using the printed path if the directory already existed.

Offline search starts with empty tables, then tries defaults, NULLs, repeated and distinct values, and fixtures spanning both tables. For composite primary or unique keys made of writable columns, it also tries pairs of rows that share all but one key column. It generates at most two rows per table and samples a few integer and quoted text literals from the queries. Each distinct fixture counts toward the budget, including ones SQLite rejects. The default cap is 64 fixtures per pair. Use `--attempts N` to lower it.

For Grok search, set `XAI_API_KEY` and run `one-row-apart find` with the same three SQL files. Add `--dry-run` to print the initial Grok request and its tool schema offline. Run `one-row-apart --dry-run` on its own to preview the demo request. Set `ONE_ROW_APART_MODEL` or pass `--model` to choose a model. The default is `grok-4.7`. [xAI model card](https://docs.x.ai/developers/models/grok-4.7)

| Example directory | Query change |
| --- | --- |
| `examples/left_join_count` | Count a nullable order ID or count every joined row |
| `examples/not_in_null` | Exclude a nullable blocklist with `NOT IN` or `NOT EXISTS` |
| `examples/join_union` | Combine overlapping order reports with `UNION` or `UNION ALL` |
| `examples/store_sales` | Join sales to products by store and SKU or by SKU alone |

Run the offline example above with `case_dir=examples/store_sales`. Both stores carry SKU `x`, and store 1 sells one unit. Joining on SKU alone produces `B only (1x)  [2, 1]`, crediting store 2 with the same sale.

`one-row-apart bench --offline` runs the local search on the six fixed cases in `cases/*.json`. On December 15, 2026 it found a replayable difference in all six. Each benchmark run prints catches, misses and the total, and saves caught cases under `bench-results/`.

`one-row-apart bench` runs a fresh Grok search over the same cases. `one-row-apart bench --attempts 1` uses at most six API calls. Preview all six requests with `one-row-apart bench --dry-run`.

Successful searches and demos print the bundle path. An occupied output directory gets a numbered sibling so earlier evidence stays available. For `find` and `replay`, exit code 0 means a difference, 1 means a search miss or a matching replay, and 2 means an error. A completed benchmark exits 0 and reports its catch count.

## How Grok search works

1. SQLite builds the DDL and compiles both SELECTs before the first API call. The CLI sends the schema, queries and a table-specific `try_rows` function definition to `https://api.x.ai/v1/chat/completions`. [Chat Completions reference](https://docs.x.ai/developers/rest-api-reference/inference/chat-completions)
2. Grok calls `try_rows` with JSON objects keyed by table name. The CLI binds values into a fresh in-memory database. SQLite checks primary keys, uniqueness, foreign keys, `NOT NULL` and `CHECK` constraints. Foreign keys are checked after both tables have been populated.
3. The CLI compares complete outputs as unordered multisets. Each extra copy of a row appears in the diff. If a candidate fails, Grok receives both outputs or the SQLite error as a tool message with the original call ID. A verified difference ends the search immediately. [xAI function calling](https://docs.x.ai/developers/tools/function-calling)
4. Each pair has at most three API calls and three candidate attempts. `--attempts` can lower both limits. The default `max_tokens` per call is 1,024, adjustable with `--max-tokens` up to 2,048. Provider accounting for reasoning and tool tokens can differ from this output setting. [Token parameters](https://docs.x.ai/developers/rest-api-reference/inference/chat-completions)

## Daily improvement loop

Run `python scripts/daily_improve.py --planner codex` to request one small change through the signed-in Codex CLI. It uses `gpt-6.2-astra` at maximum reasoning effort by default. The Grok planner is the default for `python scripts/daily_improve.py` and uses `XAI_API_KEY`. Both planners read the vision and repository context, then save a validated proposal to a dated file and `proposals/latest.json`. Add `--dry-run` to preview either request locally. [Daily loop](docs/DAILY_LOOP.md)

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

The tests run SQLite locally and mock both the HTTP transport and the Codex planner subprocess. The sample GitHub Actions workflow runs the tests and uploads an offline demo bundle on pull requests. It lives outside the active workflows directory. [Sample workflow](examples/one-row-apart-pr.yml)

## License

MIT © 2026 Fuad Sanin. [License](LICENSE)
