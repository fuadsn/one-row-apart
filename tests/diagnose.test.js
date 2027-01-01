import assert from 'node:assert/strict'
import test from 'node:test'
import { createReplay, diagnoseReplay, readTrace } from 'spool-mcp'
import requests from '../examples/retry-requests.json' with { type: 'json' }

const release = readTrace(new URL('../examples/release.spool.json', import.meta.url))
const lookup = args => ({ name: 'lookup', arguments: args })
const fixture = calls => ({
  format: 'spool/1', createdAt: release.createdAt, client: release.client, server: release.server,
  tools: [], redactions: 0, calls: calls.map((call, i) => ({
    id: String(i + 1), name: 'lookup', args: {}, startMs: i, durationMs: 1,
    ...(call.error ? {} : { result: { content: [{ type: 'text', text: 'private result' }] } }),
    ...call,
  })),
})

test('finds the first divergent retry, snapshots remaining attempts and stops before later requests', () => {
  const before = structuredClone(requests)
  const report = diagnoseReplay(release, requests)
  assert.equal(report.ok, false)
  assert.equal(report.requestCount, 4)
  assert.deepEqual(report.matchedIds, ['2', '4'])
  assert.equal(report.remaining, 8)
  const miss = report.firstMismatch
  assert.equal(miss.requestNumber, 3)
  assert.equal(miss.reason, 'arguments')
  assert.deepEqual(miss.arguments, requests[2].arguments)
  assert.deepEqual(miss.closest, {
    id: '5', arguments: requests[1].arguments, distance: 1, canRetry: true,
    differences: [{ path: '/version', requested: '4.3.2', recorded: '4.3.1' }],
    usedIds: ['4'], remainingIds: ['5'],
  })
  assert.deepEqual(miss.remaining.map(c => c.id), ['1', '3', '5', '6', '7', '8', '9', '10'])
  assert.deepEqual(requests, before)
  const corrected = structuredClone(requests)
  corrected[2].arguments = miss.closest.arguments
  assert.deepEqual(diagnoseReplay(release, corrected), {
    format: 'spool-diagnosis/1', ok: true, requestCount: 4, matchedIds: ['2', '4', '5', '6'],
    firstMismatch: null, remaining: 6,
  })
})

test('independent requests can reorder and recorded RPC failures with the mismatch code are matches', () => {
  const trace = fixture([
    { id: 'rpc', error: { code: -32004, message: 'private RPC failure' } },
    { id: 'retry' }, { id: 'other', name: 'status' },
  ])
  const run = fixture([{ id: 'a', name: 'status' }, { id: 'b' }, { id: 'c' }, { id: 'extra' }])
  const report = diagnoseReplay(trace, run)
  assert.deepEqual(report.matchedIds, ['other', 'rpc', 'retry'])
  assert.equal(report.firstMismatch.requestId, 'extra')
  assert.equal(report.firstMismatch.requestNumber, 4)
  assert.equal(report.firstMismatch.reason, 'exhausted')
  assert.deepEqual(report.firstMismatch.closest, {
    id: 'retry', arguments: {}, distance: 0, differences: [], usedIds: ['rpc', 'retry'], remainingIds: [], canRetry: false,
  })
  assert.deepEqual(report.firstMismatch.remaining, [])
  assert.doesNotMatch(JSON.stringify(report), /private/)
  assert.deepEqual(diagnoseReplay(trace, []).matchedIds, [])
  assert.equal(diagnoseReplay(trace, []).ok, true)
})

test('ranks same-tool queues by structural differences and reports missing, extra and type changes at JSON Pointers', () => {
  const selected = JSON.parse('{"__proto__":{"x":1},"a/b~c":[1,"2"],"absent":null}')
  const attempted = JSON.parse('{"__proto__":{"x":1},"a/b~c":["1",2],"onlyHere":{"deep":true}}')
  const far = { a: 1, b: 2, c: 3, d: 4, e: 5 }
  const trace = fixture([{ args: far }, { args: attempted, name: 'another-tool' }, { args: selected }])
  const { closest } = diagnoseReplay(trace, [lookup(attempted)]).firstMismatch
  assert.equal(closest.id, '3')
  assert.deepEqual(closest.arguments, selected)
  assert.equal(closest.distance, 4)
  assert.deepEqual(closest.differences, [
    { path: '/a~1b~0c/0', requested: '1', recorded: 1 },
    { path: '/a~1b~0c/1', requested: 2, recorded: '2' },
    { path: '/absent', recorded: null },
    { path: '/onlyHere', requested: { deep: true } },
  ])
  const proto = diagnoseReplay(trace, [lookup({ ...selected, ['__proto__']: { x: 2 } })])
  assert.deepEqual(proto.firstMismatch.closest.differences, [{ path: '/__proto__/x', requested: 2, recorded: 1 }])
})

