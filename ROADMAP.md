# Roadmap

One Row Apart Studio follows a metric from a reviewer's first question through owner sign-off to a check on the SQL the team ships. [Product vision](VISION.md)

## Shipped

| Date | What a reviewer can do |
| --- | --- |
| Dec 15, 2026 | Search local SQLite queries with deterministic fixtures and replay the resulting database. |
| Dec 16 | Expose a sale credited to a second store when the join uses an incomplete composite key. |
| Dec 17 | Review committed SQL changes from a Git merge base and share one Markdown report with replay bundles. |
| Dec 18 | Open a browser review desk, inspect an example or branch, edit SQL and fixture cells, reduce a witness and export the accepted result as a Python regression test for a maintained report. |
| Dec 19 | Hand a teammate a saved review room with decisions, open questions, their SQLite evidence and a place to resume. A second reviewer can reopen a two-report branch outside the checkout, answer the remaining question and pass on both decisions. This delivers the Dec 24 handoff milestone. |

## In this checkout · Dec 20

**Owner sign-off and live report checks.** A report owner reviews the selected examples together, names the metrics and signs one suite for the repository. In a fresh worktree, changing the zero-order count identifies the customer metric, its promise and Ada's input row. The repeat-buyer metric still passes. Try the included two-report suite with `one-row-apart check examples/metric-suite.json`.

## Next product leaps

| Target | Workflow to deliver | Acceptance run |
| --- | --- | --- |
| Dec 31, 2026 | Open a branch review at the list of signed promises its changed reports affect. | Change two reports covered by different suites. Show each owner which examples still pass, which promise broke, and the input rows to review. |
| January 2027 | A browsable team contract library with named metrics, owners and reusable scenarios. | Find the customer with zero orders in the library and use that fixture to agree on both the customer count and a store total. |
| February 2027 | A release rehearsal that brings contract failures, owner decisions and reproducible evidence into one release history. | Follow a changed total from a release summary back to the decision and rerun its executable example. |

Each daily delivery should introduce a substantial workflow someone can use immediately.
