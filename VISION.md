# One Row Apart Studio

## By 31 December 2026

An analytics engineer and a report owner can decide together what a metric means. Their meeting starts in a local browser workspace with a proposed SQL change. It ends with a signed-off example in the repository that will fail the next time the metric breaks its promise.

Take a customer who placed zero orders. The engineer opens the branch. The report owner sees the customer's input row and the two answers, zero and one. They can add an order, remove it again, and see exactly when those answers diverge. The report owner records “customers with no orders count as zero.” That decision becomes an executable test of the maintained report.

The December product is a **metric contract studio**. SQLite supplies the evidence. The team supplies the intended behavior. A search miss stays visible alongside demonstrated differences.

- **December 18 · Investigation.** Open examples or a Git branch in the browser, edit a comparison, reduce the fixture and take an approved result away as a runnable test.
- **By December 24 · Handoff.** Save and reopen a review room containing multiple decisions, open questions and their evidence. A second reviewer can continue where the first left off.
- **By December 31 · Sign-off.** Give report owners a plain-language approval view and engineers a suite bound to the team's live SQL files. A fresh checkout must reproduce a signed-off decision and identify the exact contract broken by a later change.

## January and February 2027

In January, turn those rooms into a team contract library. A metric owner can browse definitions, build scenarios for a revenue or retention report, and see which existing promises a proposed change affects. The acceptance run follows one change across two reports and produces a review page with the affected owners, examples and decisions.

In February, take the library into release work. A team can rehearse a reporting release against its contracts, resolve disagreements with the people who own the metrics, and publish a decision history with reproducible evidence. A release reader should be able to move from “this total changed” to the approved example and its executable check.

Every daily step must give a user a substantial new capability or workflow they can try that day. Keep the product in this repository and keep the examples portable enough for a reviewer to run locally without production data.
