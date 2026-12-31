import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { readTrace } from 'spool-mcp'

const file = name => fileURLToPath(new URL('../' + name, import.meta.url))
const cli = file('bin/spool.js')
const sample = file('examples/release.spool.json')

// Exercise the real stdio entry points with a transcript of client messages.
function terminal(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spool fields '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const input = join(dir, 'stdin'), output = join(dir, 'stdout'), errors = join(dir, 'stderr')
  const run = (args, stdin = '') => {
    writeFileSync(input, stdin)
    const streams = [openSync(input, 'r'), openSync(output, 'w'), openSync(errors, 'w')]
    try {
      const proc = spawnSync(process.execPath, [cli, ...args], { stdio: streams, timeout: 10000 })
      assert.ifError(proc.error)
      return { status: proc.status, stdout: readFileSync(output, 'utf8'), stderr: readFileSync(errors, 'utf8') }
    } finally {
      streams.forEach(fd => closeSync(fd))
    }
  }
  const request = (args, messages) => {
    const exchange = [
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26',
        capabilities: {}, clientInfo: { name: 'field-test', version: '1' } } },
      { method: 'notifications/initialized' },
      ...messages.map((message, i) => ({ ...message, id: i + 2 })),
    ]
    const log = run(args, exchange.map(m => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n') + '\n')
    assert.equal(log.status, 0, log.stderr)
    const replies = log.stdout.trim().split('\n').map(line => JSON.parse(line))
    return messages.map((_, i) => {
      const reply = replies.find(r => r.id === i + 2)
      assert.ok(reply && !reply.error && !reply.result.isError, JSON.stringify(reply))
      return reply.result
    })
  }
  return { dir, run, request }
}

test('demo exports a field proof, protects existing output and reads the finding through MCP', t => {
  const { dir, run, request } = terminal(t)
  const path = join(dir, 'fields.spool.html')
  const args = ['pinpoint', '--demo', '-o', path]
  const limited = run([...args, '--max-trials', '51', '--json'])
  assert.equal(limited.status, 2, limited.stderr)
  assert.equal(JSON.parse(limited.stdout).status, 'limit')
  assert.ok(!existsSync(path))
  const found = run([...args, '--max-trials', '52'])
  assert.equal(found.status, 0, found.stderr)
  assert.match(found.stdout, /HOLD → READY · 7 candidate field edits · 52 trials/)
  assert.match(found.stdout, /#10 validate_target\s+remove\s+"\/result\/isError"/)
  const bytes = readFileSync(path)
  assert.match(run(args).stderr, /already exists/)
  assert.deepEqual(readFileSync(path), bytes)
  const proof = readTrace(path)
  assert.match(run(['inspect', path]).stdout, /target reached with 3 of 7 edits/)
  const target = proof.calls.at(-1)
  const [played] = request(['replay', path], [
    { method: 'tools/call', params: { name: target.name, arguments: target.args } },
  ])
  assert.deepEqual(played, target.result)
  const [catalog, saved] = request(['bot', path], [
    { method: 'tools/list', params: {} },
    { method: 'tools/call', params: { name: 'spool_evidence', arguments: {} } },
  ])
  assert.ok(catalog.tools.find(tool => tool.name === 'spool_evidence').annotations.readOnlyHint)
  const evidence = JSON.parse(saved.content[0].text)
  assert.deepEqual(evidence.edits, proof.fieldEvidence.edits)
  assert.deepEqual(evidence.sufficientIds, ['10'])
  assert.deepEqual([evidence.candidateCount, evidence.trialCount, evidence.runs], [7, 52, 57])
  const [live] = request(['bot', '--demo'], [
    { method: 'tools/call', params: { name: 'spool_explain', arguments: { fields: true } } },
  ])
  assert.deepEqual(JSON.parse(live.content[0].text).sufficient, evidence.edits)
})

test('the build-gate example runs from a JSON fork and a local policy, and an unchanged decision creates no file', t => {
  const { dir, run } = terminal(t)
  const after = join(dir, 'build.json')
  const forked = run(['fork', sample, '--call', '2', '--with', file('examples/build-regression.json'), '-o', after])
  assert.equal(forked.status, 0, forked.stderr)
  const path = join(dir, 'minimal.json')
  const policy = ['--policy', file('examples/build-gate.js')]
  const log = run(['pinpoint', sample, after, ...policy, '--json', '-o', path])
  assert.equal(log.status, 0, log.stderr)
  const report = JSON.parse(log.stdout)
  assert.deepEqual([report.before, report.after], ['pass', 'review'])
  assert.deepEqual(report.sufficient, [{ id: '2', path: '/result/structuredContent/failures', op: 'replace' }])
  assert.ok(!Object.hasOwn(report, 'proof'))
  const build = readTrace(path).calls[1].result
  assert.deepEqual(build.structuredContent, { build_id: 'ci-8842', status: 'passed', tests: 428, failures: 3 })
  const unused = join(dir, 'unused.html')
  const unchanged = run(['pinpoint', sample, sample, ...policy, '-o', unused])
  assert.equal(unchanged.status, 0, unchanged.stderr)
  assert.match(unchanged.stdout, /Decision unchanged/)
  assert.ok(!existsSync(unused))
  assert.match(run(['pinpoint', sample, after]).stderr, /trusted local --policy/)
  assert.match(run(['pinpoint', '--demo', ...policy]).stderr, /without --policy/)
})
