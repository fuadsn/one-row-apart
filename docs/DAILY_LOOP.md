# Daily improvement loop

1. Read the year-end destination in `VISION.md`, then try the current product as its intended user. Pick one substantial new capability, interface or workflow with an end-to-end acceptance run. Benchmarks and recorded misses can supply evidence for the choice.
2. Add `--dry-run` to either planner command below to preview its input locally. The script collects tracked source and tests, example SQL, benchmark cases, the README, vision, roadmap and summaries of previous proposals. It includes the last 40 lines of both logs. Use `--tail-lines N` to change this. In a source archive without Git metadata, the script reads the same project source directories.
3. Choose the planner for today's proposal.

   - `python scripts/daily_improve.py --planner codex` uses the installed, signed-in Codex CLI. It invokes `codex exec -m gpt-6.2-astra -c 'model_reasoning_effort="max"'` with a read-only sandbox, supplies context on stdin and reads the final JSON message from a temporary file.
   - `python scripts/daily_improve.py --planner grok` uses `XAI_API_KEY`. Grok is the default planner and makes one Chat Completions request with a strict JSON schema and a 1,024-token output setting. [xAI structured outputs](https://docs.x.ai/developers/model-capabilities/text/structured-outputs)

4. Either planner saves a locally validated response to `proposals/YYYY-MM-DD.json` using the machine's current local date, and to `proposals/latest.json`. Rerunning either planner on the same date reuses the dated proposal. To exercise validation offline, use `--mock-response file.json --repo /path/to/a/scratch/checkout`.
5. Have Codex implement `proposals/latest.json`, including its acceptance test. Run `python -m pytest -q`. Record who steered the step and the observed result in `DAILY_LOG.md`. The maintainer commits the change with its test on the day it passes. If implementation spans multiple days, retain the original proposal date and use the actual completion date for the commit.
