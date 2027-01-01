import { createReplay, isArgumentObject } from './match.js'
import { mismatchReasons } from './mismatch.js'
import { redact } from './redact.js'
import { validateTrace } from './trace.js'

const callParams = new Set(['name', 'arguments', '_meta', 'task'])

function requestList(input) {
  if (!Array.isArray(input)) {
    return validateTrace(input).calls.map(({ id, name, args }) => ({ id, name, arguments: args }))
  }
  if (input.length > 2000) throw new Error('Expected at most 2,000 attempted requests.')
  return Array.from(input, (request, i) => {
    if (!isArgumentObject(request) || typeof request.name !== 'string' || !request.name.length ||
        request.name.length > 256 || (request.arguments !== undefined && !isArgumentObject(request.arguments)) ||
        Object.keys(request).some(key => !callParams.has(key))) {
      throw new Error(`Request ${i + 1} needs a tool name and optional arguments object (MCP tools/call params).`)
    }
    return { name: request.name, arguments: request.arguments }
  })
}

/** Replay just the request sequence. A recorded failure still consumes its call. */
export function diagnoseReplay(fixture, attempted) {
  const requests = requestList(attempted)
  const matchedIds = []
  const replay = createReplay(validateTrace(fixture), id => matchedIds.push(redact(id).value))
  let firstMismatch = null
  for (const request of requests) {
    replay.call(request.name, request.arguments, mismatch => {
      if (request.id !== undefined) mismatch.requestId = redact(request.id).value
      firstMismatch = mismatch
    })
    if (firstMismatch) break
  }
  return {
    format: 'spool-diagnosis/1', ok: firstMismatch === null, requestCount: requests.length,
    matchedIds, firstMismatch, remaining: replay.remaining(),
  }
}

// Recorded names, IDs, pointers and values can contain terminal controls.
const printable = text => text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,
  char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'))
const quantity = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`
export function argumentPreview(value) {
  if (value === undefined) return '(absent)'
  const text = printable(JSON.stringify(value))
  return text.length > 400 ? text.slice(0, 400) + '…' : text
}
function list(items, label) {
  const text = items.slice(0, 8).map(label)
  if (items.length > 8) text.push(`… (+${items.length - 8})`)
  return text.join(', ') || '(none)'
}
export const attemptIds = entries => list(entries, id => '#' + printable(id))

export function mismatchText(miss) {
  const source = miss.requestId === undefined ? '' : ` (run call #${printable(miss.requestId)})`
  const lines = [
    `First mismatch at request ${miss.requestNumber}${source} · ${printable(miss.name)}`,
    mismatchReasons[miss.reason],
  ]
  if (miss.arguments !== null) lines.push(`Requested arguments  ${argumentPreview(miss.arguments)}`)
  const closest = miss.closest
  if (closest) {
    lines.push(`Closest recorded arguments · #${printable(closest.id)}  ${argumentPreview(closest.arguments)}`)
    for (const diff of closest.differences) {
      lines.push(`  ${printable(diff.path)}  requested ${argumentPreview(diff.requested)} → recorded ${argumentPreview(diff.recorded)}`)
    }
    if (closest.distance > closest.differences.length) lines.push(`  … ${closest.distance - closest.differences.length} more differing fields`)
    lines.push(`Attempts for these arguments · used ${attemptIds(closest.usedIds)} · remaining ${attemptIds(closest.remainingIds)}`)
    if (!closest.canRetry && closest.remainingIds.length) lines.push('These recorded arguments change under masking. Recapture this call to replay it.')
  }
  lines.push(`${quantity(miss.remaining.length, 'fixture call')} remaining · ${list(miss.remaining, c => '#' + printable(c.id) + ' ' + printable(c.name))}`)
  return lines.join('\n')
}

export function diagnosisText(report) {
  const lines = [`${report.matchedIds.length} of ${quantity(report.requestCount, 'request')} matched · fixture calls ${attemptIds(report.matchedIds)}`]
  if (report.firstMismatch) {
    lines.push(mismatchText(report.firstMismatch))
    const later = report.requestCount - report.firstMismatch.requestNumber
    if (later) lines.push(`${quantity(later, 'later request')} untested.`)
  } else {
    lines.push(`${quantity(report.remaining, 'fixture call')} unused.`)
  }
  return lines.join('\n')
}
