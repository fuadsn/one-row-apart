import { searchDecision } from './explain.js'
import { editedTrace } from './fork.js'
import { redact } from './redact.js'
import { countMarkers, validateTrace } from './trace.js'
import { alignResponses } from './variant.js'

const outcome = call => Object.hasOwn(call, 'error') ? { error: call.error } : { result: call.result }
const object = value => value !== null && typeof value === 'object'
const pointer = keys => keys.map(key => '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')).join('')

// All edits are disjoint. An added or removed subtree has one edit at its root.
// Keep resized arrays and changes of MCP content block type intact so that
// applying a subset cannot shift a later index or split a block's discriminator.
function collectEdits(left, right, keys, add) {
  if (left === right) return
  if (Array.isArray(left) && Array.isArray(right) && left.length === right.length) {
    for (let i = 0; i < left.length; i++) collectEdits(left[i], right[i], [...keys, String(i)], add)
    return
  }
  const block = keys.length === 3 && keys[0] === 'result' && keys[1] === 'content'
  if (object(left) && object(right) && !Array.isArray(left) && !Array.isArray(right) &&
      !(block && left.type !== right.type)) {
    const names = new Set([...Object.keys(left), ...Object.keys(right)])
    for (const name of [...names].sort()) {
      const child = [...keys, name]
      if (!Object.hasOwn(left, name)) add(child, 'add', right[name])
      else if (!Object.hasOwn(right, name)) add(child, 'remove')
      else collectEdits(left[name], right[name], child, add)
    }
    return
  }
  add(keys, 'replace', right)
}

function responseEdits(original, reference) {
  const edits = []
  for (const row of alignResponses(original, reference)) {
    const left = outcome(original.calls[row.before])
    // Mask with the full reference context, including sensitive property names,
    // before selecting any value for a trial or copying it into a fork.
    const right = redact(outcome(reference.calls[row.after])).value
    const add = (keys, op, value) => {
      if (edits.length >= 2000) throw new RangeError('More than 2,000 field edits. Narrow the comparison with a whole-response proof.')
      edits.push({ call: row.before, keys, op, value })
    }
    const kind = Object.keys(left)[0]
    if (Object.hasOwn(right, kind)) collectEdits(left[kind], right[kind], [kind], add)
    else add([], 'replace', right)
  }
  return edits
}

function fieldVariant(original, edits, indices) {
  const outcomes = new Map()
  for (const i of indices) {
    const { call, keys, op, value } = edits[i]
    if (!keys.length) {
      outcomes.set(call, structuredClone(value))
      continue
    }
    if (!outcomes.has(call)) outcomes.set(call, structuredClone(outcome(original.calls[call])))
    let parent = outcomes.get(call)
    for (const key of keys.slice(0, -1)) parent = parent[key]
    const key = keys.at(-1)
    if (op === 'remove') delete parent[key]
    else Object.defineProperty(parent, key, {
      value: structuredClone(value), enumerable: true, configurable: true, writable: true,
    })
  }
  const calls = original.calls.slice()
  for (const [index, replacement] of outcomes) {
    const { result, error, ...request } = calls[index]
    calls[index] = { ...request, ...replacement, edited: true }
  }
  return editedTrace(original, calls)
}

/** Find the fewest response field edits between two recordings that reproduce the reference decision. */
export async function pinpointDecision(original, reference, decide, { maxTrials = 64 } = {}) {
  const edits = responseEdits(validateTrace(original), validateTrace(reference))
  const candidates = edits.map(({ call, keys, op }) => ({ id: original.calls[call].id, path: pointer(keys), op }))
  const result = await searchDecision(original, reference, decide, candidates.map(field => field.id),
    indices => fieldVariant(original, edits, indices), maxTrials)
  const sufficient = result.sufficient.map(i => candidates[i])
  if (result.proof) {
    // Rejected field names can themselves be private. Only the winners travel.
    result.proof.fieldEvidence = {
      version: 1, candidates: candidates.length, trials: result.trials.length, edits: structuredClone(sufficient),
    }
    result.proof.redactions = countMarkers(result.proof)
    validateTrace(result.proof)
  }
  return { ...result, candidates, sufficient }
}
