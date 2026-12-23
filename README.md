# One Row Apart Studio

One Row Apart Studio lets report owners decide what a changed number should mean before a release. A branch impact report runs the old and proposed SQL on each team's signed examples. For every failed promise, the release lead can send its owner one HTML worksheet. The owner sees the actual rows, requests a fix or proposes a revised expectation, and returns their reason with the evidence.

Teams build those promises in Studio. An engineer finds a small SQLite example where two queries disagree. The owner approves the intended result and saves an executable metric suite alongside the reports.

## Open Studio

Use Python 3.11 or newer. From this checkout, run

```sh
pip install -e .
one-row-apart studio
```

Studio opens your browser on an available loopback port. Python and SQLite run the whole review locally, including the search for example rows. The example library works outside Git and without an API key. To install directly from GitHub, use `pipx install 'git+https://github.com/fuadsn/one-row-apart.git'`.

### Try an owner decision

1. Choose **Branch impact → Open the two-owner example report**. Ada has placed zero orders, yet the proposed report counts one. Under **Orders per customer**, choose **Download owner worksheet**. Give this HTML file to Mira, the customer reporting owner. The worksheet contains just her failed example. You can also start by opening the saved example report in a browser. [Example impact report](src/one_row_apart/studio_assets/branch-impact-example.html)
2. Open the worksheet in a browser, even offline. Inspect Ada's input row, her empty orders table, the signed result `[1, 0]` and the proposed result `[1, 1]`. Choose **Request a fix** to keep zero. To propose counting the joined row, choose **Propose a new expectation** and write the revised promise. Enter your name and reason, then choose **Download response**. Return `orders-per-customer-response.json` to the release lead.
3. In Studio, choose **Branch impact → Read a returned owner response**. Select the JSON file and choose **Verify & download receipt**. Open the receipt to read the decision beside the original evidence. Studio replays both saved queries on the signed fixture. This works outside the reporting checkout. For a real reporting branch, select its refs and suite in the same dialog and choose **Add to branch report** to verify the response against Git.

You can also read the response in a terminal. For a worksheet from your own branch, add the returned file to the impact command that generated the review.

```sh
one-row-apart response orders-per-customer-response.json
one-row-apart impact --base main --head feature/weekly --response orders-per-customer-response.json
```

The first command prints the fixture, the rows that differ and the rows the owner wants, including duplicate counts. The second checks the reply against the exact merge base, proposed commit, signed suite entry and SQLite evidence. The refreshed report shows the owner's decision beside the finding. Repeat `--response` to include more owners. A stale, conflicting or mismatched response exits 2. A replacement is a proposal for the team to sign. The current signed expectation still determines the impact exit status.

### Review the impact of a reporting branch

Studio looks for signed suites under `contracts/` by default. From the reporting checkout, choose **Branch impact**, enter the base and proposed refs, and select the suite file or directory your team uses. Choose **Open report in new tab**, jump to an owner and expand **Inspect signed example**. The table shows how many copies of each row the owner signed, the merge base returned and the proposal returns. **Download HTML** gives a teammate the same view to open offline with a browser.

The terminal produces the report from the same Git and SQLite evidence.

```sh
one-row-apart impact --base main --head feature/weekly
one-row-apart impact --base main --suite contracts/sales.json --suite finance/signoffs --out release-review
```

The default head is `HEAD`. The default output is `metric-impact/impact.html`. Repeated runs use numbered sibling directories. Each suite path is relative to the repository root. A directory includes its nested JSON files. Overlapping selections load each file once.

Both revisions run on the signed fixture and schema from their merge base. A proposed edit or deletion of a suite cannot change the expectation for this review. Only changed report bindings are replayed. The report lists other changed `.sql` files as uncovered, including additions and deletions. A removed or renamed signed path produces a check error and a detected rename shows its destination.

| Finding | What the owner can conclude |
| --- | --- |
| New failure | The merge base kept the promise. The proposal breaks it. |
| Existing failure | Both revisions differ from the signed rows. |
| Restored | The proposal now returns the signed rows. |
| Held | Both revisions return the signed rows. |
| Check error | A revision could not run. The report keeps the available evidence and the reason. |

Exit status 1 means a signed result failed at the proposed commit. Status 2 takes precedence for an invalid suite, fixture, ref or SQL evaluation. Status 0 means every evaluated promise holds at the proposed commit, including runs with zero affected promises. Read the uncovered count to see which changed files still need an example.

