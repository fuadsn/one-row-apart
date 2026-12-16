# Roadmap

These milestones follow a SQL change from its first local check to a regression test the team keeps. [Product vision](VISION.md)

## Shipped

- **December 15** — Search a SQLite query pair locally with `find --offline`. Reproduce the deterministic baseline with `bench --offline`. The first run caught all six public cases.
- **December 16** — Catch a missing join condition when two stores carry the same SKU. Offline search can now generate overlapping composite keys, and the sales example reproduces the extra store in three rows. [Store sales queries](examples/store_sales)

## Next milestones

1. **Through December 28** — Try the local search on shareable query pairs beyond the starter set. Capture the SQL and budget for a reproducible miss.
2. **December 29–January 11** — Remove rows one at a time while preserving a valid fixture and a verified difference. Then try simplifying string and numeric values in the saved witness.
3. **January 12–25** — Export a saved witness and its agreed output as a standalone pytest regression that exercises the team's query file.
4. **January 26–February 15** — Record benchmark outcomes by case, search mode, model where applicable and budget. Compare Grok with the offline baseline when live results are available.

Candidate cases include date predicates at month and leap-year boundaries. Ordered comparison with a caller-supplied unique sort key remains a later milestone.
