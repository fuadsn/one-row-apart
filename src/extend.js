import { editedTrace } from './fork.js'
import { createReplay } from './match.js'
import { redact } from './redact.js'
import { elapsed, validateTrace } from './trace.js'

const outcome = call => call.error ? { error: call.error } : { result: call.result }
const pointer = (path, key) => path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')

// Return only the location of the disagreement. Values stay in the recordings.
function firstDifference(left, right, path = '') {
  if (left === right) return null
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object' ||
      Array.isArray(left) !== Array.isArray(right)) return path
  for (const key of Object.keys(left)) {
    const child = pointer(path, key)
    if (!Object.hasOwn(right, key)) return child
    const change = firstDifference(left[key], right[key], child)
    if (change !== null) return change
  }
  for (const key of Object.keys(right)) {
    if (!Object.hasOwn(left, key)) return pointer(path, key)
  }
  return null
}

function combineCatalog(base, incoming, report) {
  const used = new Set(incoming.calls.map(call => call.name))
  const tools = new Map(base.tools.map(tool => [tool.name, tool]))
  for (const tool of incoming.tools) {
    if (!used.has(tool.name)) continue
    const definition = redact(tool).value
    if (tools.has(tool.name)) {
      const path = firstDifference(tools.get(tool.name), definition)
      if (path !== null) report.conflicts.push({ kind: 'tool-definition', name: tool.name, path: redact(path).value })
    } else {
      tools.set(tool.name, definition)
      report.addedTools.push(tool.name)
    }
  }
  return [...tools.values()]
}

function confirmPath(fixture, calls, incoming) {
  const replay = createReplay(fixture)
  for (const [i, call] of calls.entries()) {
    const remaining = replay.remaining()
    const reply = replay.call(call.name, call.args)
    const expected = incoming ? redact(outcome(call)).value : outcome(call)
    if (remaining === replay.remaining() || firstDifference(reply, expected) !== null) {
      const source = incoming ? 'incoming recording' : 'base fixture'
      throw new Error(`Cannot reproduce call ${i + 1} of the ${source} with replay's argument masking.`)
    }
  }
}

/** Combine compatible recorded paths using the replay server's own FIFO matcher. */
export function extendFixture(base, incoming) {
  validateTrace(base)
  validateTrace(incoming)
  const report = {
    format: 'spool-extension/1', baseCalls: base.calls.length,
    reused: [], added: [], addedTools: [], conflicts: [],
  }
  const appended = []
  const baseIds = new Set(base.calls.map(call => call.id))
  let nextId = 1
  let matchedId
  const replay = createReplay(base, id => { matchedId = id })
  for (const [i, call] of incoming.calls.entries()) {
    const { name, args, startMs, durationMs } = call
    if (redact(name).value !== name) {
      throw new Error(`Incoming call ${i + 1} has a tool name that changes under masking.`)
    }
    const sourceId = redact(call.id).value
    const expected = redact(outcome(call)).value
    matchedId = undefined
    const original = replay.call(name, args)
    if (matchedId !== undefined) {
      const row = { sourceId, fixtureId: redact(matchedId).value, name }
      const path = firstDifference(original, expected)
      if (path === null) report.reused.push(row)
      else report.conflicts.push({ kind: 'outcome', ...row, path: redact(path).value })
    } else {
      let fixtureId
      do { fixtureId = `ext-${nextId++}` } while (baseIds.has(fixtureId))
      report.added.push({ sourceId, fixtureId, name })
      appended.push({ id: fixtureId, name, args: redact(args).value, startMs, durationMs,
        sourceStartMs: call.sourceStartMs ?? startMs,
        ...(call.edited && { edited: true }), ...expected })
    }
  }
  const tools = combineCatalog(base, incoming, report)
  if (report.conflicts.length) return { ...report, status: 'conflict', fixture: null }

  const changed = appended.length > 0 || report.addedTools.length > 0
  const baseEnd = elapsed(base)
  const firstStart = Math.min(...appended.map(call => call.startMs))
  for (const call of appended) call.startMs = baseEnd + (call.startMs - firstStart)
  const fixture = changed ? editedTrace({ ...base, tools }, [...base.calls, ...appended]) : base
  confirmPath(fixture, base.calls, false)
  confirmPath(fixture, incoming.calls, true)
  return { ...report, status: changed ? 'extended' : 'covered', fixture }
}

// Escape IDs and names from both files before displaying them in a terminal.
const printable = value => JSON.stringify(value).slice(1, -1).replace(/[\u007f-\u009f\u2028\u2029]/g,
  char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'))
const callLabel = row => `run #${printable(row.sourceId)} → fixture #${printable(row.fixtureId)}  ${printable(row.name)}`

export function extensionText({ baseCalls, reused, added, addedTools, conflicts, status }) {
  const lines = [
    `${baseCalls} base calls · ${reused.length} reused · ${added.length} to add · ${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}`,
    ...reused.map(row => 'REUSE  ' + callLabel(row)),
    ...added.map(row => 'ADD    ' + callLabel(row)),
    ...addedTools.map(name => 'LIST   ' + printable(name)),
  ]
  for (const conflict of conflicts) {
    const where = conflict.kind === 'outcome' ? callLabel(conflict) : 'tool definition  ' + printable(conflict.name)
    lines.push(`CONFLICT  ${where}  ${printable(conflict.path) || '(root)'}`)
  }
  if (status === 'conflict') lines.push('A single fixture cannot reproduce both recordings.')
  else lines.push(`Confirmed both recorded paths · ${baseCalls + added.length} calls in fixture`)
  return lines.join('\n')
}
