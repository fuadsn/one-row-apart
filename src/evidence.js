import { candidateSubsets } from './search.js'

const invalidEvidence = () => new Error('Invalid decision evidence.')

/** Project a successful search report onto the proof's call positions. */
export function buildEvidence(trace, { changedIds, trials, before, after }) {
  const positions = new Map(trace.calls.map((call, index) => [call.id, index]))
  const position = id => {
    const index = positions.get(id)
    if (index === undefined) throw invalidEvidence()
    return index
  }
  return {
    version: 1,
    changed: changedIds.map(position),
    trials: trials.map(({ ids, calls, decision }) => ({
      indices: ids.map(position),
      calls,
      outcome: decision === before ? 'baseline' : decision === after ? 'target' : 'other',
    })),
  }
}

const exactKeys = (value, keys) => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && Reflect.ownKeys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key))

const boundedArray = (value, min, max) => Array.isArray(value) &&
  value.length >= min && value.length <= max &&
  Reflect.ownKeys(value).length === value.length + 1

function validEvidence(trace) {
  if (!('decisionEvidence' in trace)) return true
  if (!Object.hasOwn(trace, 'decisionEvidence')) return false
  const evidence = trace.decisionEvidence
  if (!exactKeys(evidence, ['version', 'changed', 'trials']) || evidence.version !== 1) return false
  const { changed, trials } = evidence
  const { calls } = trace
  if (!boundedArray(changed, 1, Math.min(2000, calls.length)) ||
      !boundedArray(trials, 1, 128)) return false

  let previous = -1
  for (let i = 0; i < changed.length; i++) {
    const index = changed[i]
    if (!Object.hasOwn(changed, i) || !Number.isInteger(index) ||
        index <= previous || index >= calls.length) return false
    previous = index
  }

  const candidates = candidateSubsets(changed.length)
  for (let i = 0; i < trials.length; i++) {
    const trial = trials[i]
    if (!Object.hasOwn(trials, i) || !exactKeys(trial, ['indices', 'calls', 'outcome'])) return false
    const { indices, calls: count, outcome } = trial
    const { value: candidate } = candidates.next()
    if (!candidate || !boundedArray(indices, candidate.length, candidate.length) ||
        !Number.isInteger(count) || count < 0 || count > calls.length) return false

    const last = i === trials.length - 1
    if (last ? outcome !== 'target' : outcome !== 'baseline' && outcome !== 'other') return false
    if (!candidate.every((offset, j) => {
      const index = changed[offset]
      return Object.hasOwn(indices, j) && indices[j] === index &&
        (!last || calls[index].edited === true)
    })) return false
  }
  return true
}

/** Validate optional decision evidence after the trace's calls have been validated. */
export function validateEvidence(trace) {
  try {
    if (validEvidence(trace)) return
  } catch {
    // Do not expose errors from inspecting untrusted values.
  }
  throw invalidEvidence()
}
