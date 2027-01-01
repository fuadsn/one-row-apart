import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js'
import { readTrace } from 'spool-mcp'
import requests from '../examples/retry-requests.json' with { type: 'json' }

const cli = fileURLToPath(new URL('../bin/spool.js', import.meta.url))
const release = fileURLToPath(new URL('../examples/release.spool.json', import.meta.url))
function terminal(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spool-diagnose-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = name => join(dir, name)
  function run(args, input = '') {
    writeFileSync(file('stdin'), input)
    const fds = [openSync(file('stdin'), 'r'), openSync(file('stdout'), 'w'), openSync(file('stderr'), 'w')]
    try {
      const proc = spawnSync(process.execPath, [cli, ...args], { cwd: dir, stdio: fds, timeout: 10_000 })
      assert.ifError(proc.error)
      return { status: proc.status, stdout: readFileSync(file('stdout'), 'utf8'), stderr: readFileSync(file('stderr'), 'utf8') }
    } finally {
      for (const fd of fds) closeSync(fd)
    }
  }
  return { run, file }
}

test('the bundled demo locates the retry and a corrected request list replays successfully', t => {
  const { run, file } = terminal(t)
  const demo = run(['diagnose', '--demo'])
  assert.equal(demo.status, 1)
  assert.equal(demo.stderr, '')
  assert.match(demo.stdout, /First mismatch at request 3 · check_dependency/)
  assert.match(demo.stdout, /\/version  requested "4.3.2" → recorded "4.3.1"/)
  assert.match(demo.stdout, /used #4 · remaining #5/)
  assert.match(demo.stdout, /1 later request untested/)
  const json = run(['diagnose', '--demo', '--json'])
  assert.equal(json.status, 1)
  const report = JSON.parse(json.stdout)
  const fixed = structuredClone(requests)
  fixed[2].arguments = report.firstMismatch.closest.arguments
  writeFileSync(file('fixed.json'), JSON.stringify(fixed))
  const good = run(['diagnose', release, 'fixed.json', '--json'])
  assert.equal(good.status, 0, good.stderr)
  assert.deepEqual(JSON.parse(good.stdout).matchedIds, ['2', '4', '5', '6'])
})

test('accepts HTML on either side, reports the attempted recording ID and omits response payloads', t => {
  const { run, file } = terminal(t)
  const trace = readTrace(release)
  const runTrace = structuredClone(trace)
  runTrace.calls = [runTrace.calls[2], runTrace.calls[1]]
  runTrace.calls[1].id = 'run-line-17'
  runTrace.calls[1].args = { build_id: 'ci-next', password: 'private input' }
  runTrace.calls[0].result = { content: [{ type: 'text', text: 'private output' }] }
  const html = trace => '<script>throw Error("do not execute this report")</script>' +
    '<script type="application/json" id="spool-trace">' + JSON.stringify(trace).replaceAll('<', '\\u003c') + '</script>'
  writeFileSync(file('fixture.html'), html(trace))
  writeFileSync(file('attempted.html'), html(runTrace))
  const result = run(['diagnose', 'fixture.html', 'attempted.html', '--json'])
  assert.equal(result.status, 1, result.stderr)
  assert.doesNotMatch(result.stdout + result.stderr, /private input|private output|Structured result|do not execute/)
  const report = JSON.parse(result.stdout)
  assert.deepEqual(report.matchedIds, ['3'])
  assert.equal(report.firstMismatch.requestId, 'run-line-17')
  assert.equal(report.firstMismatch.closest.id, '2')
  assert.equal(report.firstMismatch.arguments.password, '[REDACTED]')
  const same = run(['diagnose', 'fixture.html', release])
  assert.equal(same.status, 0, same.stderr)
  assert.match(same.stdout, /10 of 10 requests matched/)
  assert.match(same.stdout, /0 fixture calls unused/)
})

test('diagnose rejects malformed input without exposing its contents and escapes terminal controls', t => {
  const { run, file } = terminal(t)
  writeFileSync(file('bad.json'), '[{"private-value":')
  const malformed = run(['diagnose', release, 'bad.json'])
  assert.equal(malformed.status, 1)
  assert.equal(malformed.stdout, '')
  assert.match(malformed.stderr, /request list JSON/)
  assert.doesNotMatch(malformed.stderr, /private-value/)
  assert.equal(run(['diagnose', '--demo', release]).status, 1)
  assert.equal(run(['diagnose', release]).status, 1)
  writeFileSync(file('unknown.json'), JSON.stringify([{ name: 'missing\n\x1b[31m', arguments: { apiKey: 'masked field' } }]))
  const unknown = run(['diagnose', release, 'unknown.json'])
  assert.match(unknown.stdout, /missing\\u000a\\u001b/)
  assert.match(unknown.stdout, /no recorded calls/i)
  assert.match(unknown.stdout, /10 fixture calls remaining/)
  assert.doesNotMatch(unknown.stdout, /masked field|Closest recorded arguments|\x1b/)
})

test('stdio replay logs just its first miss on request, preserving protocol replies and the retry queue', t => {
  const { run } = terminal(t)
  const lines = [
    { id: 1, method: 'initialize', params: {
      protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'retry-test', version: '1' },
    } },
    { method: 'notifications/initialized' },
    ...[requests[1], requests[2], { name: 'later-miss' }, requests[1]].map((params, i) => ({ id: i + 2, method: 'tools/call', params })),
  ].map(message => JSON.stringify({ jsonrpc: '2.0', ...message })).join('\n') + '\n'
  for (const flags of [[], ['--diagnose']]) {
    const result = run(['replay', release, ...flags], lines)
    assert.equal(result.status, 0, result.stderr)
    const replies = new Map(result.stdout.trim().split('\n').map(line => {
      const message = JSON.parse(line)
      return [message.id, message]
    }))
    assert.equal(replies.get(2).result.isError, true)
    assert.equal(replies.get(3).error.code, -32004)
    assert.equal(replies.get(4).error.code, -32004)
    assert.equal(replies.get(5).result.structuredContent.status, 'available')
    assert.doesNotMatch(JSON.stringify(replies.get(3).error), /4\.3\.2|Closest|differences/)
    if (flags.length) {
      assert.match(result.stderr, /First mismatch at request 2 · check_dependency/)
      assert.match(result.stderr, /used #4 · remaining #5/)
      assert.doesNotMatch(result.stderr, /later-miss|DEPENDENCY_MIRROR_TIMEOUT/)
      assert.equal(result.stderr.match(/First mismatch/g).length, 1)
    } else assert.equal(result.stderr, '')
  }
})
