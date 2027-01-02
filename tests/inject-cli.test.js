import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js'
import { compareTraces, readTrace } from 'spool-mcp'

const project = name => fileURLToPath(new URL('../' + name, import.meta.url))
const original = project('examples/release.spool.json')
const policy = project('examples/release-review.js')

function terminal(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spool-inject-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = name => join(dir, name)
  function execute(input, ...args) {
    writeFileSync(file('in'), input)
    const fds = [openSync(file('in'), 'r'), openSync(file('out'), 'w'), openSync(file('err'), 'w')]
    try {
      const proc = spawnSync(process.execPath, [project('bin/spool.js'), ...args], {
        cwd: dir, stdio: fds, timeout: 10_000,
      })
      assert.ifError(proc.error)
      return { status: proc.status, out: readFileSync(file('out'), 'utf8'), err: readFileSync(file('err'), 'utf8') }
    } finally {
      for (const fd of fds) closeSync(fd)
    }
  }
  return { file, run: (...args) => execute('', ...args), execute }
}

test('the demo exports a portable HTML and CI manifest that reproduce the failure and detect its fix', t => {
  const { file, run, execute } = terminal(t)
  const preview = run('inject', '--demo')
  assert.equal(preview.status, 1, preview.err)
  assert.match(preview.out, /Baseline "review" · calls #4 #5 #6/)
  assert.match(preview.out, /RECOVERED +#4 check_dependency \(recorded failure\) · "review" · calls #4 #5 #6/)
  assert.match(preview.out, /CHANGED +#6 get_logs · "pass" · calls #4 #5 #6/)
  const result = run('inject', '--demo', '--save-case', 'case', '--json')
  assert.equal(result.status, 1, result.err)
  const report = JSON.parse(result.out)
  assert.equal(report.format, 'spool-injection/1')
  assert.equal(report.firstFailureId, '6')
  assert.equal(report.savedCase, join('case', 'suite.json'))
  assert.deepEqual(report.trials.map(t => t.status), ['recovered', 'recovered', 'changed'])
  assert.doesNotMatch(result.out, /spool\/1|structuredContent|ci-8842|cache miss/)
  assert.deepEqual(readdirSync(file('case')).sort(), ['fixture.html', 'suite.json'])

  renameSync(file('case'), file('moved'))
  const suite = JSON.parse(readFileSync(file('moved/suite.json'), 'utf8'))
  assert.deepEqual(suite, { format: 'spool-suite/1', cases: [
    { name: 'Injected failure at #6 get_logs', trace: 'fixture.html', expect: 'review' },
  ] })
  const trace = readTrace(file('moved/fixture.html'))
  assert.deepEqual(compareTraces(readTrace(original), trace).rows.filter(row => row.outputChanged).map(row => row.before), [5])
  assert.equal(trace.calls[5].edited, true)
  assert.equal(trace.calls[5].result.isError, true)
  const requests = [
    { id: 1, method: 'initialize', params: { protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {}, clientInfo: { name: 'replay-case', version: '1' } } },
    { method: 'notifications/initialized' },
    ...trace.calls.slice(3, 6).map((call, i) => ({
      id: i + 2, method: 'tools/call', params: { name: call.name, arguments: call.args },
    })),
  ]
  const wire = requests.map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n'
  const server = execute(wire, 'replay', 'moved/fixture.html')
  assert.equal(server.status, 0, server.err)
  const replies = new Map(server.out.trim().split('\n').map(line => {
    const { id, result } = JSON.parse(line)
    return [id, result]
  }))
  assert.deepEqual([2, 3, 4].map(id => replies.get(id)), trace.calls.slice(3, 6).map(call => call.result))

  const red = run('suite', 'moved/suite.json', '--policy', policy, '--json')
  assert.equal(red.status, 1, red.err)
  assert.deepEqual(JSON.parse(red.out).cases[0].candidate, { decision: 'pass', callIds: ['4', '5', '6'] })

  const green = run('suite', 'moved/suite.json', '--baseline', policy,
    '--policy', project('examples/release-review-fixed.js'), '--json')
  assert.equal(green.status, 0, green.err)
  assert.equal(JSON.parse(green.out).cases[0].status, 'fixed')
})

test('takes a trusted local policy, an HTML input and a custom thrown failure for one selected attempt', t => {
  const { file, run } = terminal(t)
  assert.equal(run('pack', original, '-o', 'input.html').status, 0)
  const trace = readFileSync(file('input.html'), 'utf8')
  writeFileSync(file('decide.cjs'), [
    'module.exports = async call => {',
    '  await call("build_check", { build_id: "ci-8842" })',
    '  const result = await call("get_logs", { build_id: "ci-8842", limit: 6 })',
    '  return result.structuredContent.warnings.length',
    '}',
  ].join('\n'))
  const result = run('inject', 'input.html', '--policy', './decide.cjs', '--call', '6',
    '--with', project('examples/rpc-timeout.json'), '--save-case', 'timeout', '--json')
  assert.equal(result.status, 1, result.err)
  const report = JSON.parse(result.out)
  assert.equal(report.failureKind, 'rpc')
  assert.deepEqual(report.baseline, { decision: 2, callIds: ['2', '6'] })
  assert.deepEqual(report.trials, [{
    id: '6', name: 'get_logs', originallyFailed: false, status: 'error', error: 'Decision failed', callIds: ['2', '6'],
  }])
  assert.doesNotMatch(result.out, /retryable|timed out|ci-8842/)
  const fork = readTrace(file('timeout/fixture.html'))
  assert.deepEqual(fork.calls[5].error, JSON.parse(readFileSync(project('examples/rpc-timeout.json'))).error)
  const rerun = run('suite', 'timeout/suite.json', '--policy', './decide.cjs', '--json')
  assert.equal(rerun.status, 1)
  assert.equal(JSON.parse(rerun.out).cases[0].status, 'error')
  assert.equal(readFileSync(file('input.html'), 'utf8'), trace)
})

test('respects new output directories and writes no case for recovery, an incomplete path or invalid input', t => {
  const { file, run } = terminal(t)
  const clean = run('inject', '--demo', '--call', '4', '--save-case', 'unused', '--json')
  assert.equal(clean.status, 0, clean.err)
  assert.equal(JSON.parse(clean.out).savedCase, null)
  writeFileSync(file('retry.mjs'), 'export default async call => { const args = { build_id: "ci-8842" };' +
    ' if ((await call("build_check", args)).isError) await call("build_check", args).catch(() => {}); return true }')
  const miss = run('inject', original, '--policy', './retry.mjs', '--save-case', 'unused', '--json')
  assert.equal(miss.status, 1)
  assert.equal(JSON.parse(miss.out).trials[0].status, 'incomplete')
  assert.equal(JSON.parse(miss.out).savedCase, null)

  for (const args of [[original], ['--demo', original], ['--demo', '--policy', policy],
    ['--demo', '--call', '1'], ['--demo', '--with', project('examples/build-regression.json')]]) {
    const invalid = run('inject', ...args, '--save-case', 'unused')
    assert.equal(invalid.status, 1)
    assert.equal(invalid.out, '')
  }
  assert.ok(!existsSync(file('unused')))
  writeFileSync(file('existing'), 'preserved')
  const exists = run('inject', '--demo', '--save-case', 'existing')
  assert.equal(exists.status, 1)
  assert.match(exists.err, /already exists/)
  assert.equal(readFileSync(file('existing'), 'utf8'), 'preserved')
  writeFileSync(file('pending.mjs'), 'export default () => new Promise(() => {})')
  assert.equal(run('inject', original, '--policy', './pending.mjs').status, 1)
})
