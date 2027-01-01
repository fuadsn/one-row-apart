import assert from 'node:assert/strict'
import test from 'node:test'
import { createReplay, diagnoseReplay, extendFixture, readTrace, validateTrace } from 'spool-mcp'

const release = readTrace(new URL('../examples/release.spool.json', import.meta.url))
const branch = readTrace(new URL('../examples/retry-branch.json', import.meta.url))
const ok = { result: { content: [] } }
const toolError = { result: { content: [], isError: true } }
const rpcError = { error: { code: -32004, message: 'A recorded RPC failure', data: { why: 'busy' } } }
const tool = name => ({ name, inputSchema: { type: 'object' } })
const call = (id, name, args, response = ok, startMs = 10) =>
  ({ id, name, args, startMs, durationMs: 5, ...response })
const trace = (calls, tools = []) => ({ ...release, calls, tools, redactions: 0 })

function checkReplies(fixture, source) {
  const ids = []
  const replay = createReplay(fixture, id => ids.push(id))
  for (const call of source.calls) {
    const reply = replay.call(call.name, call.args)
    assert.deepEqual(reply, call.error ? { error: call.error } : { result: call.result })
  }
  assert.equal(ids.length, source.calls.length)
  return ids
}

test('extends the diagnosed demo branch, retaining both versions and the original retry', () => {
  assert.equal(diagnoseReplay(release, branch).firstMismatch.requestId, '3')
  const { fixture, ...report } = extendFixture(release, branch)
  assert.equal(report.status, 'extended')
  assert.deepEqual(report.reused.map(row => row.fixtureId), ['2', '4', '6'])
  assert.deepEqual(report.added, [{ sourceId: '3', fixtureId: 'ext-1', name: 'check_dependency' }])
  assert.deepEqual(fixture.calls.slice(0, 10), release.calls)
  assert.deepEqual(checkReplies(fixture, release), release.calls.map(call => call.id))
  assert.deepEqual(checkReplies(fixture, branch), ['2', '4', 'ext-1', '6'])
  assert.equal(fixture.calls.at(-1).result.structuredContent.version, '4.3.2')
  assert.equal(fixture.calls.at(-1).sourceStartMs, branch.calls[2].startMs)
  const again = extendFixture(fixture, branch)
  assert.equal(again.status, 'covered')
  assert.deepEqual(again.fixture, fixture)
})

test('extends FIFO prefixes, independently reordered queues, new inputs and new tools', () => {
  const original = JSON.parse('{"__proto__":{"v":1},"list":[1,2]}')
  const reordered = JSON.parse('{"list":[1,2],"__proto__":{"v":1}}')
  const base = trace([
    call('ext-1', 'read', original, rpcError),
    call('b', 'other', {}),
    call('ext-3', 'read', original, toolError, 25),
  ], [tool('read'), tool('other')])
  const incoming = trace([
    call('other', 'other', {}), call('rpc', 'read', reordered, rpcError),
    call('failure', 'read', original, toolError), call('success', 'read', original, ok, 100),
    call('new', 'list', {}, ok, 101), call('array', 'read', { ...original, list: [2, 1] }, ok, 102),
    call('fourth', 'read', original, rpcError, 108),
  ], [tool('list'), tool('unused')])
  const snapshots = structuredClone([base, incoming])
  const report = extendFixture(base, incoming)
  assert.equal(report.status, 'extended')
  assert.deepEqual(report.reused.map(row => row.fixtureId), ['b', 'ext-1', 'ext-3'])
  const ids = ['ext-2', 'ext-4', 'ext-5', 'ext-6']
  assert.deepEqual(report.added.map(row => row.fixtureId), ids)
  assert.deepEqual(report.fixture.calls.slice(3).map(row => row.startMs), [30, 31, 32, 38])
  assert.deepEqual(report.fixture.calls.slice(3).map(row => row.sourceStartMs), [100, 101, 102, 108])
  assert.deepEqual(report.fixture.tools.map(t => t.name), ['read', 'other', 'list'])
  assert.deepEqual(report.addedTools, ['list'])
  assert.deepEqual(checkReplies(report.fixture, incoming), ['b', 'ext-1', 'ext-3', ...ids])
  assert.deepEqual(checkReplies(report.fixture, base), ['ext-1', 'b', 'ext-3'])
  assert.deepEqual([base, incoming], snapshots)
})

