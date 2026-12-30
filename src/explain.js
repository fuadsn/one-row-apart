import { runDecision } from './decision.js'
import { buildEvidence } from './evidence.js'
import { searchChanges } from './search.js'
import { validateTrace } from './trace.js'
import { alignResponses, variantTrace } from './variant.js'

/**
 * Find the smallest set of response substitutions that reproduces another
 * decision. Only the caller provides code. Both traces supply data.
 */
export async function explainDecision(original, reference, decide, { maxTrials = 64 } = {}) {
  if (typeof decide !== 'function') throw new TypeError('Supply a decision callback.')
  if (!Number.isInteger(maxTrials) || maxTrials < 1 || maxTrials > 128) {
    throw new RangeError('maxTrials must be an integer from 1 to 128.')
  }
  const changes = alignResponses(validateTrace(original), validateTrace(reference))
  const changedIds = changes.map(row => original.calls[row.before].id)
  const trials = []
  let runs = 0
  async function run(trace) {
    runs++
    const path = []
    const result = await runDecision(trace, decide, id => path.push(id))
    return { ...result, path }
  }
  function checkRepeat(a, b) {
    if (a.decision !== b.decision || a.calls !== b.calls || a.path.some((id, i) => id !== b.path[i])) {
      throw new Error('Unstable decision: repeated runs disagreed. Use a deterministic callback.')
    }
  }

  // A moving baseline invalidates the comparison. Repeat both controls first.
  const left = await run(original)
  checkRepeat(left, await run(original))
  const right = await run(reference)
  checkRepeat(right, await run(reference))
  const before = left.decision
  const after = right.decision
  const summary = { before, after, changedIds, trials, sufficientIds: [], proof: null }
  if (before === after) return { ...summary, status: 'unchanged', runs }
  if (!changes.length) throw new Error('Different decisions with identical responses. Use a deterministic callback.')

  const makeVariant = indices => variantTrace(original, reference, indices.map(i => changes[i]))
  let winner
  const match = await searchChanges(changes.length, maxTrials, async indices => {
    const result = await run(makeVariant(indices))
    const ids = indices.map(i => changedIds[i])
    trials.push({ ids, decision: result.decision, calls: result.calls })
    if (result.decision !== after) return false
    // Omitting an unread change would have produced the same decision in an
    // earlier, smaller trial. A match like this contradicts determinism.
    if (ids.some(id => !result.path.includes(id))) {
      throw new Error('Unstable decision: the policy never read a purportedly necessary response.')
    }
    winner = result
    return true
  })
  if (!match) {
    if (trials.at(-1).ids.length === changes.length) {
      throw new Error('All masked substitutions failed to reproduce the target. Check masking and callback determinism.')
    }
    return { ...summary, status: 'limit', runs }
  }
  const proof = makeVariant(match)
  checkRepeat(winner, await run(proof))
  // Keep labels and the reference recording out of the portable trial history.
  proof.decisionEvidence = buildEvidence(proof, summary)
  validateTrace(proof)
  return { ...summary, status: 'found', runs, sufficientIds: [...trials.at(-1).ids], proof }
}
