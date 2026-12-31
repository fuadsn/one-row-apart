import assert from 'node:assert/strict'
import test from 'node:test'
import { createReplay, explainDecision, forkTrace, isolate, parseTrace, pinpointDecision, readTrace, validateTrace } from 'spool-mcp'
import { releaseDecision } from 'spool-mcp/policy'
import { pinpointRelease } from '../examples/passing.js'

const demo = new URL('../examples/release.spool.json', import.meta.url)
const result = structuredContent => ({ result: { content: [], structuredContent } })
const call = (id, args, response) => ({ id, name: 'read', args, startMs: 2, durationMs: 7, ...response })
const trace = (...calls) => ({
  format: 'spool/1', createdAt: '2026-12-31T00:00:00Z', redactions: 0,
  client: { name: 'test', version: '1' }, server: { name: 'fixture', version: '1' },
  tools: [{ name: 'read', inputSchema: { type: 'object' } }], calls,
})
const field = (id, op, path) => ({ id, op, path })

test('the release flips with exactly three of the seven pin edits and the saved fork replays', async () => {
  const before = readTrace(demo)
  const report = await pinpointRelease(before)
  assert.equal(report.status, 'found')
  assert.deepEqual([report.before, report.after], ['hold', 'ready'])
  const edits = [
    field('10', 'remove', '/result/isError'),
    field('10', 'replace', '/result/structuredContent/pinned'),
    field('10', 'add', '/result/structuredContent/valid'),
  ]
  assert.deepEqual(report.sufficient, edits)
  assert.deepEqual(report.trials.at(-1).indices.map(i => report.candidates[i]), edits)
  assert.equal(report.trials.filter(t => t.indices.length === 1).length, 7)
  assert.equal(report.trials.filter(t => t.indices.length === 2).length, 21)
  assert.ok(report.trials.slice(0, -1).every(t => t.decision === 'hold'))
  assert.equal(report.runs, 57)
  const proof = parseTrace(JSON.stringify(report.proof))
  assert.deepEqual(proof.fieldEvidence, { version: 1, candidates: 7, trials: 52, edits })
  const expected = readTrace(demo)
  const target = expected.calls.at(-1)
  target.edited = true
  delete target.result.isError
  target.result.structuredContent.pinned = '2.8.0'
  target.result.structuredContent.valid = true
  assert.deepEqual(proof.calls, expected.calls)
  assert.deepEqual(before, readTrace(demo))
  const replay = createReplay(proof)
  assert.equal((await releaseDecision((name, args) => replay.call(name, args).result)).decision, 'ready')
  assert.equal(replay.remaining(), 0)
})

test('edits across duplicate requests use baseline IDs and escaped pointers, and exclude unused reference data', async () => {
  const one = (value, extra = {}) => result({ ['__proto__']: { 'a/b~': value }, ...extra })
  const two = text => ({ result: { content: [{ type: 'text', text: 'fixed' }, { type: 'text', text }] } })
  const before = trace(call('first', {}, one(0)), call('unread', { slot: 1 }, result({})), call('second', {}, two('wait')))
  const after = trace(call('ref-a', {}, one(1, { REJECTED_FIELD: 'REJECTED_VALUE' })),
    call('ref-b', {}, two('go')), call('ref-c', { slot: 1 }, result({ note: 'REFERENCE_ONLY' })))
  const snapshot = structuredClone([before, after])
  const decide = async read => {
    const first = await read('read')
    const second = await read('read')
    return first.structuredContent.__proto__['a/b~'] && second.content[1].text === 'go' ? 'PRIVATE_LABEL' : 'hold'
  }
  const report = await pinpointDecision(before, after, decide)
  assert.deepEqual(report.sufficient, [
    field('first', 'replace', '/result/structuredContent/__proto__/a~1b~0'),
    field('second', 'replace', '/result/content/1/text'),
  ])
  const proof = report.proof
  assert.doesNotMatch(JSON.stringify(proof), /REJECTED|REFERENCE_ONLY|PRIVATE_LABEL|ref-[abc]/)
  assert.equal(proof.calls[1], before.calls[1])
  assert.equal(Object.hasOwn(proof.calls[0].result.structuredContent, '__proto__'), true)
  assert.equal({}['a/b~'], undefined)
  assert.deepEqual([before, after], snapshot)
})

test('resized arrays, new subtrees and changed MCP block types each stay together', async () => {
  const before = trace(call('a', {}, {
    result: { content: [{ type: 'text', text: 'before' }], structuredContent: { slots: [0], remove: null } },
  }))
  const after = trace(call('b', {}, {
    result: { content: [{ type: 'image', data: 'AA==', mimeType: 'image/png' }],
      structuredContent: { slots: [0, 3], new: { value: null } } },
  }))
  const decide = async read => {
    const { content, structuredContent: s } = await read('read')
    return content[0].type === 'image' && s.slots.length === 2 && s.new?.value === null && !Object.hasOwn(s, 'remove')
  }
  const report = await pinpointDecision(before, after, decide)
  assert.deepEqual(report.sufficient, [
    field('a', 'replace', '/result/content/0'),
    field('a', 'add', '/result/structuredContent/new'),
    field('a', 'remove', '/result/structuredContent/remove'),
    field('a', 'replace', '/result/structuredContent/slots'),
  ])
  assert.equal(report.trials.length, 15)
  assert.deepEqual(report.proof.calls[0].result, after.calls[0].result)
})

