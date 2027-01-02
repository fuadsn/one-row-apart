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

**Run only trusted, deterministic code.** The callback runs repeatedly in your Node process with its normal permissions. It must await its calls and avoid real services, randomness, persistent state and side effects. Only `callTool` is backed by replay. Custom policy modules come from explicit `--policy` and `--baseline` paths. The browser and Bot connector run only the built-in release example. They never load code from a recording.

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

## Pinpoint individual field edits

`spool pinpoint BEFORE AFTER --policy ./decide.mjs` searches the response fields that differ across the two recordings. Use it directly on a pair, or supply a whole-response proof from `explain` as `AFTER` to narrow the question to those calls. With `--demo`, the reference is the simulated target-pin fix for the bundled incident.

Every candidate is an add, remove or replace operation at a JSON Pointer within a recorded outcome. The search aligns requests in baseline order, including FIFO repeats. Within each response it walks object keys in sorted order and equal-length arrays by index. Missing subtrees, resized arrays, changes of JSON value type and changes of an MCP content block's type are each one edit. Switching between a result and an RPC error replaces the whole outcome at the empty pointer `""`. String values, including text that looks like JSON, are indivisible.

Spool masks the reference outcome before taking values from it. Each trial applies a subset to a fresh copy of the baseline and replays the policy. A match uses the fewest edits among **these candidates**. A hybrid response can intentionally disagree with its own text or other fields. The result measures how your policy handles that combination. Use `spool verify` on the saved fork to check the SDK's protocol and tool output validation.

```js
import { pinpointDecision, readTrace } from 'spool-mcp'
import decide from './decide.mjs'

const report = await pinpointDecision(
  readTrace('before.spool.html'), readTrace('after.spool.html'), decide,
  { maxTrials: 128 },
)
if (report.status === 'found') {
  for (const { id, op, path } of report.sufficient) console.log(id, op, path)
}
```

The default budget is 64 candidate trials, adjustable to 1–128 with `--max-trials`. Four control runs check the two recordings and one final run confirms a winner. Up to 2,000 candidate edits are supported. A budget limit exits 2, an unchanged decision exits 0, and neither writes a file. A replay mismatch, unstable policy or unreproducible target after exhausting all substitutions fails the search.

`--json` prints the local candidate list, the actual decision labels and trial histories. Each trial's `indices` refer to zero-based positions in `candidates`. A successful `-o` saves a replayable JSON or HTML fork. Its compact finding includes just the winning operations and paths, call IDs and aggregate counts. The offline viewer and read-only Bot connector can inspect it. [Saved field findings](trace.md#saved-field-findings)

## Inject one failure per attempt

`spool inject TRACE --policy ./decide.mjs` runs the policy twice to establish its baseline label and sequence of matched call IDs. Each consumed attempt then gets its own trial in that order, including attempts that originally failed. With `--call ID`, only the selected baseline attempt gets a trial. A policy that uses no tools yields zero trials.

Each trial replaces one response and replays from the start. Identical requests still consume separate FIFO entries. A retry or fallback triggered by the injected failure can consume any available recording. The report includes the matched IDs on that path. One injected failure can therefore have a different effect on an initial request and on its retry.

| Trial result | What the policy did |
| --- | --- |
| `recovered` | Returned the same label and type as the baseline. It may have retried, taken a fallback or stopped early. |
| `changed` | Returned a different decision. Your policy determines whether that change is desirable. |
| `error` | Threw an exception or returned an invalid decision label. |
| `incomplete` | Requested an unrecorded or exhausted attempt, even if it caught the mismatch. Extend the fixture to evaluate this path. |

The CLI exits **0** when every tested decision is recovered. A changed decision, error, incomplete path or invalid input exits **1**. The first changed decision or policy error is replayed again to confirm its label or error and matched IDs. `--save-case DIR` writes its full edited recording as `fixture.html` and a portable `suite.json` expecting the baseline label. A fully recovered sweep or one with only incomplete paths has no confirmed failing case to export. The suite can run against any later policy. If losing a tool should change the decision, set the manifest’s `expect` to the label that policy should return. Review the retained recording and decision label before sharing.

```js
import { injectFailures, readTrace } from 'spool-mcp'
import decide from './decide.mjs'

const report = await injectFailures(readTrace('session.spool.html'), decide, {
  failure: { error: { code: -32001, message: 'Upstream timeout' } },
})
for (const trial of report.trials) {
  console.log(trial.id, trial.status, trial.decision ?? trial.error, trial.callIds)
}
```

Omitting `failure` injects a tool result with `isError: true`. A custom failure uses the same result/error envelope as `spool fork` and receives the same masking. The SDK returns the first confirmed failing `fixture` and its `firstFailureId`, or `null` for both. The CLI JSON report includes decision labels, tool names and matched IDs. Payloads stay in the fixture. Send any logging from the policy to stderr when consuming `--json`.

## Compare recovery across policy versions

`spool inject TRACE --baseline ./previous.mjs --policy ./candidate.mjs` first replays each policy twice on the original recording. Each version must reproduce its decision and matched call IDs. Their clean paths and decisions may differ. Each policy recovers when it returns its own clean decision, including the label’s type. The report sets `controlChanged` when the two clean labels differ.

Spool takes every call ID used by either control in recording order, including individual FIFO retries. For each ID it edits one response, then replays both policies on that fork with fresh queues. Each side reports its outcome and matched IDs, including fallback calls. A side marked `unaffected` followed its full clean path around the selected attempt and kept its decision.

| Comparison | What happened on the fork |
| --- | --- |
| `preserved` | Both policies kept their clean decisions. |
| `regressed` | The baseline kept its decision. The candidate changed its decision or failed to return a valid label. |
| `improved` | The baseline changed its decision or errored. The candidate kept its decision. |
| `persistent` | Both policies changed their decisions or errored. Each side shows its own outcome. |
| `incomplete` | Either policy requested an unavailable attempt, including a mismatch it caught. Extend the recording to test that path. |

The comparison exits **1** for any regression, incomplete row or execution error. Preserved, improved and persistent rows alone exit **0**. Use `--call ID` to focus the gate on one attempt. With `--demo --baseline ./previous.mjs`, the candidate is the bundled release review policy.

`--save-case DIR` reuses the single-policy export format. Spool confirms the first regression in recording order by repeating both policies on the fork and checking their outcomes and paths. It saves the edited fixture and a suite expecting the candidate’s clean decision. When the clean labels differ, the manifest also records the previous policy’s label in `baselineExpect`. Running the suite with both versions checks each against its own expectation. A candidate exception is a suite case error.

```js
import { compareFailureRecovery, readTrace } from 'spool-mcp'
import previous from './previous.mjs'
import candidate from './candidate.mjs'

const report = await compareFailureRecovery(readTrace('session.spool.html'), previous, candidate)
for (const row of report.trials) {
  console.log(row.id, row.status, row.baseline.callIds, row.candidate.callIds)
}
if (report.firstRegressionId !== null) {
  console.log('Confirmed regression', report.firstRegressionId, report.fixture.calls.length)
}
```