test('ties prefer available attempts in fixture order, and an exhausted exact queue never falls through', () => {
  const a = { q: 'a' }, b = { q: 'b' }, c = { q: 'c' }
  const trace = fixture([{ id: 'z', args: a }, { id: 'y', args: b }, { id: 'x', args: a }])
  const closest = args => diagnoseReplay(trace, args.map(lookup)).firstMismatch.closest
  assert.equal(closest([c]).id, 'z')
  assert.equal(closest([a, c]).id, 'y')
  assert.equal(closest([a, b, c]).id, 'x')
  const exhausted = diagnoseReplay(trace, [b, b].map(lookup)).firstMismatch
  assert.equal(exhausted.reason, 'exhausted')
  assert.deepEqual(exhausted.closest.usedIds, ['y'])
  assert.deepEqual(exhausted.closest.remainingIds, [])
  assert.deepEqual(exhausted.remaining.map(c => c.id), ['z', 'x'])
})

test('masking applies on both sides of a diagnostic and a snapshot never advances or exposes the replay queues', () => {
  const args = { nested: { token: '[REDACTED]' }, revision: 1 }
  const trace = fixture([{ args }])
  const seen = []
  const replay = createReplay(trace)
  const wrong = { revision: 2, nested: { token: 'private request' } }
  const reply = replay.call('lookup', wrong, miss => seen.push(miss))
  assert.deepEqual(Object.keys(reply.error).sort(), ['code', 'message'])
  assert.equal(replay.remaining(), 1)
  assert.equal(seen[0].closest.canRetry, true)
  assert.doesNotMatch(JSON.stringify(seen), /private/)
  seen[0].arguments.revision = 999
  seen[0].closest.arguments.revision = 999
  seen[0].remaining.length = 0
  assert.equal(wrong.revision, 2)
  replay.call('lookup', { ...wrong, revision: 1 }, miss => seen.push(miss))
  assert.equal(replay.remaining(), 0)
  assert.equal(seen.length, 1)
  const imported = fixture([{ args: { token: 'private recorded input' } }])
  const masked = diagnoseReplay(imported, [lookup({ token: 'private requested input' })]).firstMismatch
  assert.deepEqual(masked.closest.arguments, { token: '[REDACTED]' })
  assert.equal(masked.closest.canRetry, false)
  assert.doesNotMatch(JSON.stringify(masked), /private/)
})

test('no invented candidates for an unrecorded tool or invalid input, including an empty fixture', () => {
  const trace = fixture([{ args: { q: 1 } }])
  const unknown = diagnoseReplay(trace, [{ name: 'unseen', arguments: { apiKey: 'private input' } }]).firstMismatch
  assert.equal(unknown.reason, 'unrecorded-tool')
  assert.deepEqual(unknown.arguments, { apiKey: '[REDACTED]' })
  assert.equal(unknown.closest, null)
  assert.deepEqual(unknown.remaining, [{ id: '1', name: 'lookup' }])
  const replay = createReplay(trace)
  for (const args of [null, [], { n: Infinity }]) {
    let miss
    replay.call('lookup', args, m => { miss = m })
    assert.equal(miss.reason, 'invalid-arguments')
    assert.equal(miss.arguments, null)
    assert.equal(miss.closest, null)
    assert.equal(replay.remaining(), 1)
  }
  assert.deepEqual(diagnoseReplay(fixture([]), [lookup({})]).firstMismatch.remaining, [])
})

test('MCP request metadata stays outside the replay key and the diagnostic', () => {
  const input = fixture([{}])
  const params = { name: 'lookup', _meta: { progressToken: 'private progress' }, task: { ttl: 2500 } }
  const report = diagnoseReplay(input, [params, params])
  assert.deepEqual(report.matchedIds, ['1'])
  assert.equal(report.firstMismatch.reason, 'exhausted')
  assert.doesNotMatch(JSON.stringify(report), /private progress|progressToken|2500/)
})

test('the preview limit never changes the distance or the chosen candidate', () => {
  const args = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['k' + i, i]))
  const trace = fixture([{ args: { ...args, extra: 1 } }, { args }])
  const { closest } = diagnoseReplay(trace, [lookup({})]).firstMismatch
  assert.equal(closest.id, '2')
  assert.equal(closest.distance, 12)
  assert.equal(closest.differences.length, 8)
  assert.deepEqual(closest.arguments, args)
})

test('rejects malformed lists including an invalid entry beyond a miss', () => {
  for (const bad of [null, { name: '' }, { name: 'x', args: {} }, { name: 'x', arguments: [] }]) {
    assert.throws(() => diagnoseReplay(release, [{ name: 'unseen' }, bad]), /Request 2/)
  }
  assert.throws(() => diagnoseReplay(release, Array(2001).fill({ name: 'x' })), /2,000/)
})
