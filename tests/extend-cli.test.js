import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js'
import { readTrace } from 'spool-mcp'

const project = name => fileURLToPath(new URL('../' + name, import.meta.url))
const base = project('examples/release.spool.json')
const branch = project('examples/retry-branch.json')
function terminal(t) {
  const dir = mkdtempSync(join(tmpdir(), 'spool-extend-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = name => join(dir, name)
  function run(args, input = '') {
    writeFileSync(file('in'), input)
    const fds = [openSync(file('in'), 'r'), openSync(file('out'), 'w'), openSync(file('err'), 'w')]
    try {
      const proc = spawnSync(process.execPath, [project('bin/spool.js'), ...args], { cwd: dir, stdio: fds, timeout: 10_000 })
      assert.ifError(proc.error)
      return { status: proc.status, out: readFileSync(file('out'), 'utf8'), err: readFileSync(file('err'), 'utf8') }
    } finally {
      for (const fd of fds) closeSync(fd)
    }
  }
  return { file, run }
}

function exchange(run, args, methods) {
  const requests = [
    { id: 1, method: 'initialize', params: {
      protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'extension-test', version: '1' },
    } },
    { method: 'notifications/initialized' },
    ...methods.map((request, i) => ({ id: i + 2, ...request })),
  ]
  const wire = requests.map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n'
  const response = run(args, wire)
  assert.equal(response.status, 0, response.err)
  return new Map(response.out.trim().split('\n').map(line => {
    const reply = JSON.parse(line)
    return [reply.id, reply]
  }))
}

test('the demo previews the extension, then the saved HTML serves both paths on fresh MCP connections', t => {
  const { run, file } = terminal(t)
  const preview = run(['extend', '--demo'])
  assert.equal(preview.status, 0, preview.err)
  assert.match(preview.out, /3 reused · 1 to add · 0 conflicts/)
  assert.match(preview.out, /ADD +run #3 → fixture #ext-1 +check_dependency/)
  const saved = run(['extend', '--demo', '--json', '-o', 'extended.html'])
  assert.equal(saved.status, 0, saved.err)
  assert.equal(JSON.parse(saved.out).status, 'extended')
  assert.doesNotMatch(saved.out, /structuredContent|queue-kit|"fixture":/)
  const fixture = readTrace(file('extended.html'))
  assert.equal(fixture.calls.length, 11)
  assert.match(run(['inspect', 'extended.html']).out, /ext-1.*check_dependency \[added from \d+ ms\]/)
  for (const path of [base, branch]) {
    const source = readTrace(path)
    const replies = exchange(run, ['replay', 'extended.html'], [
      { method: 'tools/list', params: {} },
      ...source.calls.map(call => ({ method: 'tools/call', params: { name: call.name, arguments: call.args } })),
    ])
    assert.deepEqual(replies.get(2).result.tools, fixture.tools)
    for (const [i, call] of source.calls.entries()) assert.deepEqual(replies.get(i + 3).result, call.result)
  }
  const covered = run(['extend', 'extended.html', branch, '-o', 'copy.json', '--json'])
  assert.equal(covered.status, 0, covered.err)
  assert.equal(JSON.parse(covered.out).status, 'covered')
  assert.deepEqual(readTrace(file('copy.json')), fixture)
})

test('the read-only bot timeline exposes the offset of the imported retry', t => {
  const { run } = terminal(t)
  assert.equal(run(['extend', '--demo', '-o', 'extended.json']).status, 0)
  const replies = exchange(run, ['bot', 'extended.json'], [{ method: 'tools/call', params: { name: 'spool_timeline', arguments: {} } }])
  const timeline = JSON.parse(replies.get(2).result.content[0].text)
  assert.deepEqual(timeline.calls.filter(call => 'sourceStartMs' in call).map(call => [call.id, call.sourceStartMs]),
    [['ext-1', readTrace(branch).calls[2].startMs]])
})

test('reports all conflicts with call IDs, returns exit 1, and leaves outputs untouched', t => {
  const { run, file } = terminal(t)
  const incoming = readTrace(branch)
  incoming.calls[0].id = 'bad\n\u001bid'
  incoming.calls[0].result.content[0].text = 'private changed build'
  const html = '<script type="application/json" id="spool-trace">' + JSON.stringify(incoming) +
    '</script><script>throw Error("untrusted report script")</script>'
  writeFileSync(file('other.html'), html)
  const result = run(['extend', base, 'other.html', '-o', 'out.json'])
  assert.equal(result.status, 1)
  assert.equal(result.err, '')
  assert.match(result.out, /CONFLICT +run #bad\\n\\u001bid → fixture #2 +build_check +\/result\/content\/0\/text/)
  assert.doesNotMatch(result.out, /private changed build|untrusted report script|\u001b/)
  assert.ok(!existsSync(file('out.json')))
  const conflict = run(['extend', base, 'other.html', '--json'])
  assert.equal(conflict.status, 1)
  assert.equal(JSON.parse(conflict.out).conflicts[0].fixtureId, '2')
  assert.equal(JSON.parse(conflict.out).added.length, 1)
  writeFileSync(file('out.json'), 'original')
  const exists = run(['extend', base, branch, '-o', 'out.json'])
  assert.equal(exists.status, 1)
  assert.match(exists.err, /already exists/)
  assert.equal(readFileSync(file('out.json'), 'utf8'), 'original')
})

test('requires two complete recordings or the standalone demo', t => {
  const { run, file } = terminal(t)
  for (const args of [[base], ['--demo', branch], [base, project('examples/retry-requests.json')]]) {
    const result = run(['extend', ...args, '-o', 'invalid.json'])
    assert.equal(result.status, 1)
    assert.equal(result.out, '')
    assert.ok(!existsSync(file('invalid.json')))
  }
})
