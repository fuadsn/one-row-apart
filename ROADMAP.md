# Roadmap

One Row Apart follows a SQL change from a Git branch to evidence a reviewer can replay and a regression test the team can keep. [Product vision](VISION.md)

## Shipped

- **December 15** — Search a SQLite query pair locally with `find --offline`. Reproduce the deterministic baseline with `bench --offline`. The first run caught all six public cases.
- **December 16** — Catch a missing join condition when two stores carry the same SKU. Offline search can now generate overlapping composite keys, and the sales example reproduces the extra store in three rows. [Store sales queries](examples/store_sales)
- **December 17** — Review a Git branch with one command. `review` discovers changed SQL at the merge base and head, checks the pairs offline and writes one Markdown report with fixtures, result differences and standalone replay scripts.

## Next milestones

1. **By December 24** — Reduce a review witness by removing rows while SQLite still accepts the fixture and reproduces the discrepancy. Verify the reduced bundle with the standalone runner.
2. **By December 31** — Let a reviewer record the accepted side of a difference and export a regression test for the SQL file the team maintains. Exercise the test against both the accepted query and the regression.
3. **In January** — Collect shareable query pairs where the offline search missed a real difference. Track search mode, budget and replay evidence by case so the team can compare Grok with the local baseline.

Candidate cases include date predicates at month and leap-year boundaries. Ordered comparison with a caller-supplied unique sort key remains a later milestone.
