import { canonicalJson } from './match.js'
import { elapsed, failed } from './trace.js'

const exactKey = ({ name, args }) => canonicalJson([name, args])

function indexCalls(calls, keyFor, used) {
  const queues = new Map()
  for (const [index, call] of calls.entries()) {
    if (used.has(index)) continue
    const key = keyFor(call)
    if (!queues.has(key)) queues.set(key, { indices: [], next: 0 })
    queues.get(key).indices.push(index)
  }
  return queues
}

function take(queues, key, used) {
  const queue = queues.get(key)
  if (!queue || queue.next === queue.indices.length) return null
  const index = queue.indices[queue.next++]
  used.add(index)
  return index
}

function outputDiffers(before, after) {
  const beforeField = Object.hasOwn(before, 'error') ? 'error' : 'result'
  const afterField = Object.hasOwn(after, 'error') ? 'error' : 'result'
  if (beforeField !== afterField) return true
  const a = before[beforeField]
  const b = after[afterField]
  return a !== b && canonicalJson(a) !== canonicalJson(b)
}

/**
 * Compare two validated Spool traces. Rows follow before order, with unmatched
 * additions appended in after order. Unpaired rows have no change flags or
 * duration delta; paired deltas are after minus before.
 */
export function compareTraces(before, after) {
  const used = new Set()
  const exact = indexCalls(after.calls, exactKey, used)
  const matches = before.calls.map(call => take(exact, exactKey(call), used))

  // Reserve every exact match before letting changed inputs consume any calls.
  const byName = indexCalls(after.calls, call => call.name, used)
  const rows = before.calls.map((call, i) => {
    const j = matches[i] ?? take(byName, call.name, used)
    if (j === null) {
      return { before: i, after: null, kind: 'removed', argsChanged: false, outputChanged: false, durationDeltaMs: null }
    }
    const other = after.calls[j]
    const argsChanged = matches[i] === null
    const outputChanged = outputDiffers(call, other)
    const wasFailed = failed(call)
    const isFailed = failed(other)
    const kind = wasFailed !== isFailed ? (wasFailed ? 'fixed' : 'regressed')
      : argsChanged || outputChanged ? 'changed' : 'same'
    return { before: i, after: j, kind, argsChanged, outputChanged, durationDeltaMs: other.durationMs - call.durationMs }
  })

  for (const j of after.calls.keys()) {
    if (!used.has(j)) {
      rows.push({ before: null, after: j, kind: 'added', argsChanged: false, outputChanged: false, durationDeltaMs: null })
    }
  }
  const summary = {
    same: 0, changed: 0, fixed: 0, regressed: 0, added: 0, removed: 0,
    elapsedDeltaMs: elapsed(after) - elapsed(before),
  }
  for (const row of rows) summary[row.kind]++
  return { rows, summary }
}
