import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { readTrace } from '../src/files.js'

const cli = fileURLToPath(new URL('../bin/spool.js', import.meta.url))
const sample = fileURLToPath(new URL('../examples/release.spool.json', import.meta.url))
const run = async (...args) => (await promisify(execFile)(process.execPath, [cli, ...args], {
  env: { ...process.env, XAI_API_KEY: '' }, timeout: 15000,
})).stdout

function output(t, name) {
  const dir = mkdtempSync(join(tmpdir(), 'spool-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  return join(dir, name)
}

test('capture → pack → SDK stdio replay using the same HTML offline', async t => {
  const file = output(t, 'my report.html')
  assert.match(await run('demo', '-o', file), /Recorded 10 calls/)
  const trace = readTrace(file)
  assert.equal(trace.calls.length, 10)
  assert.equal(trace.tools.length, 9)
  assert.equal(trace.redactions, 1)
  assert.ok(trace.calls[1].startMs + trace.calls[1].durationMs > trace.calls[2].startMs + trace.calls[2].durationMs)
  assert.ok(!readFileSync(file, 'utf8').includes('synthetic_demo_token_not_a_credential'))
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.match(await run('verify', file), /Verified 10 calls/)
  const one = output(t, 'one.html')
  await run('pack', file, '--call', '4', '-o', one)
  assert.match(await run('verify', one), /Verified 1 call/)
  assert.equal(readTrace(one).calls[0].result.isError, true)
  await assert.rejects(run('pack', file, '-o', one), /already exists/)
  assert.ok(!readFileSync(one, 'utf8').includes('rel-2.8.0-rc3'))
})

test('the demo bot can inspect the retry and simulate a decision without changing the recording', async t => {
  const client = new Client({ name: 'spool-qa', version: '1' })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'bot', '--demo'] }))
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(t => t.name), ['spool_timeline', 'spool_inspect', 'spool_replay', 'spool_simulate'])
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.openWorldHint))
  const call = async (name, args) => {
    const r = await client.callTool({ name: `spool_${name}`, arguments: args })
    assert.ok(!r.isError, r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  const errors = await call('timeline', { errorsOnly: true })
  assert.deepEqual(errors.calls.map(c => c.id), ['4', '10'])
  assert.deepEqual((await call('inspect', { id: '4' })).otherAttempts, [{ id: '5', failed: false }])
  assert.equal((await call('replay', { id: '4' })).result.isError, true)
  assert.equal((await call('replay', { id: '4', args: { version: '1' } })).matched, false)
  assert.equal((await call('replay', { id: '5' })).result.structuredContent.status, 'available')
  const simulation = await call('simulate', { scenario: 'pin' })
  assert.equal(simulation.changedCall, '10')
  assert.equal(simulation.before.decision, 'hold')
  assert.equal(simulation.after.decision, 'ready')
  assert.equal((await call('simulate', { scenario: 'ci' })).after.count, 2)
  assert.equal((await call('simulate', { scenario: 'timeout' })).after.count, 5)
  assert.equal((await call('replay', { id: '10' })).result.structuredContent.code, 'TARGET_VERSION_MISMATCH')
  const bad = await client.callTool({ name: 'spool_inspect', arguments: { id: 'invalid' } })
  assert.equal(bad.isError, true)
})

test('a Grok preview for the last failure excludes other calls and requires explicit opt-in', async () => {
  const request = JSON.parse(await run('grok', sample, '--last-error'))
  assert.deepEqual(request.tools.map(t => t.name), ['validate_target'])
  assert.match(request.input[0].content, /prod-us-east-1/)
  assert.doesNotMatch(JSON.stringify(request), /api_key|TARGET_VERSION_MISMATCH|verify_access|2\.7\.4/)
  await assert.rejects(run('grok', sample, '--last-error', '--live'), /Set XAI_API_KEY/)
  await assert.rejects(run('grok', sample, '--last-error', '--prompt', 'hello'), /Choose/)
})

test('verification handles JSON-RPC failures as well as tool errors', async t => {
  const file = output(t, 'error.json')
  const trace = readTrace(sample)
  delete trace.calls[1].result
  trace.calls[1].error = { code: -32017, message: 'Limit reached', data: { retry: true } }
  writeFileSync(file, JSON.stringify(trace))
  assert.match(await run('verify', file), /Verified 10 calls/)
})

