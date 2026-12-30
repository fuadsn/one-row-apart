import assert from 'node:assert/strict'
import test from 'node:test'
import { explainDecision, forkTrace, isolate, parseTrace } from 'spool-mcp'
const HOLD = 'hold_BASELINE_LABEL'
const REVIEW = 'review_OTHER_LABEL'
const SECRET = 'ship_TARGET_SECRET_9d1f'
const REF_ANSWER = 'REFERENCE_ONLY_ANSWER_SECRET_B'
const REF_META = 'REFERENCE_META_SECRET_SERVER'
const BEFORE_ANSWERS = ['steady-0', 'before-A', 'before-B', 'steady-3', 'before-C']
const AFTER_ANSWERS = ['steady-0', 'after-A', REF_ANSWER, 'steady-3', 'after-C']

function fixture(answers, reference = false) {
  return {
    format: 'spool/1',
    createdAt: reference ? '2026-03-02T00:00:00Z' : '2026-03-01T00:00:00Z',
    redactions: 0,
    client: { name: 'proof-client', version: '1' },
    server: { name: reference ? REF_META : 'synthetic-server', version: '1' },
    tools: [{ name: 'answer', inputSchema: { type: 'object' } }],
    calls: answers.map((answer, i) => ({
      id: reference ? `ref-call-${i}` : `call-${i}`,
      name: 'answer',
      args: { slot: i },
      startMs: i * 10,
      durationMs: 1,
      result: { content: [{ type: 'text', text: answer }] },
    })),
  }
}
const before = fixture(BEFORE_ANSWERS)
const after = fixture(AFTER_ANSWERS, true)
const snapshotBefore = structuredClone(before)
const snapshotAfter = structuredClone(after)

async function decide(callTool) {
  const answers = []
  for (let slot = 0; slot < 5; slot++) {
    const { content } = await callTool('answer', { slot })
    answers.push(content[0].text)
  }
  const a = answers[1]
  const b = answers[2]
  const c = answers[4]
  if (a === 'after-A' && c === 'after-C') return SECRET
  if (a === 'after-A' || b === REF_ANSWER) return REVIEW
  return HOLD
}
const evidence = {
  version: 1,
  changed: [1, 2, 4],
  trials: [
    { indices: [1], calls: 5, outcome: 'other' },
    { indices: [2], calls: 5, outcome: 'other' },
    { indices: [4], calls: 5, outcome: 'baseline' },
    { indices: [1, 2], calls: 5, outcome: 'other' },
    { indices: [1, 4], calls: 5, outcome: 'target' },
  ],
}

let pending
const explained = () => (pending ??= explainDecision(before, after, decide))

test('proves the smallest simultaneous change with exact decision evidence', async () => {
  const result = await explained()
  assert.equal(result.status, 'found')
  assert.deepEqual(result.proof.decisionEvidence, evidence)
  assert.deepEqual(parseTrace(JSON.stringify(result.proof)).decisionEvidence, evidence)
  assert.deepEqual(before, snapshotBefore)
  assert.deepEqual(after, snapshotAfter)
  assert.equal(result.proof.calls[1].result.content[0].text, 'after-A')
  assert.equal(result.proof.calls[2].result.content[0].text, 'before-B')
  assert.equal(result.proof.calls[4].result.content[0].text, 'after-C')
  assert.ok(result.proof.decisionEvidence.trials.slice(0, -1).every(trial => trial.outcome !== 'target'))
  const serialized = JSON.stringify(result.proof)
  for (const leaked of [HOLD, REVIEW, SECRET, REF_ANSWER, REF_META, '2026-03-02', 'ref-call-']) {
    assert.ok(!serialized.includes(leaked), `proof leaked ${leaked}`)
  }
})

test('isolate and forkTrace drop stale decision evidence', async () => {
  const { proof } = await explained()
  const scoped = isolate(proof, proof.calls[1])
  assert.equal(Object.hasOwn(scoped, 'decisionEvidence'), false)
  const forked = forkTrace(proof, proof.calls[2].id, { result: { content: [] } })
  assert.equal(Object.hasOwn(forked, 'decisionEvidence'), false)
  assert.equal(Object.hasOwn(proof, 'decisionEvidence'), true)
})

test('a fresh explainDecision using a proof records new evidence', async () => {
  const { proof } = await explained()
  const fresh = await explainDecision(proof, before, decide)
  assert.equal(fresh.status, 'found')
  assert.deepEqual(fresh.proof.decisionEvidence, {
    version: 1,
    changed: [1, 4],
    trials: [{ indices: [1], calls: 5, outcome: 'target' }],
  })
  assert.deepEqual(proof.decisionEvidence, evidence)
})
