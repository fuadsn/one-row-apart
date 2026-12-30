import { compareTraces } from './diff.js'
import { canonicalJson } from './match.js'
import { redact } from './redact.js'
import { validateTrace } from './trace.js'

const MARK = '[REDACTED]'
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Align two validated traces that must describe the same requests. Returns the
 * paired rows whose response changed, in baseline order. Reordered independent
 * calls and timing differences do not count as changes; duplicate requests are
 * paired FIFO.
 */
export function alignResponses(before, after) {
  const { rows } = compareTraces(before, after)
  const changed = []
  for (const row of rows) {
    if (row.before === null || row.after === null || row.argsChanged) {
      throw new Error('Traces must contain the same requests.')
    }
    if (row.outputChanged) changed.push(row)
  }
  return changed
}

/**
 * Build a copy of `before` whose baseline outcomes are replaced by the matching
 * outcomes from `after` for the supplied pre-aligned rows. Baseline IDs,
 * arguments, metadata and timings are kept; copied outcomes are redacted and
 * validated, and the marker count is refreshed once at the end.
 */
export function variantTrace(before, after, rows) {
  if (!Array.isArray(rows)) throw new Error('Rows must be an array.')

  const calls = before.calls.slice()
  const seenBefore = new Set()
  const seenAfter = new Set()

  for (const row of rows) {
    if (!isObject(row) || !Number.isInteger(row.before) || !Number.isInteger(row.after)) {
      throw new Error('Rows must contain valid before and after indices.')
    }
    const i = row.before
    const j = row.after
    if (i < 0 || i >= calls.length || j < 0 || j >= after.calls.length) {
      throw new Error('Row indices are out of range.')
    }
    if (seenBefore.has(i) || seenAfter.has(j)) {
      throw new Error('Rows must not repeat a before or after index.')
    }
    seenBefore.add(i)
    seenAfter.add(j)

    const base = before.calls[i]
    const reference = after.calls[j]
    if (base.name !== reference.name || canonicalJson(base.args) !== canonicalJson(reference.args)) {
      throw new Error('Rows must refer to the same requests.')
    }

    const hasError = Object.hasOwn(reference, 'error')
    const outcome = hasError ? reference.error : reference.result
    const edited = { ...base, edited: true }
    delete edited.result
    delete edited.error
    edited[hasError ? 'error' : 'result'] = redact(outcome).value
    calls[i] = edited
  }

  const result = { ...before, calls, redactions: 0 }
  delete result.decisionEvidence
  result.redactions = JSON.stringify(result).split(MARK).length - 1
  return validateTrace(result)
}