test('scenario replays both sides of the pin change and compares the fork as a CI check', async t => {
  const file = output(t, 'pin.spool.html')
  const log = await run('scenario', sample, '-o', file)
  assert.match(log, /Original\s+HOLD\s+10 calls/)
  assert.match(log, /Fork\s+READY\s+10 calls/)
  assert.match(await run('verify', file), /Verified 10 calls/)
  const report = JSON.parse(await run('diff', sample, file, '--json'))
  assert.deepEqual(report.summary, { same: 9, fixed: 1, regressed: 0, changed: 0, added: 0, removed: 0, elapsedDeltaMs: 0 })
  assert.doesNotMatch(JSON.stringify(report), /validate_target|2\.8\.0/)
  await assert.rejects(run('diff', sample, file, '--check'), error => error.code === 1 && /fixed\s+10\s+validate_target/.test(error.stdout))
  assert.match(await run('diff', sample, sample, '--check'), /10 unchanged/)
  await assert.rejects(run('scenario', sample, '--case', 'unexpected', '-o', file), /Choose --case/)
})

test('CLI fork accepts a response file, masks new secrets and never changes the source', async t => {
  const initial = readFileSync(sample, 'utf8')
  const patch = output(t, 'response.json')
  const file = output(t, 'new.spool.json')
  writeFileSync(patch, JSON.stringify({ error: { code: -32007, message: 'Timeout', data: { token: 'fixture-only' } } }))
  await run('fork', sample, '--call', '2', '--with', patch, '-o', file)
  assert.equal(readFileSync(sample, 'utf8'), initial)
  const edited = readTrace(file).calls[1]
  assert.equal(edited.edited, true)
  assert.equal(edited.error.data.token, '[REDACTED]')
  assert.match(await run('verify', file), /Verified 10 calls/)
  const otlp = await run('otel', file)
  const spans = JSON.parse(otlp).resourceSpans[0].scopeSpans[0].spans
  assert.equal(spans.length, 11)
  assert.ok(spans[2].attributes.some(a => a.key === 'spool.edited' && a.value.boolValue))
  assert.doesNotMatch(otlp, /Timeout|fixture-only|REDACTED|2\.7\.4/)
  writeFileSync(patch, '{ "private-parse-error":')
  await assert.rejects(run('fork', sample, '--call', '2', '--with', patch, '-o', file),
    e => /Invalid replacement JSON/.test(e.stderr) && !e.stderr.includes('private-parse-error'))
})

test('Grok Bot tracing metadata is opt-in, allowlisted and available in OTLP', async t => {
  const conversation = 'c'.repeat(64)
  for (const optIn of [false, true]) {
    const file = output(t, 'new.spool.json')
    const client = new Client({ name: 'test-client', version: '1' })
    const args = [cli, 'record', '-o', file, ...(optIn ? ['--trace-ids'] : []), '--', process.execPath, cli, 'replay', sample]
    await client.connect(new StdioClientTransport({ command: process.execPath, args }))
    try {
      await client.callTool({
        name: 'get_repo', arguments: { repo: 'acme/parcel' },
        _meta: { 'gen_ai.conversation.id': conversation, 'gen_ai.tool.call.id': 'test-call-id', unrelated: 'exclude-this' },
      })
    } finally {
      await client.close()
    }
    const capture = readTrace(file)
    assert.deepEqual(capture.calls[0].correlation, optIn ? { conversationId: conversation, toolCallId: 'test-call-id' } : undefined)
    assert.doesNotMatch(JSON.stringify(capture), /exclude-this/)
    assert.equal((await run('otel', file)).includes(conversation), optIn)
  }
})

test('a normal recording exposes only the three read-only tools, with paging and stable offsets', async t => {
  const file = output(t, 'normal.json')
  const trace = readTrace(sample)
  trace.calls = Array.from({ length: 30 }, (_, i) => ({ ...structuredClone(trace.calls[0]), id: `call-${i}` }))
  trace.calls[0].result.content[0].text = 'large payload '.repeat(1000)
  writeFileSync(file, JSON.stringify(trace))
  const client = new Client({ name: 'test-client', version: '1' })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'bot', file] }))
  assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['spool_timeline', 'spool_inspect', 'spool_replay'])
  const invoke = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text)
  assert.equal((await invoke('spool_timeline', {})).nextPage, 2)
  assert.equal((await invoke('spool_timeline', { page: 2 })).calls.length, 5)
  const part = await invoke('spool_inspect', { id: 'call-0' })
  const last = await invoke('spool_inspect', { id: 'call-0', offset: part.nextOffset })
  assert.equal(last.nextOffset, null)
  assert.deepEqual(JSON.parse(part.jsonChunk + last.jsonChunk).call, trace.calls[0])
})
