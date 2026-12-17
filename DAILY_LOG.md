# Daily log

Record observed benchmark misses and passing acceptance tests here using their actual dates.

- 2026-12-15 — steered by codex. Added offline fixture search for reviewers' own SQL and a Codex CLI option for daily planning. The offline benchmark caught 6/6 cases, each bundle replayed, and all 91 tests passed.
- 2026-12-16 — steered by: codex. With the default cap of 64, `examples/store_sales` previously missed after 38 fixtures. Overlapping composite keys exposed the extra store on attempt 20. Two runs produced identical manifests and the same standalone replay diff. All six benchmark bundles replayed and all 96 tests passed.
- 2026-12-17 — steered by: codex. Shipped offline Git branch reviews. On a two-query sales branch, the report caught one extra unit credited to store 2 and found no witness for a formatting change. A copied bundle reproduced the extra row outside Git. All 101 tests passed and all six benchmark bundles replayed.
