import assert from 'node:assert/strict'
import test from 'node:test'
import { buildEvidence, validateEvidence } from '../src/evidence.js'

function proof() {
  const trace = {
    calls: ['prior', 'left', 'same', 'middle', 'right'].map((id, i) => ({
      id,
      args: { secret: 'private argument' },
      edited: [0, 1, 3, 4].includes(i),
    })),
  }
  const report = {
    changedIds: ['left', 'middle', 'right'],
    before: false,
    after: 0,
    trials: [
      { ids: ['left'], decision: false, calls: 0 },
      { ids: ['middle'], decision: 'private label', calls: 1 },
      { ids: ['right'], decision: false, calls: 2 },
      { ids: ['left', 'middle'], decision: false, calls: 3 },
      { ids: ['left', 'right'], decision: 0, calls: 5, extra: 'private data' },
    ],
  }
  trace.decisionEvidence = buildEvidence(trace, report)
  return { trace, report }
}

test('projects decisions and IDs onto positional evidence, allowing extra edited calls', () => {
  const { trace } = proof()
  assert.deepEqual(trace.decisionEvidence, {
    version: 1,
    changed: [1, 3, 4],
    trials: [
      { indices: [1], calls: 0, outcome: 'baseline' },
      { indices: [3], calls: 1, outcome: 'other' },
      { indices: [4], calls: 2, outcome: 'baseline' },
      { indices: [1, 3], calls: 3, outcome: 'baseline' },
      { indices: [1, 4], calls: 5, outcome: 'target' },
    ],
  })
  validateEvidence(trace)
})

test('accepts missing evidence but not a present undefined value', () => {
  assert.doesNotThrow(() => validateEvidence({ calls: [] }))
  assert.throws(() => validateEvidence({ calls: [], decisionEvidence: undefined }), {
    name: 'Error', message: 'Invalid decision evidence.',
  })
})

test('rejects unknown IDs without revealing them', () => {
  const { trace, report } = proof()
  report.trials[0].ids = ['private missing ID']
  assert.throws(() => buildEvidence(trace, report), {
    name: 'Error', message: 'Invalid decision evidence.',
  })
})

test('rejects malformed evidence with one generic error', () => {
  const corruptions = {
    version: evidence => { evidence.version = 2 },
    'unexpected evidence key': evidence => { evidence.info = 'private data' },
    'missing trial key': evidence => { delete evidence.trials[0].calls },
    'unexpected trial key': evidence => { evidence.trials[0].label = 'private label' },
    'unexpected array key': evidence => { evidence.changed.info = 'private data' },
    'missing changed entries': evidence => { evidence.changed = [] },
    'sparse changed positions': evidence => { delete evidence.changed[0] },
    'duplicate changed position': evidence => { evidence.changed = [1, 1, 4] },
    'unsorted changed positions': evidence => { evidence.changed = [3, 1, 4] },
    'invalid changed position': evidence => { evidence.changed = [-1, 3, 4] },
    'out-of-range changed position': evidence => { evidence.changed = [1, 3, 5] },
    'no trials': evidence => { evidence.trials = [] },
    'sparse trials': evidence => { delete evidence.trials[0] },
    'skipped candidate': evidence => { evidence.trials.splice(2, 1) },
    'repeated candidate': evidence => { evidence.trials[3].indices = [4] },
    'offset instead of position': evidence => { evidence.trials[0].indices = [0] },
    'reversed winning indices': evidence => { evidence.trials.at(-1).indices.reverse() },
    'sparse winning indices': evidence => { delete evidence.trials.at(-1).indices[0] },
    'negative call count': evidence => { evidence.trials[0].calls = -1 },
    'fractional call count': evidence => { evidence.trials[0].calls = 1.5 },
    'excessive call count': evidence => { evidence.trials[0].calls = 6 },
    'early target': evidence => { evidence.trials[0].outcome = 'target' },
    'missing target': evidence => { evidence.trials.at(-1).outcome = 'other' },
    'arbitrary outcome': evidence => { evidence.trials[0].outcome = 'private label' },
    'winner not edited': (_, trace) => { trace.calls[4].edited = false },
    'throwing property': evidence => {
      Object.defineProperty(evidence, 'version', { get() { throw new Error('private data') } })
    },
  }
  for (const [name, corrupt] of Object.entries(corruptions)) {
    const { trace } = proof()
    corrupt(trace.decisionEvidence, trace)
    assert.throws(() => validateEvidence(trace), {
      name: 'Error', message: 'Invalid decision evidence.',
    }, name)
  }
})

test('accepts 2,000 changed positions and 128 trials, but rejects exceeding either limit', () => {
  const changed = Array.from({ length: 2000 }, (_, i) => i)
  const trials = changed.slice(0, 128).map(i => ({
    indices: [i], calls: 1, outcome: i === 127 ? 'target' : 'baseline',
  }))
  const trace = {
    calls: changed.map(() => ({ edited: true })),
    decisionEvidence: { version: 1, changed, trials },
  }
  validateEvidence(trace)

  changed.push(2000)
  trace.calls.push({ edited: true })
  assert.throws(() => validateEvidence(trace), /Invalid decision evidence/)
  changed.pop()
  trace.calls.pop()

  trials.at(-1).outcome = 'baseline'
  trials.push({ indices: [128], calls: 1, outcome: 'target' })
  assert.throws(() => validateEvidence(trace), /Invalid decision evidence/)
})

test('rejects trials after the candidate sequence is exhausted', () => {
  const trace = {
    calls: [{ edited: true }],
    decisionEvidence: {
      version: 1,
      changed: [0],
      trials: [
        { indices: [0], calls: 1, outcome: 'baseline' },
        { indices: [0], calls: 1, outcome: 'target' },
      ],
    },
  }
  assert.throws(() => validateEvidence(trace), /Invalid decision evidence/)
})