### Try one customer with zero orders

1. Studio opens **Counting orders after a left join**. Ada has one customer row and zero orders. The baseline returns `[1, 0]` and the proposal returns `[1, 1]`. **Differences** shows extra copies on each side. **All rows** shows the full result, with identical rows grouped by multiplicity.
2. Open **Fixture**, add a row to `orders`, and enter `1` for `customer_id`. Leave `id` blank for SQLite to assign. Both queries now count one order. Remove that row to bring the difference back.
3. Edit either SQL query or the schema. Studio reruns after you pause typing. Use **Run comparison** or Ctrl/Command+Enter to run immediately. **New comparison** opens an editor for your own schema and queries.
4. **Find witness** searches up to 64 deterministic fixtures. A hit loads the rows into the editor. A miss leaves your inputs in place and reports how many fixtures were tried. **Minimize rows** repeatedly removes a row when SQLite accepts the remaining fixture and the queries still differ. It stops when every further single-row deletion fails one of those checks.

Fixture cells take JSON literals such as `7`, `"Ada"`, `null` and `{"$blob":"ff"}`. A blank cell uses the column default. Integer IDs retain their full SQLite precision in the editor and result tables. Drafts stay available when you switch comparisons in the same page. Use **Save room** to keep your work across reloads or pass it to someone else.

### Sign off on the metrics your team ships

To try a signed suite right away, run this from the root of this checkout. It checks two live reports with a customer who has no orders and two stores that carry the same SKU.

```sh
one-row-apart check examples/metric-suite.json
```

1. In the zero-order example, choose **Approve & export → Baseline**. Enter “Customers with no orders count as zero” and select **Record decision**. You can also start with decisions in a saved review room.
2. Open **Metric sign-off** in the sidebar. Each decision has its original input rows and full expected result. Reviewers can see the duplicate counts and empty tables without reading SQL. Select the decisions to include. If a later decision reversed an earlier one for the same file and fixture, select the one to protect. Open questions are listed separately and stay in the room.
3. Enter a suite name and the report owner's name under **Signed by**. For each selected decision, give the metric a name, state its promise, and confirm its maintained SQL file relative to the checkout root. Branch decisions start with the recorded path. To try the zero-order decision in this repository, use `examples/left_join_count/a.sql`.
4. Select **Sign & download suite**. Studio replays the selected records in SQLite and downloads `metric-suite.json` with the owner's name, UTC sign-off time, fixtures and expected rows. You can commit this text file alongside your reports. It can cover several metrics or several scenarios for one file.

From the reporting repository root, run the suite after each change. Use `--root` to check a different checkout.

```sh
one-row-apart check metric-suite.json
one-row-apart check contracts/weekly.json --root /path/to/reporting-checkout
```

Each check reads the SQL file on disk and runs it on the signed example's schema and rows. For a report that switches from `COUNT(o.id)` to `COUNT(*)`, a failure reads

```text
FAIL  1. Orders per customer  (reports/customer orders.sql)
  Customers with no orders count as zero.
  Input rows  {"customers": [{"id": 1, "name": "Ada"}], "orders": []}
  Expected only (1x)  [1, 0]
  Actual only (1x)  [1, 1]
```

The checker runs every decision. Exit status 0 means all passed, 1 means a result differed, and 2 means an error such as a missing file or invalid SQL. Errors take precedence. The suite uses the same unordered row counts as Studio. A fresh checkout needs Python 3.11+ and One Row Apart to run it.

### Hand off a review room

![A saved review room showing the approved zero-order count, its SQLite results and an open question for the report owner](docs/studio.png)

1. In **Counting orders after a left join**, choose **Approve & export → Baseline**, enter “Customers with no orders count as zero,” and select **Record decision**. The decision keeps both queries, the fixture and their results even if you edit the comparison afterward.
2. Open **Counting repeated readings**. Choose **Ask a question**, enter “Should two identical readings count twice?”, then **Record question**. You can also ask about a search miss or an unfinished draft. The sidebar shows which comparisons have open questions.
3. Choose **Save room**, name the room, and enter the next reviewer and a handoff note. Under **Resume at**, select **Counting repeated readings**. **Download room** saves the entire current workspace to `review-room.json`. Send that file to the next reviewer or keep it in the repository.
4. Your teammate chooses **Open room** in their own Studio or runs the command below. The room opens at the selected comparison. **View evidence** shows the input rows, both full results and SQL as recorded. The reviewer can answer the question, record a second decision and download the updated room.

