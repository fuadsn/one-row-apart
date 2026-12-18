# Changelog

## v0.3.0 · 2026-12-18

- Open One Row Apart Studio with `one-row-apart studio`. The local browser app includes six examples, a custom SQL workspace and a review queue for a Git branch's committed changes.
- Edit both queries, the SQLite schema and typed fixture cells. Results update as you edit, with separate views of full outputs and extra row counts. Search for a witness and reduce its fixture while the difference still reproduces.
- Approve either result and download a portable regression test. It checks a maintained SQL file against the frozen result and SQLite database, and runs under Python alone or pytest.

- Added `review --base REF --schema PATH` to check a Git branch's changed SQL files offline. The Markdown report includes witness rows, before-and-after result differences, links to standalone replay bundles and coverage for skipped files and search misses.

- Offline search now tries each component of a composite primary or unique key independently. The new store sales example shows how joining on SKU alone credits a sale to a second store.

## v0.2.0 · 2026-12-15

- Added `find --offline` to search a user's own SQL with deterministic fixtures and save a locally verified replay bundle.
- Added `bench --offline` to measure the same search against the six public cases.
- Added `--planner codex` to the daily proposal script. Codex and Grok use the product vision, repository evidence and the same local proposal validation.

## v0.1.0 · 2026-12-15

- Added a bounded Grok tool-call search over locally verified SQLite fixtures.
- Added portable replay bundles, an offline customer/orders demo and six benchmark cases.
- Added dry-run previews and a daily structured proposal script with local validation.
