# Spool v1 trace

The CLI and viewer use the same [validator](../src/trace.js), [argument matcher](../src/match.js) and [comparison logic](../src/diff.js). The [release fixture](../examples/release.spool.json) is a real recording of a synthetic session.

```json
{
  "format": "spool/1",
  "createdAt": "2026-12-30T07:00:00.000Z",
  "client": { "name": "example-agent", "version": "1" },
  "server": { "name": "builds", "version": "1" },
  "tools": [
    { "name": "latest", "inputSchema": { "type": "object" } }
  ],
  "redactions": 0,
  "calls": [
    {
      "id": "1",
      "name": "latest",
      "args": {},
      "startMs": 14,
      "durationMs": 93,
      "result": {
        "content": [{ "type": "text", "text": "Build passed" }],
        "structuredContent": { "passed": true }
      }
    }
  ]
}
```

## Capture

`spool record` launches the command after `--` directly. The client and server exchange their original bytes. Child stderr passes through to the host. Spool observes complete newline-delimited JSON-RPC 2.0 messages on stdin and stdout. It collects client and server identities during `initialize`, merges paginated `tools/list` results by name and correlates `tools/call` requests with responses by JSON-RPC ID.

The recorder assigns its own string IDs in request order. Parallel calls can finish in any order. Incomplete calls leave gaps. `startMs` is measured from the start of capture, and `durationMs` is the observed round trip. The session ends at the latest completed call. Times are integer milliseconds.

Each call has an `args` object and exactly one outcome:

- `result`: the saved MCP result, with `content` and optional `structuredContent` or `isError`. `isError: true` is a tool failure delivered through a successful RPC.
- `error`: a JSON-RPC failure with integer `code`, string `message` and optional `data`. Replay raises an MCP error with the recorded fields.

`edited: true` identifies a replacement outcome. It preserves the ID, inputs and observed timings. The previous response is absent from the fork. A fork does not predict a new latency or recompute later tool outputs. The caller decides which saved responses to consume.

## Matching and differences

1. Index each tool name and its JSON arguments. Object keys are sorted recursively. Arrays keep their order, and strings differ from numbers.
2. Mask incoming arguments just as the recorder does. Different secrets can map to the same `[REDACTED]` placeholder. This is unsuitable for testing authorization.
3. Consume the next matching entry in request order. A miss or exhausted queue returns `-32004` without consuming anything. Other tools and inputs have their own independent queues.
4. Restart `spool replay` for a fresh set of queues. The viewer’s **Replay** tab starts at the selected call; **Reset** restarts there. The bot’s `spool_replay` performs a fresh lookup from the supplied ID on every invocation.

`spool diff` pairs identical requests first, including FIFO matches for duplicates. It then pairs remaining calls to the same tool in request order. These second-pass matches may have different arguments; inspect the arguments before interpreting a status change. Remaining rows are additions and removals.

`fixed` means a failed response became successful. `regressed` is the reverse. `changed` means the input or response changed without flipping success. `same` ignores IDs, timestamps, metadata outside the outcome, and ordering across independent queues. Comparisons cover calls, not changes to unused schemas. `--json` returns zero-based indices, change flags, duration deltas and counts without argument or response values. The browser shows the actual changed fields using JSON Pointer paths.

### Diagnosing a replay mismatch

`spool diagnose FIXTURE REQUESTS` starts a fresh replay. It tries the requests in their supplied order and stops at the first miss. REQUESTS can be another Spool recording or a JSON array of up to 2,000 `{"name":"tool","arguments":{}}` entries within 8 MiB. Each replay key uses only the tool name and arguments. Omitting `arguments` supplies `{}`. A recording also supplies the attempted call ID for the report.

A diagnosis distinguishes a tool without recorded calls, different arguments and an exhausted queue of exact matches. A matching tool failure or recorded RPC error counts as a consumed attempt, including a recorded error with code `-32004`.

For different arguments, Spool compares the masked request with each distinct set of masked recorded arguments for the same tool. Each changed value or JSON type contributes one difference. An extra or absent member or subtree also counts once. Arrays compare by index. Ties prefer a queue with an unused attempt, then the earliest representative call in fixture order. A queue's representative is its next unused call, or its last call when exhausted.

