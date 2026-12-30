import assert from 'node:assert/strict'
import test from 'node:test'
import { compareTraces } from '../src/diff.js'
import { validateTrace } from '../src/trace.js'
import { alignResponses, variantTrace } from '../src/variant.js'

const MARK = '[REDACTED]'
const markerCount = trace => JSON.stringify(trace).split(MARK).length - 1
const content = text => ({ content: [{ type: 'text', text }] })
const result = text => ({ result: content(text) })
const error = (code, message, data) => ({ error: { code, message, ...(data && { data }) } })
const call = (id, name, args, outcome, startMs, durationMs, extra = {}) =>
  ({ id, name, args, startMs, durationMs, ...outcome, ...extra })
const trace = calls => {
  const value = {
    format: 'spool/1',
    createdAt: '2026-01-01T00:00:00.000Z',
    client: { name: 'client', version: '1.0.0' },
    server: { name: 'server', version: '1.0.0' },
    tools: [...new Set(calls.map(entry => entry.name))]
      .map(name => ({ name, inputSchema: { type: 'object' } })),
    redactions: 0,
    calls,
  }
  value.redactions = markerCount(value)
  return value
}
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Reflect.ownKeys(value)) deepFreeze(value[key])
  }
  return value
}
const clone = value => structuredClone(value)

test('alignResponses returns only changed responses in baseline order', () => {
  const before = trace([
    call('b0', 'read', { k: 1 }, result('a'), 0, 100),
    call('b1', 'read', { k: 2 }, result('b'), 100, 100),
    call('b2', 'write', { k: 1 }, result('w'), 200, 10),
    call('b3', 'read', { k: 3 }, result('c'), 300, 10),
  ])
  // Reorder independent calls and change every timing, but keep outputs.
  const reordered = trace([
    call('a2', 'read', { k: 2 }, result('b'), 50, 999),
    call('a1', 'read', { k: 1 }, result('a'), 10, 5),
    call('a3', 'write', { k: 1 }, result('w'), 0, 1),
    call('a4', 'read', { k: 3 }, result('c'), 0, 1),
  ])
  deepFreeze(before)
  deepFreeze(reordered)
  assert.deepEqual(alignResponses(before, reordered), [])

  const after = clone(reordered)
  after.calls[0] = { ...after.calls[0], result: content('b2') }
  after.calls[3] = { ...after.calls[3], result: content('c2') }
  deepFreeze(after)

  const rows = alignResponses(before, after)
  assert.deepEqual(rows.map(row => [row.before, row.after]), [[1, 0], [3, 3]])
  for (const row of rows) {
    assert.equal(typeof row.before, 'number')
    assert.equal(typeof row.after, 'number')
    assert.equal(row.outputChanged, true)
    assert.equal(row.argsChanged, false)
  }
  assert.deepEqual(
    rows,
    compareTraces(before, after).rows.filter(row => row.outputChanged),
  )
})

test('alignResponses pairs duplicate requests FIFO and ignores timings', () => {
  const before = trace([
    call('b0', 'dup', { id: 'same' }, result('first'), 0, 10),
    call('b1', 'dup', { id: 'same' }, result('second'), 10, 10),
  ])
  const after = trace([
    call('a0', 'dup', { id: 'same' }, result('first'), 90, 500),
    call('a1', 'dup', { id: 'same' }, result('second'), 0, 1),
  ])
  assert.deepEqual(alignResponses(before, after), [])

  const swapped = clone(after)
  swapped.calls[0].result = content('second')
  swapped.calls[1].result = content('first')
  const rows = alignResponses(before, swapped)
  assert.deepEqual(rows.map(row => [row.before, row.after]), [[0, 0], [1, 1]])
  assert.ok(rows.every(row => row.outputChanged))
})

