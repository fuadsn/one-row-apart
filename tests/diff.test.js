import assert from 'node:assert/strict'
import test from 'node:test'
import { compareTraces } from '../src/diff.js'

const ok = { result: { content: [] } }
const toolError = { result: { content: [], isError: true } }
const rpcError = { error: { code: -32603, message: 'Private timeout details' } }

const call = (name, args = {}, outcome = ok, startMs = 0, durationMs = 5) =>
  ({ name, args, ...outcome, startMs, durationMs })
const trace = (...calls) => ({
  format: 'spool/1',
  createdAt: '2026-12-30T00:00:00.000Z',
  client: { name: 'client', version: '1' },
  server: { name: 'server', version: '1' },
  tools: [],
  redactions: 0,
  calls: calls.map((entry, i) => ({ id: String(i), ...entry })),
})
const row = (before, after, kind = 'same', argsChanged = false, outputChanged = false, durationDeltaMs = 0) =>
  ({ before, after, kind, argsChanged, outputChanged, durationDeltaMs })
const summary = counts => ({
  same: 0, changed: 0, fixed: 0, regressed: 0, added: 0, removed: 0, elapsedDeltaMs: 0, ...counts,
})

test('exact matches ignore object order, IDs and timing without exposing payloads', () => {
  const keyOrder = JSON.parse('{"__proto__":{"z":1,"a":2},"input":[{"b":false,"a":null},1]}')
  const reordered = JSON.parse('{"input":[{"a":null,"b":false},1],"__proto__":{"a":2,"z":1}}')
  const before = trace(
    call('__proto__', keyOrder, { result: { content: [], structuredContent: { z: 1, a: 2 } } }, 4, 9),
    call('status', {}, ok, 5, 25),
  )
  const after = trace(
    { ...call('__proto__', reordered, { result: { structuredContent: { a: 2, z: 1 }, content: [] } }, 4, 11), id: 'new' },
    call('status', {}, ok, 8, 10),
  )
  const original = structuredClone([before, after])
  assert.deepEqual(compareTraces(before, after), {
    rows: [row(0, 0, 'same', false, false, 2), row(1, 1, 'same', false, false, -15)],
    summary: summary({ same: 2, elapsedDeltaMs: -12 }),
  })
  assert.deepEqual([before, after], original)
})

test('reordered parallel calls match by tool and input rather than index', () => {
  const west = call('region_health', { region: 'west' })
  const east = call('region_health', { region: 'east' })
  const ci = call('build_check', { region: 'west' })
  assert.deepEqual(compareTraces(trace(west, east, ci), trace(ci, west, east)), {
    rows: [row(0, 1), row(1, 2), row(2, 0)],
    summary: summary({ same: 3 }),
  })
})

test('duplicate retry inputs match FIFO regardless of outcome or call ID', () => {
  const retry = outcome => call('check_dependency', { version: '1' }, outcome)
  assert.deepEqual(compareTraces(
    trace(retry(rpcError), retry(ok), retry(toolError)),
    trace(retry(ok), retry(toolError), retry(rpcError)),
  ), {
    rows: [
      row(0, 0, 'fixed', false, true),
      row(1, 1, 'regressed', false, true),
      row(2, 2, 'changed', false, true),
    ],
    summary: summary({ fixed: 1, regressed: 1, changed: 1 }),
  })
})

test('leftover inputs pair FIFO by name only after all exact matches are reserved', () => {
  const read = (ids, outcome) => call('read', { ids }, outcome)
  assert.deepEqual(compareTraces(
    trace(read([1, 2]), read([3]), read([4], toolError)),
    trace(read([3]), read([2, 1]), read([5])),
  ), {
    rows: [row(0, 1, 'changed', true), row(1, 0), row(2, 2, 'fixed', true, true)],
    summary: summary({ same: 1, changed: 1, fixed: 1 }),
  })
})

test('compares RPC error data structurally and preserves output array order', () => {
  const error = data => call('rpc', {}, { error: { ...rpcError.error, data } })
  const result = (...messages) => call('read', {}, {
    result: { content: messages.map(text => ({ type: 'text', text })) },
  })
  assert.deepEqual(compareTraces(
    trace(error({ a: 1, b: 2 }), error({ a: 1 }), result('first', 'second')),
    trace(error({ b: 2, a: 1 }), error({ a: 2 }), result('second', 'first')),
  ), {
    rows: [row(0, 0), row(1, 1, 'changed', false, true), row(2, 2, 'changed', false, true)],
    summary: summary({ same: 1, changed: 2 }),
  })
})

test('unequal call counts yield stable removals and additions with no deltas', () => {
  const keep = call('keep')
  const remove = call('remove')
  const add = call('add')
  assert.deepEqual(compareTraces(trace(remove, keep, keep, remove), trace(add, keep, add)), {
    rows: [
      row(0, null, 'removed', false, false, null),
      row(1, 1),
      row(2, null, 'removed', false, false, null),
      row(3, null, 'removed', false, false, null),
      row(null, 0, 'added', false, false, null),
      row(null, 2, 'added', false, false, null),
    ],
    summary: summary({ same: 1, added: 2, removed: 3 }),
  })
  assert.deepEqual(compareTraces(trace(), trace()), { rows: [], summary: summary() })
})

test('aligns 2,000 calls with long retry queues and leftover input queues', () => {
  const before = trace(...Array.from({ length: 2000 }, (_, i) => call('read', { id: i % 2 })))
  const after = trace(...Array.from({ length: 2000 }, (_, i) => call('read', { id: i < 1000 ? 2 : 0 })))
  const diff = compareTraces(before, after)
  assert.deepEqual(diff.summary, summary({ same: 1000, changed: 1000 }))
  assert.equal(diff.rows.length, 2000)
  for (let i = 0; i < 1000; i++) {
    assert.deepEqual(diff.rows[i * 2], row(i * 2, i + 1000))
    assert.deepEqual(diff.rows[i * 2 + 1], row(i * 2 + 1, i, 'changed', true))
  }
})
