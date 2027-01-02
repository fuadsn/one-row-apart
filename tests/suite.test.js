import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { forkTrace, isolate, readTrace, runDecisionSuite } from 'spool-mcp'
import { readReplacement } from '../src/files.js'

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spool-suite-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const write = (name, data) => {
    const file = join(dir, name)
    writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data))
    return file
  }
  const manifest = cases => write('suite.json', { format: 'spool-suite/1', cases })
  return { write, manifest }
}

function recording(...outcomes) {
  return {
    format: 'spool/1', createdAt: new Date().toISOString(), redactions: 0,
    client: { name: 'suite-test', version: '1' }, server: { name: 'builds', version: '1' },
    tools: [{ name: 'check', inputSchema: { type: 'object' } }],
    calls: outcomes.map((outcome, i) => ({
      id: String(i + 1), name: 'check', args: {}, startMs: i, durationMs: 1, ...outcome,
    })),
  }
}
const result = structuredContent => ({ result: { content: [], structuredContent } })

test('compares typed expectations in manifest order and keeps independent replay queues', async t => {
  const { write, manifest } = workspace(t)
  const cases = [
    { name: 'stays false', previous: false, next: false, expect: false },
    { name: 'numeric regression', previous: 0, next: '0', expect: 0 },
    { name: 'fixed', previous: false, next: 'ready', expect: 'ready' },
    { name: 'both miss', previous: 1, next: 2, expect: '1' },
  ].map(({ name, previous, next, expect }, index) => {
    const trace = `${index}.json`
    write(trace, recording(result({ previous, next })))
    return { name, trace, expect }
  })
  const file = pathToFileURL(manifest(cases))
  const baseline = async call => {
    const { structuredContent } = await call('check')
    structuredContent.next = 'baseline mutated its own reply'
    return structuredContent.previous
  }
  const policy = async call => (await call('check')).structuredContent.next
  const report = await runDecisionSuite(file, policy, { baseline })
  assert.equal(report.format, 'spool-suite-report/1')
  assert.equal(report.ok, false)
  assert.deepEqual(report.summary, { total: 4, passed: 1, regressed: 1, fixed: 1, failed: 1, error: 0 })
  assert.deepEqual(report.cases.map(row => row.status), ['passed', 'regressed', 'fixed', 'failed'])
  assert.deepEqual(report.cases[1], {
    ...cases[1], baseline: { decision: 0, callIds: ['1'] }, candidate: { decision: '0', callIds: ['1'] },
    status: 'regressed',
  })
  const single = await runDecisionSuite(file, policy)
  assert.equal(single.summary.failed, 2)
  assert.ok(single.cases.every(row => !Object.hasOwn(row, 'baseline')))
  const fixed = await runDecisionSuite(manifest([cases[2]]), policy, { baseline })
  assert.equal(fixed.ok, true)
  assert.equal(fixed.summary.fixed, 1)
})

test('replays FIFO retries from HTML afresh per case and distinguishes recorded RPC errors from misses', async t => {
  const { write, manifest } = workspace(t)
  const trace = recording(
    { error: { code: -32004, message: 'private recorded error' } },
    result({ ready: true }),
  )
  const html = '<script>throw new Error("HTML is data")</script>' +
    '<script type="application/json" id="spool-trace">' + JSON.stringify(trace) + '</script>'
  write('retry.html', html)
  const path = manifest(['first', 'again'].map(name => ({ name, trace: 'retry.html', expect: true })))
  const retry = async call => {
    await assert.rejects(call('check'), { code: -32004, message: 'private recorded error' })
    return (await call('check')).structuredContent.ready
  }
  const good = await runDecisionSuite(path, retry, { baseline: retry })
  assert.equal(good.ok, true)
  for (const row of good.cases) {
    assert.deepEqual(row.candidate, { decision: true, callIds: ['1', '2'] })
    assert.deepEqual(row.baseline, row.candidate)
  }
  const bad = await runDecisionSuite(path, async call => {
    await retry(call)
    await call('check').catch(() => {})
    return true
  })
  assert.equal(bad.summary.error, 2)
  assert.deepEqual(bad.cases[0].candidate, { error: 'Decision used an unrecorded tool call', callIds: ['1', '2'] })
  assert.doesNotMatch(JSON.stringify(bad), /private recorded error/)
})

test('finishes every case after fixture and policy errors, including a broken baseline', async t => {
  const { write, manifest } = workspace(t)
  write('bad.json', '{private invalid trace')
  for (const mode of ['throw', 'bad-label', 'pass']) write(`${mode}.json`, recording(result({ mode })))
  const cases = ['absent', 'bad', 'throw', 'bad-label', 'pass'].map(name => ({ name, trace: name + '.json', expect: 0 }))
  const report = await runDecisionSuite(manifest(cases), async call => {
    const { mode } = (await call('check')).structuredContent
    return mode === 'bad-label' ? {} : 0
  }, { baseline: async call => {
    if ((await call('check')).structuredContent.mode === 'throw') throw new Error('private policy exception')
    return 0
  } })
  assert.equal(report.ok, false)
  assert.deepEqual(report.cases.map(row => row.status), ['error', 'error', 'error', 'error', 'passed'])
  assert.match(report.cases[0].error, /ENOENT/)
  assert.match(report.cases[1].error, /trace JSON/)
  assert.equal(report.cases[2].baseline.error, 'Decision failed')
  assert.equal(report.cases[2].candidate.decision, 0)
  assert.equal(report.cases[3].candidate.error, 'Invalid decision label')
  assert.doesNotMatch(JSON.stringify(report), /private|structuredContent/)
})

test('validates every expectation before replay and rejects an empty or malformed suite', async t => {
  const { write, manifest } = workspace(t)
  let runs = 0
  const policy = () => ++runs
  const valid = { name: 'good', trace: 'data.json', expect: false }
  write('data.json', recording())
  for (const invalid of [null, { ...valid }, { ...valid, name: ' ' }, { name: 'bad', expect: 0 },
    { ...valid, name: 'bad', trace: '' }, { ...valid, name: 'bad', expect: [] },
    { ...valid, name: 'bad', expect: 'x'.repeat(129) }, { ...valid, name: 'bad', baselineExpect: null },
    { name: 'bad', trace: 'data.json' }]) {
    await assert.rejects(runDecisionSuite(manifest([valid, invalid]), policy), /Suite case 2/)
  }
  await assert.rejects(runDecisionSuite(manifest([]), policy), /nonempty/)
  await assert.rejects(runDecisionSuite(write('old.json', { format: 'unknown', cases: [valid] }), policy), /spool-suite\/1/)
  await assert.rejects(runDecisionSuite(write('bad.json', '{private'), policy), { message: 'Could not read suite JSON.' })
  await assert.rejects(runDecisionSuite(manifest([valid]), policy, { baseline: false }), /decision function/)
  assert.equal(runs, 0)
})

test('the failing demo fixture is an isolated fork of recorded build call 2', () => {
  const example = name => new URL(`../examples/${name}`, import.meta.url)
  const fork = forkTrace(readTrace(example('release.spool.json')), '2', readReplacement(example('build-regression.json')))
  assert.deepEqual(readTrace(example('build-suite/failing-build.json')), isolate(fork, fork.calls.find(c => c.id === '2')))
})
