# Find a minimal change in two MCP recordings

You have a failing run, a passing run and the decision code that consumes tool results. Which responses from the second run are enough to reproduce its decision in the first?

`explainDecision` answers that question by rerunning the function with different combinations of responses. A **proof** is a new recording that keeps the original requests and timings, with just the sufficient responses substituted. It measures the behavior of your function under replay. It cannot establish why a production system returned those responses.

## Run it on the example

With [Spool installed](../README.md#try-it-in-a-terminal), run:

```sh
spool explain --demo -o proof.spool.html
spool verify proof.spool.html
```

The [reference fixture](../examples/passing.js) changes five responses. Four changes leave the release on hold. With just response 10 replaced, the policy returns `ready`. Spool executes the policy ten times: twice on each control, five individual substitutions, and a final confirmation. `verify` independently replays all ten saved tool exchanges through the MCP SDK.

Open `proof.spool.html` and choose **View trials**. The same search works on a fresh, unmodified `spool demo` capture: `spool explain --demo incident.spool.html`. The demo recognizer ignores the recording clock and timings.

## Supply your own policy

This example uses the demo’s tool names. Replace the function with the part of your agent that makes the decision. Save it as `decide.mjs`:

```js
export default async function decide(callTool) {
  const build = await callTool('build_check', { build_id: 'ci-8842' })
  if (build.isError || build.structuredContent?.status !== 'passed') return 'hold'
  const target = await callTool('validate_target', {
    release_id: 'rel-2.8.0-rc3', target: 'prod-us-east-1', version: '2.8.0',
  })
  return !target.isError && target.structuredContent?.valid === true ? 'ready' : 'hold'
}
```

```sh
spool demo -o before.spool.html
spool scenario before.spool.html -o after.spool.html
spool explain before.spool.html after.spool.html --policy ./decide.mjs -o minimal.spool.html
spool diff before.spool.html minimal.spool.html
```

The policy can return a nonblank string of up to 128 characters, a finite number, or a boolean. Choose a stable label like `hold` or `ready`. Including a timestamp or a detailed reason can turn a harmless variation into a decision change.

**Run only trusted, deterministic code.** The callback runs repeatedly in your Node process with its normal permissions. It must await its calls and avoid real services, randomness, persistent state and side effects. Only `callTool` is backed by replay. The CLI loads a module solely from the explicit `--policy` argument. The browser and Bot connector run only the built-in release example. They never load code from a recording.

## Use the SDK

Install the [release package](https://github.com/fuadsn/spool-mcp/releases/tag/v1.0.0) locally with `npm install ./spool-mcp.tgz`. In the same directory as `decide.mjs`, save this as `check.mjs` and run `node check.mjs`:

```js
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { explainDecision, readTrace, trial } from 'spool-mcp'
import decide from './decide.mjs'

const result = await explainDecision(
  readTrace('before.spool.html'), readTrace('after.spool.html'), decide,
  { maxTrials: 64 },
)
assert.equal(result.status, 'found')
assert.deepEqual(result.sufficientIds, ['10'])
await writeFile('case.spool.json', JSON.stringify(result.proof), { flag: 'wx', mode: 0o600 })

// Check the same policy through a new MCP SDK client and real stdio server.
const check = await trial('case.spool.json', decide)
assert.equal(check.decision, result.after)
assert.ok(check.calls.every(c => c.matched))
```

For a case requiring **two** simultaneous changes, see the [irrigation test](../tests/explain.test.js). No single substituted reading triggers watering. The search returns a pair, even though a third reading also changed.

## Share the finding

The proof is a regular replay fixture. Keep it in a private test directory to check your agent against the saved responses. To share it, first review its **entire** contents. Open it through **Open trace** in a trusted viewer. **View trials** shows which responses were substituted in each experiment, how many calls ran and the outcome:

- **Baseline**: the decision stayed the same as in the first recording.
- **Target**: the decision matched the second recording.
- **Other**: the policy returned a third decision.

`spool inspect proof.spool.html` prints the winning call IDs. With `spool bot proof.spool.html`, a read-only MCP client can request `spool_evidence`, then inspect those calls individually. [Grok Bot setup and file access](../README.md#grok-bot).

These are results saved by the report author. The [format](trace.md#saved-decision-trials) excludes decision labels, policy code and rejected candidate payloads from the trial history. `spool verify` checks replay of the saved tool calls. To reproduce the search itself, use both original recordings and the trusted policy.

## Interpret the evidence

- **Inputs:** The traces must contain the same requests and repeat counts. Independent calls may be reordered. Duplicate tool name and argument pairs align in request order. The callback may stop early or skip a retry. A request outside the fixture aborts the search, even if the callback catches the mismatch.
- **Replay:** Each run starts with fresh queues. A tool-level `isError` is returned as data. A recorded JSON-RPC error throws an `Error` with the saved `code`, `message` and optional `data`. The search uses an in-memory adapter. Use `trial` to check behavior through the SDK, including its protocol validation and error formatting.
- **Scope:** The algorithm tests changed whole responses in increasing set size and original request order. It stops at the first match. Other equally small sets may exist. New responses are masked before substitution. A changed set of calls, a branch requesting missing data, or a target that cannot be reproduced after masking can prevent a result.
- **Budget:** `--max-trials` accepts 1–128, default 64. The four control runs and one confirmation run are additional. Spool checks that each repeated run returns the same decision and consumes the same sequence of calls. The winning run must use every response it credits. The caller remains responsible for determinism and the duration of each run.
- **Output:** `found` returns `proof` and `sufficientIds`. `unchanged` and `limit` return `proof: null` and create no file. The CLI exits 2 when the budget runs out, 1 on error, and 0 on `found` or `unchanged`. With `--json`, stdout contains the summary and trial history, excluding the recording. Review decision labels and call IDs before sharing them.
- **Privacy:** Proofs retain all original calls, unmodified outcomes and metadata, including any opt-in correlation IDs. “Minimal” refers to the number of substitutions. Review the [privacy limits](trace.md#privacy-and-limits) before exporting.