test('conflicting FIFO outcomes and catalog entries report pointers and preclude a partial fixture', () => {
  const response = value => ({ result: { content: [], structuredContent: { 'a/b~c': [value] } } })
  const base = trace([call('A', 'read', {}, ok), call('B', 'read', {}, response('private left'))], [tool('read')])
  const incoming = trace([
    call('1', 'new', {}), call('2', 'read', {}, ok), call('3', 'read', {}, response('private right')),
  ], [{ ...tool('read'), description: 'private description' }])
  const { fixture, ...preview } = extendFixture(base, incoming)
  assert.equal(fixture, null)
  assert.equal(preview.status, 'conflict')
  assert.deepEqual(preview.added.map(row => row.sourceId), ['1'])
  assert.deepEqual(preview.reused.map(row => row.fixtureId), ['A'])
  assert.deepEqual(preview.conflicts, [
    { kind: 'outcome', sourceId: '3', fixtureId: 'B', name: 'read', path: '/result/structuredContent/a~1b~0c/0' },
    { kind: 'tool-definition', name: 'read', path: '/description' },
  ])
  assert.doesNotMatch(JSON.stringify(preview), /private/)
  assert.equal(extendFixture(trace([call('a', 't', {}, rpcError)]), trace([call('a', 't', {}, ok)])).status, 'conflict')
})

test('masks imported data and copies only the source exchanges and used tool definitions', () => {
  const base = trace([call('base', 'login', { token: '[REDACTED]' })])
  base.calls[0].edited = true
  base.calls[0].correlation = { conversationId: 'base-conversation' }
  base.decisionEvidence = { version: 1, changed: [0], trials: [{ indices: [0], calls: 1, outcome: 'target' }] }
  base.redactions = 1
  const definition = { name: 'fetch', inputSchema: {
    type: 'object', properties: { apiKey: { type: 'string', default: 'private default' } },
  } }
  const incoming = trace([
    call('1', 'login', { token: 'private match' }),
    { ...call('2', 'fetch', { apiKey: 'private request' }, { error: {
      code: -32001, message: 'Offline timeout', data: { password: 'private response' },
    } }), correlation: { toolCallId: 'private-source' }, extra: 'private metadata', edited: true },
  ], [definition, { ...tool('unused'), description: 'private unused definition' }])
  incoming.server = { name: 'private-server', version: '2' }
  const result = extendFixture(base, incoming)
  assert.equal(result.status, 'extended')
  assert.deepEqual(result.reused.map(row => row.fixtureId), ['base'])
  assert.equal(result.fixture.redactions, 3)
  assert.equal(result.fixture.calls[1].edited, true)
  assert.deepEqual(result.fixture.calls[0].correlation, base.calls[0].correlation)
  assert.ok(!('decisionEvidence' in result.fixture))
  assert.doesNotMatch(JSON.stringify(result), /private/)
  assert.deepEqual(createReplay(result.fixture).call('fetch', { apiKey: 'another request' }).error.data, { password: '[REDACTED]' })
  assert.deepEqual(extendFixture(base, trace([])).fixture.decisionEvidence, base.decisionEvidence)
})

test('handles empty paths, catalog-only additions, and a covered prefix with unused base attempts', () => {
  const empty = trace([])
  assert.deepEqual(extendFixture(empty, trace([], [tool('unused')])).fixture, empty)
  const base = trace([call('1', 'read', {}), call('2', 'read', {}, rpcError)])
  const partial = trace([call('x', 'read', {})], [tool('read')])
  const { status, addedTools, fixture } = extendFixture(base, partial)
  assert.equal(status, 'extended')
  assert.deepEqual(addedTools, ['read'])
  assert.deepEqual(fixture.calls, base.calls)
  assert.equal(extendFixture(fixture, partial).status, 'covered')
  const imported = extendFixture(empty, partial).fixture
  assert.deepEqual(imported.calls[0], { ...partial.calls[0], id: 'ext-1', sourceStartMs: 10, startMs: 0 })
  assert.equal(extendFixture(empty, imported).fixture.calls[0].sourceStartMs, 10)
  assert.throws(() => validateTrace(trace([{ ...partial.calls[0], sourceStartMs: -1 }])), /Invalid trace entry/)
})

test('rejects invalid recordings, unreplayable base arguments, and combined fixtures over the format limits', () => {
  const one = trace([call('1', 'new', {})])
  assert.throws(() => extendFixture(one, [{ name: 'new' }]), /Spool v1/)
  const raw = trace([call('private-id', 'read', { token: 'private value' })])
  assert.throws(() => extendFixture(raw, one), /Cannot reproduce call 1 of the base fixture/)
  const full = trace(Array.from({ length: 2000 }, (_, i) => call(String(i), 'same', {})))
  assert.throws(() => extendFixture(full, one), /2,000 calls/)
  const catalog = trace([], Array.from({ length: 256 }, (_, i) => tool('t' + i)))
  assert.throws(() => extendFixture(catalog, { ...one, tools: [tool('new')] }), /256 tools/)
  assert.equal(validateTrace(full).calls.length, 2000)
})