test('alignResponses rejects changed inputs, missing and extra calls safely', () => {
  const before = trace([
    call('b0', 'read', { secret: 'top-secret-input' }, result('a'), 0, 1),
    call('b1', 'write', { k: 2 }, result('w'), 1, 1),
  ])

  const changed = clone(before)
  changed.calls[0].args.secret = 'changed-secret-value'
  assert.throws(() => alignResponses(before, changed), error => {
    assert.match(error.message, /same requests/)
    assert.ok(!error.message.includes('top-secret-input'))
    assert.ok(!error.message.includes('changed-secret-value'))
    return true
  })

  const missing = clone(before)
  missing.calls.pop()
  assert.throws(() => alignResponses(before, missing), /same requests/)

  const extra = clone(before)
  extra.calls.push(call('x', 'other', { k: 9 }, result('x'), 2, 1))
  assert.throws(() => alignResponses(before, extra), /same requests/)

  const swappedArgs = clone(before)
  swappedArgs.calls[0].args = { secret: 'other-secret' }
  swappedArgs.calls[1] = call('b1', 'read', { secret: 'top-secret-input' }, result('a'), 1, 1)
  assert.throws(() => alignResponses(before, swappedArgs), /same requests/)
})

const variantFixture = () => {
  const before = trace([
    call('id-0', 'read', { k: 1 }, result('old zero [REDACTED]'), 0, 10, {
      correlation: { conversationId: 'conv-a', toolCallId: 'tool-a' },
      sourceMeta: { from: 'baseline' },
    }),
    call('id-1', 'read', { k: 2 }, result('old one'), 10, 20),
    call('id-2', 'third', { k: 3 }, error(-32000, 'old fail'), 30, 30),
    call('id-3', 'fourth', { k: 4 }, result('keep [REDACTED]'), 60, 40),
  ])
  const after = trace([
    call('ref-1', 'read', { k: 2 }, error(-32001, 'denied for Bearer topsecret', {
      password: 'hunter2',
      detail: 'safe',
    }), 999, 999, { edited: true, correlation: { conversationId: 'conv-ref' } }),
    call('ref-2', 'read', { k: 1 }, {
      result: {
        content: [{ type: 'text', text: 'Authorization: Bearer supersecret' }],
        structuredContent: { apiKey: 'sk-live-abcdef123456', note: 'safe' },
      },
    }, 999, 999, {
      correlation: { conversationId: 'conv-ref' },
      sourceMeta: { from: 'reference' },
      refOnly: 'do not copy',
    }),
    call('ref-3', 'fourth', { k: 4 }, result('keep [REDACTED]'), 5, 5),
    call('ref-4', 'third', { k: 3 }, {
      result: {
        content: [{ type: 'text', text: 'now ok' }],
        structuredContent: { refreshToken: 'rt-secret-123456' },
      },
    }, 7, 7),
  ])
  after.createdAt = '2026-02-02T00:00:00.000Z'
  after.client = { name: 'reference-client', version: '9.9.9' }
  after.server = { name: 'reference-server', version: '9.9.9' }
  after.tools = [{ name: 'unrelated', inputSchema: { type: 'object' } }]
  after.redactions = 777
  return { before, after }
}

test('variantTrace replaces only selected baseline outcomes and keeps baseline metadata', () => {
  const { before, after } = variantFixture()
  const rows = alignResponses(before, after)
  assert.deepEqual(rows.map(row => [row.before, row.after]), [[0, 1], [1, 0], [2, 3]])

  deepFreeze(before)
  deepFreeze(after)
  const beforeSnapshot = clone(before)
  const afterSnapshot = clone(after)

  // Reversed subset order must not matter.
  const out = variantTrace(before, after, [rows[2], rows[0]])
  assert.notEqual(out, before)
  assert.notEqual(out.calls, before.calls)
  assert.deepEqual(before, beforeSnapshot)
  assert.deepEqual(after, afterSnapshot)
  assert.equal(validateTrace(out), out)

  assert.equal(out.format, before.format)
  assert.equal(out.createdAt, before.createdAt)
  assert.deepEqual(out.client, before.client)
  assert.deepEqual(out.server, before.server)
  assert.deepEqual(out.tools, before.tools)
  assert.equal(out.calls.length, before.calls.length)

  const first = out.calls[0]
  assert.equal(first.edited, true)
  assert.equal(first.id, 'id-0')
  assert.equal(first.name, 'read')
  assert.deepEqual(first.args, { k: 1 })
  assert.equal(first.startMs, 0)
  assert.equal(first.durationMs, 10)
  assert.deepEqual(first.correlation, { conversationId: 'conv-a', toolCallId: 'tool-a' })
  assert.deepEqual(first.sourceMeta, { from: 'baseline' })
  assert.equal(Object.hasOwn(first, 'error'), false)
  assert.equal(first.result.content[0].text, 'Authorization: Bearer [REDACTED]')
  assert.deepEqual(first.result.structuredContent, { apiKey: '[REDACTED]', note: 'safe' })
  assert.equal(first.refOnly, undefined)
  const firstJson = JSON.stringify(first)
  for (const secret of ['supersecret', 'sk-live-abcdef123456', 'conv-ref', 'reference', 'do not copy']) {
    assert.ok(!firstJson.includes(secret))
  }

  // Unselected rows stay exactly as they were in the baseline.
  assert.equal(out.calls[1], before.calls[1])
  assert.equal(out.calls[1].edited, undefined)
  assert.equal(out.calls[1].result.content[0].text, 'old one')
  assert.equal(out.calls[3], before.calls[3])

  const third = out.calls[2]
  assert.equal(third.edited, true)
  assert.equal(third.id, 'id-2')
  assert.deepEqual(third.args, { k: 3 })
  assert.equal(third.startMs, 30)
  assert.equal(third.durationMs, 30)
  assert.equal(Object.hasOwn(third, 'error'), false)
  assert.equal(third.result.content[0].text, 'now ok')
  assert.deepEqual(third.result.structuredContent, { refreshToken: '[REDACTED]' })
  assert.ok(!JSON.stringify(out).includes('old fail'))
  assert.ok(!JSON.stringify(out).includes('rt-secret-123456'))
  assert.ok(!JSON.stringify(out).includes('old zero'))

  assert.equal(out.redactions, markerCount(out))
  assert.equal(out.redactions, 4)
})

