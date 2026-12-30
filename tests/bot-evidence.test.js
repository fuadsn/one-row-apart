import assert from 'node:assert/strict'
import test from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const bot = new URL('../src/bot.js', import.meta.url).href
const traceModule = new URL('../src/trace.js', import.meta.url).href
const secret = 'private-fixture-never-return'

function fixture() {
  const calls = Array.from({ length: 25 }, (_, i) => ({
    id: `call-${i + 1}`, name: 'lookup', args: { secret }, startMs: i, durationMs: 1,
    result: { content: [{ type: 'text', text: secret }] },
    ...(i === 24 && { edited: true }),
  }))
  return {
    format: 'spool/1', createdAt: '2026-01-01T00:00:00Z', redactions: 0,
    client: { name: secret, version: '1' }, server: { name: secret, version: '1' },
    tools: [{ name: 'lookup', inputSchema: { type: 'object' } }], calls,
    policy: secret,
    decisionEvidence: {
      version: 1, changed: calls.map((_, i) => i),
      trials: calls.map((_, i) => ({
        indices: [i], calls: i + 1, outcome: i === 24 ? 'target' : i % 2 ? 'other' : 'baseline',
      })),
    },
  }
}

async function connect(t, trace) {
  const source = `import { serveBot } from ${JSON.stringify(bot)};
    import { validateTrace } from ${JSON.stringify(traceModule)};
    await serveBot(validateTrace(JSON.parse(Buffer.from(process.argv[1], 'base64').toString())));`
  const client = new Client({ name: 'evidence-test', version: '1' })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['--input-type=module', '-e', source, Buffer.from(JSON.stringify(trace)).toString('base64')],
  }))
  return client
}

test('saved evidence is read-only, private, and paginated over SDK stdio', async t => {
  const client = await connect(t, fixture())
  const { tools } = await client.listTools()
  const tool = tools.find(tool => tool.name === 'spool_evidence')
  assert.ok(tool)
  assert.equal(tool.annotations.readOnlyHint, true)
  assert.equal(tool.annotations.openWorldHint, false)
  assert.match(tool.description, /saved.*untrusted/i)
  const read = async args => {
    const result = await client.callTool({ name: 'spool_evidence', arguments: args })
    assert.ok(!result.isError, JSON.stringify(result))
    assert.doesNotMatch(JSON.stringify(result), new RegExp(secret))
    return JSON.parse(result.content[0].text)
  }
  const first = await read({})
  assert.match(first.source, /saved.*author.*untrusted/i)
  assert.deepEqual(Object.keys(first), ['source', 'changedCount', 'sufficientIds', 'runs', 'trialCount', 'nextPage', 'trials'])
  assert.equal(first.changedCount, 25)
  assert.deepEqual(first.sufficientIds, ['call-25'])
  assert.equal(first.runs, 30)
  assert.equal(first.trialCount, 25)
  assert.equal(first.nextPage, 2)
  assert.equal(first.trials.length, 20)
  assert.deepEqual(first.trials[0], { ids: ['call-1'], calls: 1, outcome: 'baseline' })
  assert.deepEqual(first.trials[1], { ids: ['call-2'], calls: 2, outcome: 'other' })
  const second = await read({ page: 2 })
  assert.equal(second.nextPage, null)
  assert.equal(second.trials.length, 5)
  assert.deepEqual(second.trials.at(-1), { ids: ['call-25'], calls: 25, outcome: 'target' })
  assert.deepEqual((await read({ page: 3 })).trials, [])
  const chunk = await read({ page: 2, offset: 1 })
  assert.equal(chunk.offset, 1)
  assert.equal(chunk.jsonChunk, JSON.stringify(second).slice(1))
  assert.equal(chunk.nextOffset, null)
  const invalid = await client.callTool({ name: 'spool_evidence', arguments: { page: 0 } })
  assert.equal(invalid.isError, true)
})

test('ordinary sessions do not expose saved evidence', async t => {
  const trace = fixture()
  delete trace.decisionEvidence
  const client = await connect(t, trace)
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name), ['spool_timeline', 'spool_inspect', 'spool_replay'])
})
