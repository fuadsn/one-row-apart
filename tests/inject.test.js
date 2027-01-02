import assert from 'node:assert/strict'
import test from 'node:test'
import { injectFailures } from 'spool-mcp'

function recording(...names) {
  return {
    format: 'spool/1', createdAt: new Date().toISOString(), redactions: 0,
    client: { name: 'test-agent', version: '1' }, server: { name: 'test-server', version: '1' },
    tools: [...new Set(names)].map(name => ({ name, inputSchema: { type: 'object' } })),
    calls: names.map((name, i) => ({
      id: String(i + 1), name, args: {}, startMs: i, durationMs: 1,
      result: { content: [], structuredContent: { value: 'ok' } },
    })),
  }
}

test('targets only baseline-consumed FIFO attempts, in policy order, and permits a new retry path', async () => {
  const trace = recording('poll', 'gate', 'poll', 'poll', 'unused')
  const original = structuredClone(trace)
  async function decide(call) {
    const gate = await call('gate')
    if (gate.isError) return false
    assert.equal(gate.structuredContent.value, 'ok')
    gate.structuredContent.value = 'changed by this run'
    const [first, second] = await Promise.all([call('poll'), call('poll')])
    if (first.isError) return (await call('poll')).structuredContent.value === 'ok' ? 1 : 0
    return second.isError ? '1' : 1
  }
  const report = await injectFailures(trace, decide)
  assert.deepEqual(report.baseline, { decision: 1, callIds: ['2', '1', '3'] })
  assert.deepEqual(report.trials.map(row => [row.id, row.status, row.decision, row.callIds]), [
    ['2', 'changed', false, ['2']],
    ['1', 'recovered', 1, ['2', '1', '3', '4']],
    ['3', 'changed', '1', ['2', '1', '3']],
  ])
  assert.deepEqual(report.summary, { total: 3, changed: 2, recovered: 1, incomplete: 0, error: 0 })
  assert.equal(report.ok, false)
  assert.equal(report.firstFailureId, '2')
  assert.equal(report.fixture.calls[1].result.isError, true)
  const selected = await injectFailures(trace, decide, { callId: '3' })
  assert.equal(selected.firstFailureId, '3')
  assert.deepEqual(selected.fixture.calls.filter(c => c.edited).map(c => c.id), ['3'])
  await assert.rejects(injectFailures(trace, decide, { callId: '4' }), /did not consume/)
  assert.deepEqual(trace, original)
})

test('distinguishes an incomplete fixture, a policy exception and an invalid label and keeps sweeping', async () => {
  const trace = recording('missing-retry', 'throws', 'bad-label', 'ignores')
  const decide = async call => {
    if ((await call('missing-retry')).isError) {
      await call('missing-retry').catch(() => {})
      return 'ok'
    }
    if ((await call('throws')).isError) throw new Error('private exception text')
    if ((await call('bad-label')).isError) return {}
    await call('ignores')
    return 'ok'
  }
  const { trials, firstFailureId, fixture } = await injectFailures(trace, decide)
  assert.deepEqual(trials.map(row => row.status), ['incomplete', 'error', 'error', 'recovered'])
  assert.deepEqual(trials.map(row => row.error), [
    'Decision used an unrecorded tool call', 'Decision failed', 'Invalid decision label', undefined,
  ])
  assert.deepEqual(trials[0].callIds, ['1'])
  assert.equal(firstFailureId, '2')
  assert.equal(fixture.calls[1].edited, true)
  assert.doesNotMatch(JSON.stringify(trials), /private exception/)
  const onlyMiss = await injectFailures(trace, decide, { callId: '1' })
  assert.equal(onlyMiss.ok, false)
  assert.equal(onlyMiss.firstFailureId, null)
  assert.equal(onlyMiss.fixture, null)
})

test('delivers masked custom failures through the correct MCP channel, including the recorded mismatch code', async () => {
  const trace = recording('read')
  trace.calls[0].edited = true
  trace.fieldEvidence = { version: 1, candidates: 1, trials: 1, edits: [
    { id: '1', op: 'replace', path: '/result/structuredContent/value' },
  ] }
  const failure = { error: { code: -32004, message: 'unavailable', data: { token: 'example-only' } } }
  const rpc = await injectFailures(trace, async call => {
    try {
      await call('read')
      return false
    } catch (error) {
      assert.equal(error.code, -32004)
      assert.deepEqual(error.data, { token: '[REDACTED]' })
      return 'false'
    }
  }, { failure })
  assert.equal(rpc.failureKind, 'rpc')
  assert.deepEqual(rpc.trials[0], {
    id: '1', name: 'read', originallyFailed: false, status: 'changed', callIds: ['1'], decision: 'false',
  })
  assert.deepEqual(rpc.fixture.calls[0].error.data, { token: '[REDACTED]' })
  assert.equal(rpc.fixture.redactions, 1)
  assert.ok(!('fieldEvidence' in rpc.fixture) && !('result' in rpc.fixture.calls[0]))
  assert.ok(trace.fieldEvidence)
  assert.equal(failure.error.data.token, 'example-only')

  const tool = await injectFailures(trace, async call => {
    const response = await call('read')
    return response.isError && response.structuredContent.retryable === true ? 'retry' : 'read'
  }, { failure: { result: { content: [], isError: true, structuredContent: { retryable: true } } } })
  assert.equal(tool.failureKind, 'tool')
  assert.equal(tool.trials[0].decision, 'retry')
})

test('rejects unusable controls and successful replacements, handles zero consumed calls and full recovery', async () => {
  const trace = recording('read')
  await assert.rejects(injectFailures(trace, async call => { await call('absent').catch(() => {}); return true }),
    /Baseline replay failed.*unrecorded/)
  await assert.rejects(injectFailures(trace, () => null), /Baseline replay failed.*Invalid decision/)
  await assert.rejects(injectFailures(trace, null), /decision function/)
  await assert.rejects(injectFailures({}, () => true), /Spool v1/)
  for (const failure of [null, {}, { result: { content: [] } }, { result: { isError: true } },
    { error: { code: 'bad', message: 'bad' } },
    { result: { content: [], isError: true }, error: { code: 1, message: 'both' } }]) {
    await assert.rejects(injectFailures(trace, () => false, { failure }), /tool result.*RPC error/)
  }
  const empty = await injectFailures(trace, () => false)
  assert.deepEqual(empty.trials, [])
  assert.equal(empty.ok, true)
  const recovered = await injectFailures(trace, async call => { await call('read'); return 0 })
  assert.equal(recovered.trials[0].status, 'recovered')
  assert.equal(recovered.ok, true)
  assert.equal(recovered.fixture, null)
})

test('checks the repeated control, the path to injection and reproduction of the saved failure', async () => {
  const trace = recording('a', 'b')
  let run = 0
  await assert.rejects(injectFailures(trace, async call => {
    await call(run++ % 2 ? 'b' : 'a')
    return false
  }), /replays disagreed/)
  run = 0
  await assert.rejects(injectFailures(trace, async call => {
    if (++run <= 2) await call('a')
    return true
  }), /changed its path/)
  let failed = 0
  await assert.rejects(injectFailures(trace, async call => {
    if ((await call('a')).isError) return ++failed
    return 0
  }), /replays disagreed/)
})