test('variantTrace switches result to error, redacts copied errors, and handles all rows', () => {
  const { before, after } = variantFixture()
  const rows = alignResponses(before, after)
  deepFreeze(before)
  deepFreeze(after)

  const out = variantTrace(before, after, rows)
  assert.equal(validateTrace(out), out)
  assert.deepEqual(out.calls.map(entry => entry.edited), [true, true, true, undefined])

  const second = out.calls[1]
  assert.equal(second.id, 'id-1')
  assert.equal(second.name, 'read')
  assert.deepEqual(second.args, { k: 2 })
  assert.equal(second.startMs, 10)
  assert.equal(second.durationMs, 20)
  assert.equal(Object.hasOwn(second, 'result'), false)
  assert.equal(second.error.code, -32001)
  assert.equal(second.error.message, 'denied for Bearer [REDACTED]')
  assert.deepEqual(second.error.data, { password: '[REDACTED]', detail: 'safe' })
  assert.equal(second.correlation, undefined)

  const json = JSON.stringify(out)
  for (const secret of ['hunter2', 'topsecret', 'supersecret', 'sk-live-abcdef123456',
    'rt-secret-123456', 'old one', 'old zero']) {
    assert.ok(!json.includes(secret))
  }
  assert.equal(out.redactions, markerCount(out))
  assert.equal(out.redactions, 6)
  assert.deepEqual(after.redactions, 777)

  const empty = variantTrace(before, after, [])
  assert.equal(validateTrace(empty), empty)
  assert.equal(empty.redactions, markerCount(empty))
  assert.equal(empty.redactions, 2)
  for (const [i, entry] of empty.calls.entries()) assert.equal(entry, before.calls[i])
  assert.deepEqual(before.calls.map(entry => entry.edited), [undefined, undefined, undefined, undefined])
})

test('variantTrace rejects malformed, duplicated and mismatched rows', () => {
  const { before, after } = variantFixture()
  assert.throws(() => variantTrace(before, after, null), /Rows must be an array/)
  assert.throws(() => variantTrace(before, after, [null]), /valid before and after/)
  assert.throws(() => variantTrace(before, after, [{ before: 0.5, after: 1 }]), /valid before and after/)
  assert.throws(() => variantTrace(before, after, [{ before: 0, after: -1 }]), /out of range/)
  assert.throws(() => variantTrace(before, after, [{ before: 0, after: 99 }]), /out of range/)
  assert.throws(() => variantTrace(before, after, [
    { before: 0, after: 1 }, { before: 0, after: 0 },
  ]), /repeat/)
  assert.throws(() => variantTrace(before, after, [
    { before: 0, after: 1 }, { before: 3, after: 1 },
  ]), /repeat/)
  assert.throws(() => variantTrace(before, after, [{ before: 0, after: 3 }]), /same requests/)
})