test('root switches preserve RPC semantics and mask copied values, while two RPC errors can differ in a single field', async () => {
  const before = trace(call('c', {}, result({})))
  const after = trace(call('rpc', {}, { error: { code: -32100, message: 'retry', data: { delay: 5, token: 'raw-value' } } }))
  const decide = async read => {
    try { await read('read'); return false } catch (error) { return error.data.delay === 5 }
  }
  const switched = await pinpointDecision(before, after, decide)
  assert.deepEqual(switched.sufficient, [field('c', 'replace', '')])
  assert.equal(switched.proof.calls[0].error.data.token, '[REDACTED]')
  assert.equal(switched.proof.redactions, 1)
  assert.ok(!Object.hasOwn(switched.proof.calls[0], 'result'))
  const prior = trace(call('c', {}, { error: { code: -32101, message: 'keep', data: { delay: 2 } } }))
  const report = await pinpointDecision(prior, after, decide)
  assert.deepEqual(report.sufficient, [field('c', 'replace', '/error/data/delay')])
  assert.deepEqual(report.proof.calls[0].error, { code: -32101, message: 'keep', data: { delay: 5 } })
  const reversed = await pinpointDecision(after, before, decide)
  assert.deepEqual(reversed.sufficient, [field('rpc', 'replace', '')])
  assert.deepEqual(reversed.proof.calls[0].result, before.calls[0].result)
})

test('budget, controls, masking and replay mismatches cannot yield a false field finding', async () => {
  const before = trace(call('a', {}, result({ value: 0 })))
  const after = trace(call('b', {}, result({ note: true, value: 1 })))
  const readValue = async read => (await read('read')).structuredContent.value
  const limited = await pinpointDecision(before, after, readValue, { maxTrials: 1 })
  assert.equal(limited.status, 'limit')
  assert.equal(limited.trials.length, 1)
  assert.equal(limited.proof, null)
  assert.deepEqual(limited.sufficient, [])
  const unchanged = await pinpointDecision(before, after, () => false)
  assert.equal(unchanged.status, 'unchanged')
  assert.equal(unchanged.runs, 4)
  assert.equal(unchanged.proof, null)
  let count = 0
  await assert.rejects(pinpointDecision(before, after, () => ++count), /Unstable decision/)
  await assert.rejects(pinpointDecision(before, after, () => ++count, { maxTrials: 0 }), /maxTrials/)
  await assert.rejects(pinpointDecision(before, after, async read => {
    await read('unknown').catch(() => {})
    return false
  }), /unrecorded tool call/)
  const masked = trace(call('b', {}, result({ secret: 'private-input' })))
  await assert.rejects(pinpointDecision(before, masked, async read =>
    (await read('read')).structuredContent.secret === 'private-input'), /masked substitutions/)
  await assert.rejects(pinpointDecision(before, trace(call('b', { x: 1 }, result({}))), readValue), /same requests/)
  const many = Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [String(i), i]))
  await assert.rejects(pinpointDecision(before, trace(call('b', {}, result(many))),
    () => assert.fail('oversized candidate set ran the policy')), /2,000 field edits/)
})

test('field evidence is checked on import and expires when the fork changes or is isolated', async () => {
  const before = readTrace(demo)
  const { proof } = await pinpointRelease(before)
  for (const mutate of [
    e => { e.edits[0].id = 'unknown' },
    e => { e.edits[0].path = '/args/version' },
    e => { e.edits[0].path = '/result/~2' },
    e => { e.edits[0].path = '/result/content/3' },
    e => { e.edits[1].path = '/result/structuredContent/missing' },
    e => { e.edits[1].path = '/result/structuredContent' },
    e => { e.edits[2] = e.edits[1] },
    e => { e.edits[1].op = 'remove' },
    e => { e.edits[0].extra = 'private' },
    e => { e.trials = 1 },
    e => { e.candidates = 2001 },
  ]) {
    const invalid = structuredClone(proof)
    mutate(invalid.fieldEvidence)
    assert.throws(() => validateTrace(invalid), /Invalid field evidence/)
  }
  assert.equal(isolate(proof, proof.calls.at(-1)).fieldEvidence, undefined)
  assert.equal(forkTrace(proof, '1', result({})).fieldEvidence, undefined)
  const decide = async read => (await releaseDecision(read)).decision
  const whole = (await explainDecision(proof, before, decide)).proof
  assert.equal(whole.fieldEvidence, undefined)
  assert.ok(whole.decisionEvidence)
  const fresh = (await pinpointDecision(whole, proof, decide)).proof
  assert.equal(fresh.decisionEvidence, undefined)
  assert.ok(fresh.fieldEvidence)
})
