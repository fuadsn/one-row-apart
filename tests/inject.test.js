import assert from 'node:assert/strict'
import test from 'node:test'
import { compareFailureRecovery, injectFailures } from 'spool-mcp'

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

test('compares the union of exact FIFO attempts across different policy paths in recording order', async () => {
  const trace = recording('lookup', 'new-cache', 'old-cache', 'lookup', 'fallback', 'unused')
  const original = structuredClone(trace)
  async function previous(call) {
    const cache = await call('old-cache')
    const first = await call('lookup')
    const second = await call('lookup')
    if (cache.isError || second.isError) return '0'
    if (first.isError) await call('fallback')
    return 0
  }
  async function candidate(call) {
    const first = await call('lookup')
    const cache = await call('new-cache')
    const second = await call('lookup')
    if (cache.isError) throw new Error('private policy details')
    return first.isError || second.isError ? '0' : 0
  }
  const report = await compareFailureRecovery(trace, previous, candidate)
  assert.equal(report.controlChanged, false)
  assert.equal(report.ok, false)
  assert.deepEqual(report.baseline, { decision: 0, callIds: ['3', '1', '4'] })
  assert.deepEqual(report.candidate, { decision: 0, callIds: ['1', '2', '4'] })
  assert.deepEqual(report.trials.map(r => [r.id, r.status, r.baseline.status, r.candidate.status]), [
    ['1', 'regressed', 'recovered', 'changed'],
    ['2', 'regressed', 'unaffected', 'error'],
    ['3', 'improved', 'changed', 'unaffected'],
    ['4', 'persistent', 'changed', 'changed'],
  ])
  assert.deepEqual(report.trials[0].baseline, { status: 'recovered', decision: 0, callIds: ['3', '1', '4', '5'] })
  assert.deepEqual(report.trials[0].candidate, { status: 'changed', decision: '0', callIds: ['1', '2', '4'] })
  assert.equal(report.trials[1].candidate.error, 'Decision failed')
  assert.deepEqual(report.summary, { total: 4, preserved: 0, regressed: 2, improved: 1, persistent: 1, incomplete: 0 })
  assert.equal(report.firstRegressionId, '1')
  assert.deepEqual(report.fixture.calls.filter(call => call.edited).map(call => call.id), ['1'])
  const added = await compareFailureRecovery(trace, previous, candidate, { callId: '2' })
  assert.equal(added.firstRegressionId, '2')
  assert.deepEqual(added.trials.map(row => row.id), ['2'])
  const existing = await compareFailureRecovery(trace, previous, candidate, { callId: '4' })
  assert.equal(existing.ok, true)
  assert.equal(existing.fixture, null)
  await assert.rejects(compareFailureRecovery(trace, previous, candidate, { callId: '5' }), /Neither policy consumed/)
  assert.deepEqual(trace, original)
})

test('distinguishes a missing fallback from a matched injected RPC error and confirms the next regression', async () => {
  const trace = recording('retry', 'gate')
  const failure = { error: { code: -32004, message: 'unavailable', data: { token: 'demo-only' } } }
  async function previous(call) {
    await call('retry').catch(() => call('retry').catch(() => {}))
    try {
      await call('gate')
    } catch (error) {
      if (error.code !== -32004 || error.data.token !== '[REDACTED]') return true
    }
    return false
  }
  async function candidate(call) {
    await call('retry').catch(() => {})
    await call('gate')
    return false
  }
  const report = await compareFailureRecovery(trace, previous, candidate, { failure })
  assert.equal(report.failureKind, 'rpc')
  assert.deepEqual(report.trials.map(row => [row.status, row.baseline.status, row.candidate.status]), [
    ['incomplete', 'incomplete', 'recovered'], ['regressed', 'recovered', 'error'],
  ])
  assert.equal(report.firstRegressionId, '2')
  assert.equal(report.fixture.calls[1].error.data.token, '[REDACTED]')
  assert.equal(failure.error.data.token, 'demo-only')
  const missing = await compareFailureRecovery(trace, candidate, previous, { failure, callId: '1' })
  assert.equal(missing.ok, false)
  assert.equal(missing.trials[0].candidate.error, 'Decision used an unrecorded tool call')
  assert.equal(missing.fixture, null)
  assert.equal(missing.firstRegressionId, null)
})

test('judges recovery against each version’s own clean decision and requires reproducible controls and a valid fault', async () => {
  const trace = recording('read', 'other')
  const read = async call => { await call('read'); return false }
  const drift = await compareFailureRecovery(trace, read, () => 'false')
  assert.equal(drift.controlChanged, true)
  assert.equal(drift.ok, true)
  assert.deepEqual(drift.baseline, { decision: false, callIds: ['1'] })
  assert.deepEqual(drift.candidate, { decision: 'false', callIds: [] })
  assert.equal(drift.summary.total, 1)
  assert.equal(drift.trials[0].status, 'preserved')
  assert.equal(drift.trials[0].candidate.status, 'unaffected')
  assert.equal(drift.firstRegressionId, null)
  assert.equal(drift.fixture, null)
  const empty = await compareFailureRecovery(trace, () => 0, () => 0)
  assert.equal(empty.ok, true)
  assert.deepEqual(empty.trials, [])
  await assert.rejects(compareFailureRecovery(trace, read, null), /decision function/)
  await assert.rejects(compareFailureRecovery(trace, read, () => ({})), /Candidate replay failed.*Invalid decision label/)
  await assert.rejects(compareFailureRecovery(trace, call => call('missing'), read), /Baseline replay failed.*unrecorded/)
  await assert.rejects(compareFailureRecovery(trace, read, read, { failure: { result: { content: [] } } }), /isError: true/)
  let runs = 0
  await assert.rejects(compareFailureRecovery(trace, read, async call => {
    await call(++runs % 2 ? 'read' : 'other')
    return false
  }), /replays disagreed/)
})

test('checks divergent paths before an injection and repeats both sides of the first regression', async () => {
  const trace = recording('gate', 'extra')
  const recover = async call => { await call('gate'); return true }
  const change = async call => !(await call('gate')).isError
  let runs = 0
  await assert.rejects(compareFailureRecovery(trace, recover, async call => {
    if (++runs > 2) await call('extra')
    return change(call)
  }), /changed its path/)
  runs = 0
  await assert.rejects(compareFailureRecovery(trace, recover, async call => {
    if (++runs > 2) await call('gate')
    return true
  }), /replays disagreed/)

  let failures = 0
  async function unstable(call) {
    if ((await call('gate')).isError && ++failures > 1) await call('extra')
    return true
  }
  await assert.rejects(compareFailureRecovery(trace, unstable, change), /replays disagreed/)
  failures = 0
  await assert.rejects(compareFailureRecovery(trace, recover, async call => {
    if ((await call('gate')).isError) return ++failures
    return true
  }), /replays disagreed/)
})
