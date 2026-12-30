import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { McpError } from '@modelcontextprotocol/sdk/types.js'
import { trial } from '../src/trial.js'

const demo = new URL('../examples/release.spool.json', import.meta.url)
const dependency = { package: '@acme/queue-kit', version: '4.3.1' }

test('concurrent calls are tracked in request order, including retries and misses', async () => {
  const outcome = await trial(demo, async callTool => {
    const [first, second, access, miss] = await Promise.allSettled([
      callTool('check_dependency', dependency),
      callTool('check_dependency', dependency),
      callTool('verify_access', { actor: 'release-bot', access_token: 'secret' }),
      callTool('check_dependency', dependency),
    ])
    assert.equal(first.value.isError, true)
    assert.equal(second.value.structuredContent.status, 'available')
    assert.equal(access.value.structuredContent.valid, true)
    assert.equal(miss.status, 'rejected')
    assert.ok(miss.reason instanceof McpError)
    assert.equal(miss.reason.code, -32004)
    return 'finished'
  })
  assert.deepEqual(outcome, {
    decision: 'finished',
    calls: [
      { name: 'check_dependency', matched: true, failed: true },
      { name: 'check_dependency', matched: true, failed: false },
      { name: 'verify_access', matched: true, failed: false },
      { name: 'check_dependency', matched: false, failed: true },
    ],
    remaining: 7,
  })
})

test('recorded RPC errors retain their code and consume the matching recording', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'spool-trial-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'error.json')
  await writeFile(path, JSON.stringify({
    format: 'spool/1', createdAt: '2026-01-01T00:00:00Z', redactions: 0,
    client: { name: 'client', version: '1' }, server: { name: 'server', version: '1' },
    tools: [{ name: 'lookup', inputSchema: { type: 'object' } }],
    calls: [{
      id: '1', name: 'lookup', args: {}, startMs: 0, durationMs: 1,
      error: { code: -32042, message: 'recorded failure', data: { detail: 'example' } },
    }],
  }))
  const outcome = await trial(path, async callTool => {
    await assert.rejects(callTool('lookup'), error =>
      error instanceof McpError && error.code === -32042 && error.data.detail === 'example')
    await assert.rejects(callTool('lookup'), error =>
      error instanceof McpError && error.code === -32004)
    return 42
  })
  assert.deepEqual(outcome, {
    decision: 42,
    calls: [
      { name: 'lookup', matched: true, failed: true },
      { name: 'lookup', matched: false, failed: true },
    ],
    remaining: 0,
  })
})

test('propagates the original callback failure and closes the client', async () => {
  const failure = new Error('decision failed')
  await assert.rejects(trial(demo, async callTool => {
    await callTool('get_repo', { repo: 'acme/parcel' })
    throw failure
  }), error => error === failure)
  const outcome = await trial(demo, async callTool =>
    (await callTool('get_repo', { repo: 'acme/parcel' })).structuredContent.repo)
  assert.equal(outcome.decision, 'acme/parcel')
  assert.equal(outcome.remaining, 9)
})
