import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { compareTraces } from '../src/diff.js'
import { readTrace } from '../src/files.js'

const cli = fileURLToPath(new URL('../bin/spool.js', import.meta.url))

test('the MCP SDK receives mixed replay content unchanged through the stdio recorder', { timeout: 15_000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'spool-interop-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const replayPath = join(dir, 'fixture.spool.json')
  const recordedPath = join(dir, 'recorded.spool.json')

  const clientInfo = { name: 'interop-client', version: '1.0' }
  const serverInfo = { name: 'mixed-content-fixture', version: '1.0' }
  const tool = {
    name: 'get_sample',
    inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
    outputSchema: {
      type: 'object',
      properties: { id: { type: 'integer' }, formats: { type: 'array', items: { type: 'string' } } },
      required: ['id', 'formats'],
    },
  }
  const args = { id: 7 }
  const result = {
    content: [
      {
        type: 'resource',
        resource: {
          uri: 'fixture://samples/7',
          mimeType: 'text/plain',
          text: 'Café sample\nSecond line',
          _meta: { 'fixture.example/locale': 'fr' },
        },
        annotations: { audience: ['assistant'], priority: 0.5 },
      },
      {
        type: 'image',
        mimeType: 'image/png',
        // Synthetic 1×1 grayscale PNG.
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
      },
      {
        type: 'audio',
        mimeType: 'audio/wav',
        // Four silent 8-bit PCM samples in a WAV container.
        data: 'UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA',
      },
    ],
    structuredContent: { id: 7, formats: ['text/plain', 'image/png', 'audio/wav'] },
    _meta: { 'fixture.example/provenance': { source: 'synthetic', revision: 2 } },
    isError: false,
  }
  const fixture = {
    format: 'spool/1',
    createdAt: '2026-01-01T00:00:00.000Z',
    client: clientInfo,
    server: serverInfo,
    tools: [tool],
    redactions: 0,
    calls: [{ id: '1', name: tool.name, args, result, startMs: 0, durationMs: 1 }],
  }
  writeFileSync(replayPath, JSON.stringify(fixture))

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'record', '-o', recordedPath, '--', process.execPath, cli, 'replay', replayPath],
  })
  const client = new Client(clientInfo)
  const options = { signal: t.signal, timeout: 5_000 }
  try {
    await client.connect(transport, options)
    // Listing the tool also activates SDK validation of its structured output.
    assert.deepEqual((await client.listTools(undefined, options)).tools, [tool])
    assert.deepEqual(await client.callTool({ name: tool.name, arguments: args }, undefined, options), result)
  } finally {
    await client.close()
  }

  const recorded = readTrace(recordedPath)
  assert.deepEqual(recorded.tools, fixture.tools)
  assert.equal(recorded.calls.length, 1)
  assert.deepEqual(recorded.calls[0].result, result)

  // Capture timing can change without changing the behavior of the tool.
  const { rows, summary: { elapsedDeltaMs, ...counts } } = compareTraces(fixture, recorded)
  assert.deepEqual(counts, { same: 1, changed: 0, fixed: 0, regressed: 0, added: 0, removed: 0 })
  assert.deepEqual(rows.map(({ durationDeltaMs, ...row }) => row), [
    { before: 0, after: 0, kind: 'same', argsChanged: false, outputChanged: false },
  ])
})
