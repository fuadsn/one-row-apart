# Spool roadmap

1. [x] Pinpoint the smallest set of response field edits that flips a decision. Run it on two recordings with a local policy, inspect the release example offline, and save a replayable fork.
2. [x] Run a suite of recorded decisions against a policy change in CI, with per-fixture expectations and a report of regressions.
3. [x] Diagnose a replay mismatch by showing the first divergent request, the closest recorded arguments, and the remaining attempts.
4. [x] Extend an offline fixture with a second recorded path, preview new attempts and conflicts, and export one fixture that can replay either session.
5. [x] Inject a tool failure into each consumed attempt in turn, show which failures a local policy recovers from, and save a failing case for CI.
6. [x] Compare two policy versions under the same injected failures, identify which recoveries regressed or improved, and export a CI case for the first regression.
7. [ ] Share the full recovery comparison in one offline HTML report. Select a faulted attempt to inspect the injected reply and both policies’ replay paths.
