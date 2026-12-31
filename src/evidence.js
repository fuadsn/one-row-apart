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

// A field proof keeps only the winning pointers. Check them against the fork
// without applying any operation or following inherited properties.
function validField(edit, call) {
  if (!exactKeys(edit, ['id', 'path', 'op']) || call?.edited !== true) return false
  const { op, path } = edit
  if (typeof path !== 'string' || !['add', 'remove', 'replace'].includes(op)) return false
  if (path === '') return op === 'replace'
  const kind = Object.hasOwn(call, 'error') ? 'error' : 'result'
  if (!path.startsWith('/' + kind + '/') || /~(?![01])/.test(path)) return false
  const parts = path.slice(kind.length + 2).split('/', 41)
  if (parts.length > 40) return false
  let parent = call[kind]
  for (const [i, part] of parts.entries()) {
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~')
    if (parent === null || typeof parent !== 'object') return false
    const last = i === parts.length - 1
    if (Array.isArray(parent) && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= parent.length ||
        (last && op !== 'replace'))) return false
    const own = Object.hasOwn(parent, key)
    if (last) return op === 'remove' ? !own : own
    if (!own) return false
    parent = parent[key]
  }
}

function validFieldEvidence(trace) {
  if (!('fieldEvidence' in trace)) return true
  const evidence = trace.fieldEvidence
  if (!Object.hasOwn(trace, 'fieldEvidence') || 'decisionEvidence' in trace ||
      !exactKeys(evidence, ['version', 'candidates', 'trials', 'edits'])) return false
  const { candidates, trials, edits } = evidence
  if (evidence.version !== 1 || !Number.isInteger(candidates) || candidates < 1 || candidates > 2000 ||
      !Number.isInteger(trials) || trials < 1 || trials > 128 || !boundedArray(edits, 1, candidates)) return false

  const subsets = candidateSubsets(candidates)
  let last
  for (let i = 0; i < trials; i++) last = subsets.next().value
  if (last?.length !== edits.length) return false
  const calls = new Map(trace.calls.map(call => [call.id, call]))
  for (const [i, edit] of edits.entries()) {
    if (!Object.hasOwn(edits, i) || !validField(edit, calls.get(edit?.id))) return false
    // Independent edits cannot overlap, even if a property name contains "/".
    if (edits.slice(0, i).some(other => other.id === edit.id && (other.path === edit.path ||
        other.path.startsWith(edit.path + '/') || edit.path.startsWith(other.path + '/')))) return false
  }
  return true
}

export function validateFieldEvidence(trace) {
  try {
    if (validFieldEvidence(trace)) return
  } catch {
    // Use the same generic error for malformed data and unreadable properties.
  }
  throw new Error('Invalid field evidence.')
}