```sh
one-row-apart studio --room review-room.json
```

Studio replays every saved result in SQLite before opening the room. It identifies the comparison and record if the evidence has changed. A bounded search miss keeps its attempt count. An unfinished comparison opens with its editable SQL and original cell text. **Continue in new comparison** copies a record’s inputs for another investigation.

Branch rooms carry the report paths, merge-base and head commit IDs, schema and query text, including the reasons files were skipped. A teammate can open the file outside Git. Saving downloads a new snapshot each time. Each room can hold up to 256 comparisons and records combined and fits in 8 MiB.

### Open a branch review

Start Studio in the Git checkout you want to inspect. Click **Open branch**, enter the base, head and committed schema path, then **Open review**. Use the workspace selector to return to your previous draft. You can also open the branch directly from the terminal.

```sh
one-row-apart studio --base main --head feature/reporting --schema db/schema.sql
```

The sidebar lists changed SQL files. Selecting a query opens the merge-base and head versions and searches for a fixture. Renames show the old path, and skipped files explain why they have no query pair. Expand the branch names to see both commit IDs and the schema path. Studio takes its snapshot from committed files when you open the review. Browser edits are drafts.

Omit `--head` to use `HEAD`. Use `--no-browser` to print the URL for manual opening or `--port 8765` to choose a port. Ctrl+C stops the server.

### Keep the behavior you approved

Click **Approve & export** on a verified difference. Choose **Baseline** or **Proposed**, optionally record your reason, and select **Download test**. This also records the decision in the room. To export a previous decision, open its **View evidence** and select **Download test** there. For a branch, Studio fills in the maintained SQL file's path at the head commit. For an example or custom comparison, you can enter a repository-relative path or leave it blank to use the included `approved.sql`.

Unzip the download into a directory of its own. From the repository root, run

```sh
unzip sql-contract.zip -d tests/customer_orders
python tests/customer_orders/test_sql_contract.py
```

The test runs the maintained SQL on the frozen SQLite fixture and compares it with the approved result, including duplicate counts. For the baseline in the Ada example, changing the report back to `COUNT(*)` exits 1 and prints `Expected only (1x)  [1, 0]` and `Actual only (1x)  [1, 1]`. A missing maintained file also fails. To test another copy explicitly, pass its SQL path as an argument.

The archive includes the test, its standard-library SQLite reader, the materialized database, the approved SQL snapshot and `decision.json` with the note, both queries, input rows and expected output. Python alone runs it. Teams using pytest can also collect `test_sql_contract.py` directly.

## Terminal tools

### Write a Markdown branch review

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

### Replayable demo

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

### Search query files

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

Run `python scripts/daily_improve.py --planner codex` to propose one substantial user-visible workflow through the signed-in Codex CLI. It uses `gpt-6.2-astra` at maximum reasoning effort by default. The Grok planner is the default for `python scripts/daily_improve.py` and uses `XAI_API_KEY`. Both planners read the vision and repository context, then save a validated proposal to a dated file and `proposals/latest.json`. Add `--dry-run` to preview either request locally. [Daily loop](docs/DAILY_LOOP.md)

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

The tests exercise real Git histories, Studio's HTTP server, SQLite comparisons, review rooms, metric suites and exported tests. The branch impact acceptance run checks two owners' suites across diverged branches, changes a signed count and copies the resulting HTML outside Git. Browser tests cover the review handoff, sign-off and reading a downloaded impact report offline. Tests mock the external model transport and planner subprocess. For the browser acceptance tests, install the browser extra and a Chromium browser, then run the same suite.

```sh
pip install -e '.[browser-test]'
python -m playwright install chromium
python -m pytest -q
```

The browser tests can also use an installed `chromium` or `google-chrome`. The sample GitHub Actions workflow runs the tests and uploads an offline demo bundle on pull requests. It lives outside the active workflows directory. [Sample workflow](examples/one-row-apart-pr.yml)

## License

MIT © 2026 Fuad Sanin. [License](LICENSE)
