# Spool roadmap

1. [x] Pinpoint the smallest set of response field edits that flips a decision. Run it on two recordings with a local policy, inspect the release example offline, and save a replayable fork.
2. [x] Run a suite of recorded decisions against a policy change in CI, with per-fixture expectations and a report of regressions.
3. [x] Diagnose a replay mismatch by showing the first divergent request, the closest recorded arguments, and the remaining attempts.
