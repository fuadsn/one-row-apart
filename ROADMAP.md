# Roadmap

One Row Apart Studio follows a signed metric through a reporting release. Owners review the examples affected by a change and engineers can reproduce the evidence in SQLite. [Product vision](VISION.md)

## Shipped

| Date | What a reviewer can do |
| --- | --- |
| Dec 15, 2026 | Search local SQLite queries with deterministic fixtures and replay the resulting database. |
| Dec 16 | Expose a sale credited to a second store when the join uses an incomplete composite key. |
| Dec 17 | Review committed SQL changes from a Git merge base and share one Markdown report with replay bundles. |
| Dec 18 | Open a browser review desk, inspect an example or branch, edit SQL and fixture cells, reduce a witness and export the accepted result as a Python regression test for a maintained report. |
| Dec 19 | Hand a teammate a saved review room with decisions, open questions, their SQLite evidence and a place to resume. A second reviewer can reopen a two-report branch outside the checkout, answer the remaining question and pass on both decisions. This delivers the Dec 24 handoff milestone. |
| Dec 20 | Sign off on named metrics and check the team's current SQL files against a portable suite of approved examples. |

## In this checkout · Dec 21

**Branch impact.** Open a branch at the promises its changed reports affect. The two-owner example shows a new failure for Ada's zero-order count, a passing store total and an uncovered forecast. Each owner can inspect the signed inputs and result counts in one portable HTML file. Start in Studio with **Branch impact** or run `one-row-apart impact --base main` in a checkout with signed suites under `contracts/`.

## Next product leaps

| Target | Workflow to deliver | Acceptance run |
| --- | --- | --- |
| Dec 24, 2026 | Record an owner's response to a failed promise. | Hand the customer owner a new failure. Return a request for a fix or a proposed replacement expectation with the reason and the original evidence. |
| Dec 28 | Rehearse a revised release against its open decisions. | Fix the customer count in a later revision. Close the reproduced failure and identify any decision whose evidence has since changed. |
| Dec 31 | Publish a reproducible reporting release record. | In a fresh checkout, trace the release to its exact revision, owners, accepted examples and outstanding coverage, then rerun the accepted behavior. |
| January 2027 | A browsable team contract library with named metrics, owners and reusable scenarios. | Find the customer with zero orders in the library and use that fixture to agree on both the customer count and a store total. |
| February 2027 | Follow a metric through its release history. | Find the first release that changed a published total, read its owner's reason and rerun that release's example. |

Each daily delivery should introduce a substantial workflow someone can use immediately.