`--json` returns `matchedIds` in consumption order, the number of unused fixture calls and `firstMismatch` (or `null`). A mismatch includes the one-based request number, its source call ID when available, masked arguments, and all remaining fixture IDs and tool names in recording order. The closest queue includes its full arguments, up to eight differing JSON Pointers with values, the total difference count and its used and remaining IDs. If a hand-authored fixture still contains an unmasked credential, the preview masks it and disables retry with those displayed arguments. Review private identifiers and free text before sharing diagnostics.

```js
import { diagnoseReplay, readTrace } from 'spool-mcp'

const report = diagnoseReplay(readTrace('fixture.spool.html'), readTrace('agent-run.spool.json'))
if (report.firstMismatch) {
  const { requestNumber, name, reason, closest } = report.firstMismatch
  console.log(requestNumber, name, reason, closest?.differences, closest?.remainingIds)
}
```

`createReplay(trace).call(name, args, onMismatch)` delivers the same masked snapshot to a local observer on each miss for which it is supplied. The observer can inspect it and a later call can use an available attempt. With `spool replay TRACE --diagnose`, the first miss is printed to the server's stderr. The MCP client receives the usual replay error.

### Extending a fixture

`spool extend FIXTURE RECORDING` previews a combined fixture. Both inputs must contain recorded outcomes and may be Spool JSON or standalone HTML. Each recording starts at the first attempt for each distinct tool name and masked argument object. Spool pairs those attempts in order, even when independent calls occur in a different order. A longer queue contributes its extra attempts. An equal attempt reuses the base call, including a recorded tool failure or RPC error.

If overlapping attempts require different outcomes, the preview shows their IDs and the first differing JSON Pointer. Spool also checks the recorded tool definitions for names used by the incoming path. A difference in a shared definition is a conflict because the server advertises one definition per name. The preview includes proposed additions alongside all conflicts. A conflict exits **1** and leaves the output path untouched.

A compatible extension keeps the base calls, IDs, peers and catalog. It appends missing exchanges in incoming request order and imports any missing definitions used by that path. New calls receive the next free `ext-N` ID. Their timeline starts at the end of the base recording and retains their observed durations and relative offsets. Each added call also keeps its original recording offset in `sourceStartMs`, shown by `spool inspect`, the debugger and the read-only Bot timeline. This combined timeline represents separate sessions. Start a fresh replay for each path.

Incoming arguments, outcomes and imported definitions go through the recorder's masking. Added calls carry their edited flag and omit incoming correlation IDs and extra call metadata. An extension drops saved decision and field evidence. An already covered path yields the original fixture. Review the base recording and retained payloads before sharing.

Before returning a fixture, Spool replays both request sequences in memory and checks every response. An unreplayable base, malformed recording or combined trace over the format limits exits **1**. Use `spool verify combined.spool.html` for the additional SDK protocol checks. With `--json`, stdout contains the status (`extended`, `covered`, or `conflict`), call ID mappings, added tool names and conflict locations. Use `-o` for the fixture itself.

```js
import { extendFixture, readTrace } from 'spool-mcp'

const result = extendFixture(readTrace('base.spool.html'), readTrace('retry.spool.json'))
if (result.status === 'conflict') {
  for (const conflict of result.conflicts) console.log(conflict.name, conflict.path)
} else {
  console.log(result.fixture.calls.length, result.added)
}
```

## Saved decision trials

A successful [decision search](decisions.md) adds an optional `decisionEvidence` object to the proof. `changed` lists zero-based positions in `calls` where the reference had a different outcome. Each trial identifies the positions substituted together, how many calls the policy consumed, and whether its decision matched the first recording (`baseline`), the second (`target`) or neither (`other`). For example, with two changed responses:

```json
{
  "version": 1,
  "changed": [1, 9],
  "trials": [
    { "indices": [1], "calls": 10, "outcome": "baseline" },
    { "indices": [9], "calls": 10, "outcome": "target" }
  ]
}
```

The history contains 1–128 trials in the same order as the search, with the first target match last. That trial's positions must refer to edited calls. The four control runs and final confirmation are outside the list. `spool_evidence` returns pages of 20 trials using the report's call IDs. New edits and single-call exports drop the history.

