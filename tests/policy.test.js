import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createReplay } from '../src/match.js'
import { isReleaseBaseline, releaseDecision, releaseScenarios } from '../examples/policy.js'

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

test('only the public answers qualify for the built-in explanation; exact requests qualify for scenarios', () => {
  const fork = structuredClone(trace)
  fork.calls[0].durationMs += 100
  fork.createdAt = '2026-12-31T12:00:00.000Z'
  assert.equal(isReleaseBaseline(fork), true)
  fork.calls[2].result.structuredContent.region = 'other'
  assert.equal(isReleaseBaseline(fork), false)
  assert.equal(releaseScenarios(fork).length, 3)
  fork.calls[2].args.region = 'other'
  assert.deepEqual(releaseScenarios(fork), [])
  fork.calls[2].args = trace.calls[2].args
  fork.calls[2].name = 'unrelated'
  assert.deepEqual(releaseScenarios(fork), [])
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
