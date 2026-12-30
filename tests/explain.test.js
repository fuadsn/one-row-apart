import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { explainDecision, trial } from 'spool-mcp'

const beds = ['zinnia', 'aster', 'mint', 'sage']

function garden(updated = false) {
  return {
    format: 'spool/1',
    createdAt: '2026-05-01T08:00:00Z',
    redactions: 0,
    client: { name: 'gardener', version: '1' },
    server: { name: 'greenhouse', version: '1' },
    tools: [{ name: 'moisture', inputSchema: { type: 'object' } }],
    calls: beds.map((bed, i) => ({
      id: updated ? `new-${bed}` : bed,
      name: 'moisture',
      args: { bed },
      startMs: i * 10,
      durationMs: updated ? 3 : 1,
      result: { content: [{ type: 'text', text: updated && bed !== 'mint' ? 'dry' : 'wet' }] },
    })),
  }
}

async function irrigation(callTool) {
  const dry = []
  for (const bed of beds) {
    const { content } = await callTool('moisture', { bed })
    if (content[0].text === 'dry') dry.push(bed)
  }
  return dry.includes('zinnia') && dry.includes('sage') ? 'water' : 'wait'
}

const changedIds = ['zinnia', 'aster', 'sage']
const candidates = [
  ['zinnia'], ['aster'], ['sage'], ['zinnia', 'aster'], ['zinnia', 'sage'],
].map(ids => ({ ids, decision: ids.includes('zinnia') && ids.includes('sage') ? 'water' : 'wait', calls: 4 }))

test('finds the first smallest pair in recording order and produces a replayable proof', async t => {
  const before = garden()
  const after = garden(true)
  let runs = 0
  const result = await explainDecision(before, after, callTool => {
    runs++
    return irrigation(callTool)
  }, { maxTrials: 5 })
  assert.equal(runs, 4 + candidates.length + 1)
  assert.deepEqual(before, garden())
  assert.deepEqual(after, garden(true))
  const proof = garden()
  for (const i of [0, 3]) {
    proof.calls[i].result = after.calls[i].result
    proof.calls[i].edited = true
  }
  proof.decisionEvidence = {
    version: 1, changed: [0, 1, 3],
    trials: candidates.map(({ ids, decision, calls }) => ({
      indices: ids.map(id => beds.indexOf(id)), calls, outcome: decision === 'water' ? 'target' : 'baseline',
    })),
  }
  assert.deepEqual(result, {
    status: 'found', before: 'wait', after: 'water', changedIds, runs,
    sufficientIds: ['zinnia', 'sage'], trials: candidates, proof,
  })

  const dir = await mkdtemp(join(tmpdir(), 'spool-garden-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'proof.json')
  await writeFile(path, JSON.stringify(result.proof))
  const replay = await trial(path, irrigation)
  assert.equal(replay.decision, result.after)
  assert.equal(replay.remaining, 0)
  assert.ok(replay.calls.every(call => call.matched && !call.failed))
})

test('stops one trial short without claiming a proof', async () => {
  assert.deepEqual(await explainDecision(garden(), garden(true), irrigation, { maxTrials: 4 }), {
    status: 'limit', before: 'wait', after: 'water', changedIds, runs: 8,
    sufficientIds: [], trials: candidates.slice(0, 4), proof: null,
  })
})

test('changed readings with an unchanged boolean decision need no search', async () => {
  const decide = async callTool => (await callTool('moisture', { bed: 'mint' })).content[0].text === 'dry'
  assert.deepEqual(await explainDecision(garden(), garden(true), decide), {
    status: 'unchanged', before: false, after: false, changedIds, runs: 4,
    sufficientIds: [], trials: [], proof: null,
  })
})

function safeError(error) {
  assert.ok(error instanceof Error)
  assert.doesNotMatch(`${error.stack} ${JSON.stringify(error)}`, /PRIVATE_BED/)
  return true
}

test('rejects changed requests without revealing arguments', async () => {
  const after = garden(true)
  after.calls[0].args.bed = 'PRIVATE_BED'
  await assert.rejects(explainDecision(garden(), after, () => 0), safeError)
})

test('rejects a decision that varies across control runs', async () => {
  let count = 0
  await assert.rejects(explainDecision(garden(), garden(true), () => ++count))
})

test('identical labels and counts cannot hide a changing sequence of requests', async () => {
  let count = 0
  await assert.rejects(explainDecision(garden(), garden(true), async call => {
    await call('moisture', { bed: count++ % 2 ? 'mint' : 'zinnia' })
    return 'wait'
  }), /Unstable decision/)
})

test('does not credit a change the policy never read, even when repeated controls agree', async () => {
  let count = 0
  await assert.rejects(explainDecision(garden(), garden(true), async call => {
    await call('moisture', { bed: 'mint' })
    return ++count > 2
  }), /never read/)
})

test('a callback cannot hide an unmatched request by catching it', async () => {
  await assert.rejects(explainDecision(garden(), garden(true), async callTool => {
    await callTool('moisture', { bed: 'PRIVATE_BED' }).catch(() => {})
    return false
  }), safeError)
})

test('unstable proof and unrepeatable masked labels cannot produce a finding', async () => {
  let count = 0
  await assert.rejects(explainDecision(garden(), garden(true), async call => {
    const dry = (await call('moisture', { bed: 'zinnia' })).content[0].text === 'dry'
    return ++count === 6 ? !dry : dry
  }), /Unstable decision/)
  const other = garden()
  other.calls[0].result.structuredContent = { secret: 'private' }
  await assert.rejects(explainDecision(garden(), other, async call =>
    (await call('moisture', { bed: 'zinnia' })).structuredContent?.secret === 'private'
  ), /masked substitutions/)
})

test('invalid options fail before running any application code', async () => {
  const decide = () => assert.fail('must not run')
  for (const maxTrials of [0, -2, 1.5, 129, '5']) {
    await assert.rejects(explainDecision(garden(), garden(), decide, { maxTrials }), RangeError)
  }
  await assert.rejects(explainDecision(garden(), garden(), null), TypeError)
})

test('callback errors do not expose response payloads', async () => {
  const before = garden()
  before.calls[0].result.content[0].text = 'PRIVATE_BED'
  await assert.rejects(explainDecision(before, garden(true), async callTool => {
    const { content } = await callTool('moisture', { bed: 'zinnia' })
    throw new Error(content[0].text)
  }), safeError)
})
