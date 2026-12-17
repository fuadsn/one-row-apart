# One Row Apart

## By 31 December 2026

One Row Apart will be a local SQL change reviewer for Git branches. An analytics engineer preparing a revenue-report change should be able to point it at the target branch and ask, “Which customer's total moves?” Their teammate should be able to reproduce the answer and record which result the team intends to keep.

Consider a pull request that renames a report and changes `COUNT(order_id)` to `COUNT(*)`. A reviewer usually sees a SQL diff. We want them to see the customer with no orders, the old total of zero, the proposed total of one and the database that produced both. The branch and a committed SQLite schema should supply everything the reviewer needs. Invented rows make the evidence shareable outside the production environment.

## From a branch to a regression test

- **December 17** — Compare changed SQL files from the branch point to the proposed commit. Put every verified difference, search miss and file that needs attention into one review report. Let a teammate replay each witness from a copy of the report directory.
- **By December 24** — Help reviewers understand a noisy witness. Reduce it to a small set of rows that still satisfies the schema and reproduces the discrepancy.
- **By December 31** — Let the team accept the old or proposed output for a reviewed query and save that decision as an executable regression test against the maintained SQL file.

The year-end acceptance test starts with a fresh Git checkout and ends with a test that passes on the team's accepted query and fails when the other behavior returns. A bounded search can miss a difference. The report must make that uncertainty visible alongside its findings.

The query-pair CLI and Grok search remain available for investigating an individual change. SQLite verifies every reported result.
