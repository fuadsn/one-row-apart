import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createReplay } from '../src/match.js'
import { releaseDecision, releaseScenarios } from '../examples/policy.js'

const trace = JSON.parse(await readFile(new URL('../examples/release.spool.json', import.meta.url)))

const callTool = replay => async (name, args) => {
  const outcome = replay.call(name, args)
  if (outcome.error) throw new Error(outcome.error.message)
  return outcome.result
}

test('release policy retries one dependency timeout and holds on target mismatch', async () => {
  const replay = createReplay(trace)
  assert.deepEqual(await releaseDecision(callTool(replay)), {
    decision: 'hold',
    reason: 'Release target is not pinned to the requested version.',
  })
  assert.equal(replay.remaining(), 0)
})

test('full demo exposes pin, CI failure, and persistent timeout scenarios', () => {
  const scenarios = releaseScenarios(trace)
  assert.deepEqual(scenarios.map(({ label, id }) => [label, id]), [
    ['Target pin updated', '10'],
    ['CI failure', '2'],
    ['Dependency timeout persists', '5'],
  ])
  assert.deepEqual(releaseScenarios({ ...trace, calls: trace.calls.slice(1) }), [])
})

test('scenario replacements drive policy branches through local replay', async () => {
  for (const [index, expected, remaining] of [[0, 'ready', 0], [1, 'hold', 8], [2, 'hold', 5]]) {
    const scenario = releaseScenarios(trace)[index]
    const changed = structuredClone(trace)
    const call = changed.calls.find(item => item.id === scenario.id)
    Object.assign(call, scenario.replacement)
    const replay = createReplay(changed)
    const decision = await releaseDecision(callTool(replay))
    assert.equal(decision.decision, expected)
    assert.equal(replay.remaining(), remaining)
  }
})

test('unexpected result and call failure hold without leaking error content', async () => {
  assert.equal((await releaseDecision(async () => ({ content: [] }))).decision, 'hold')
  assert.equal((await releaseDecision(async () => { throw new Error('sensitive detail') })).reason,
    'A release check failed or returned an unexpected result.')
})
