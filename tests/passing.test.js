import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { forkTrace } from '../src/fork.js'
import { compareTraces } from '../src/diff.js'
import { passingReference } from '../examples/passing.js'
import { releaseScenarios, simulateRelease } from '../examples/release-logic.js'

const trace = JSON.parse(await readFile(new URL('../examples/release.spool.json', import.meta.url)))

test('passing reference repairs five responses and evaluates ready in nine calls', async () => {
  const passing = passingReference(trace)
  const diff = compareTraces(trace, passing)
  const outcome = await simulateRelease(passing)
  assert.equal(outcome.decision, 'ready')
  assert.equal(outcome.count, 9)
  assert.equal(passing.calls.filter(({ edited }) => edited).length, 5)
  assert.equal(diff.summary.fixed, 2)
  assert.equal(diff.summary.changed, 3)
})

test('the pin correction alone is sufficient for a ready release', async () => {
  const pin = releaseScenarios(trace).find(({ key }) => key === 'pin')
  const passing = forkTrace(trace, pin.id, pin.replacement)
  assert.equal((await simulateRelease(passing)).decision, 'ready')
  assert.equal(compareTraces(trace, passing).summary.fixed, 1)
})