The validator checks structure, ordering and bounds. A file author can invent outcomes. Reproduce the search before relying on a third party's finding.

## Saved field findings

A successful `pinpoint` fork carries `fieldEvidence`. In the release example it identifies the three edits that reached READY.

```json
{
  "version": 1,
  "candidates": 7,
  "trials": 52,
  "edits": [
    { "id": "10", "op": "remove", "path": "/result/isError" },
    { "id": "10", "op": "replace", "path": "/result/structuredContent/pinned" },
    { "id": "10", "op": "add", "path": "/result/structuredContent/valid" }
  ]
}
```

Each `id` identifies an edited call in the saved fork. Paths are JSON Pointers into its outcome envelope. A path escapes `~` as `~0` and `/` as `~1`. The empty pointer represents an entire result/error switch. Added and replaced paths are present in the fork. A removed member is absent from its parent. The viewer renders the author's finding as data.

The counts describe the number of distinct candidate edits and the number of subsets tested through the first match. Four control runs and one confirmation run are additional. The saved finding omits the reference payload, discarded field names, decisions and policy code. Review winning path names as well as the retained recording before sharing. A new edit or single-call export drops the finding. A proof contains one search's evidence, either `decisionEvidence` or `fieldEvidence`.

## Privacy and limits

- The viewer reads JSON directly or extracts the text between `<script type="application/json" id="spool-trace">` and `</script>`. Writers escape `<` in JSON. Importing a report never executes its scripts. A report opened directly is an executable HTML document; use a trusted viewer for external files.
- The recorder masks common credential fields, token formats, headers, query parameters, environment assignments and JSON embedded in text. Sensitive schema defaults and examples may be removed. It can miss secrets in free text, private identifiers, binary content, uncommon formats or field names. Results can include embedded resources. Treat every file as sensitive.
- Full reports retain the saved data. Opening or packing an existing file does not scrub it again. Forking masks the replacement. `redactions` is a best-effort count; isolated files and forks count remaining `[REDACTED]` markers. Single-call export keeps the selected call, its matching tool definition, the capture date and both peers’ names and versions. It drops request correlation IDs and rebases the call to `startMs: 0`.
- With `--trace-ids`, only `gen_ai.conversation.id` and `gen_ai.tool.call.id` are copied from request `_meta` to `call.correlation.conversationId` and `call.correlation.toolCallId`. These can link users and conversations. Spool accepts up to 128 characters from `A–Z`, `a–z`, `0–9`, `_`, `.`, `:`, `-`. Other content, including result metadata, still requires review.
- `spool otel` creates a fresh trace with a `spool.session` root and one client span per call, using the recording’s wall clock and offsets. It includes tool names, failure classes, optional correlation IDs and an edited flag for forks. It omits arguments, payloads, schema descriptions and error messages. It writes to stdout without contacting a collector.
- Files must be new. The recorder reserves its path exclusively with mode `0600` on Unix, then replaces snapshots atomically. Use a private directory. A `{session}` placeholder expands to the timestamp and process ID. The child inherits the parent environment. Never capture an untrusted command.
- Limits: 2,000 calls, 256 listed tools, 40 levels of nesting, 8 MiB of compact trace JSON, 8 MiB per observed line, 8 MiB of pending request data, and 49 MiB for a report including HTML escaping. Oversized traffic is still forwarded. The CLI warns on a capture limit. Malformed or incomplete messages are skipped. After input EOF the child has five seconds to exit before termination begins.
- `spool verify` checks the recording through a real SDK client. A trace can pass structural validation and still fail SDK checks, for example if masking changed a value required by an output schema. A successful verification establishes replayability of captured exchanges, not completeness of a session.
- `spool bot` pages the timeline in groups of 25. Large responses return a `jsonChunk` string and `nextOffset`; repeat the request with `offset` until `nextOffset` is `null` and concatenate the chunks before parsing. Offsets count JavaScript string units.
- The optional Grok Responses client sets `store: false`, carries previous output items forward for reasoning continuity, and caps the default run at six requests and 32 function calls. Requests time out after 60 seconds each. Limits are 12 MiB per request and 2 MiB per decoded response. Provider privacy policies still apply.
