import { validateEvidence, validateFieldEvidence } from './evidence.js'

// Shared by the CLI and offline viewer. Reports are data: never load code from
// a supplied file to read it, even when the file is a complete HTML document.
export const MAX_BYTES = 8 * 1024 * 1024
export const MAX_REPORT_BYTES = MAX_BYTES * 6 + 1024 * 1024
const TYPE = 'spool/1'
const START = '<script type="application/json" id="spool-trace">'
const END = '</script>'
const object = value => !!value && typeof value === 'object' && !Array.isArray(value)
const name = value => typeof value === 'string' && value.length > 0 && value.length <= 256
const time = value => Number.isSafeInteger(value) && value >= 0 && value < 2 ** 47
export const validCorrelationId = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value)

function check(valid, message) {
  if (!valid) throw new Error(message)
}

function checkDepth(value, depth = 0) {
  check(depth <= 40, 'Trace exceeds 40 levels of nesting.')
  if (typeof value === 'number') check(Number.isFinite(value), 'Invalid number in trace.')
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) checkDepth(value[key], depth + 1)
  }
}

export function validateOutcome(call, message) {
  if (Object.hasOwn(call, 'error')) {
    check(!Object.hasOwn(call, 'result') && object(call.error) &&
      Number.isSafeInteger(call.error.code) && typeof call.error.message === 'string', message)
  } else {
    check(object(call.result) && Array.isArray(call.result.content) &&
      call.result.content.every(item => object(item) && typeof item.type === 'string' &&
        (item.type !== 'text' || typeof item.text === 'string')) &&
      (call.result.structuredContent === undefined || object(call.result.structuredContent)) &&
      (call.result.isError === undefined || typeof call.result.isError === 'boolean'), message)
  }
}

export function validateTrace(trace) {
  check(object(trace) && trace.format === TYPE, 'Expected a Spool v1 report or trace.')
  checkDepth(trace)
  check(typeof trace.createdAt === 'string' && Number.isFinite(Date.parse(trace.createdAt)), 'Invalid capture date.')
  check(time(trace.redactions), 'Invalid redaction count.')
  for (const peer of [trace.server, trace.client]) {
    check(object(peer) && name(peer.name) && typeof peer.version === 'string', 'Invalid client or server metadata.')
  }
  check(Array.isArray(trace.tools) && trace.tools.length <= 256, 'Expected at most 256 tools.')
  const tools = new Set()
  for (const tool of trace.tools) {
    check(object(tool) && name(tool.name) && !tools.has(tool.name) &&
      object(tool.inputSchema) && tool.inputSchema.type === 'object' &&
      (tool.description === undefined || typeof tool.description === 'string'), 'Invalid or duplicate tool definition.')
    tools.add(tool.name)
  }
  check(Array.isArray(trace.calls) && trace.calls.length <= 2000, 'Expected at most 2,000 calls.')
  const ids = new Set()
  for (const [i, call] of trace.calls.entries()) {
    const message = `Invalid trace entry at call ${i + 1}.`
    check(object(call) && name(call.id) && !ids.has(call.id) && name(call.name) &&
      object(call.args) && time(call.startMs) && time(call.durationMs), message)
    ids.add(call.id)
    if (call.edited !== undefined) check(typeof call.edited === 'boolean', message)
    if (call.sourceStartMs !== undefined) check(time(call.sourceStartMs), message)
    if (call.correlation !== undefined) {
      check(object(call.correlation) && Object.entries(call.correlation).every(([field, id]) =>
        ['conversationId', 'toolCallId'].includes(field) && validCorrelationId(id)), message)
    }
    validateOutcome(call, message)
  }
  validateEvidence(trace)
  validateFieldEvidence(trace)
  check(new TextEncoder().encode(JSON.stringify(trace)).length <= MAX_BYTES, 'Trace exceeds 8 MiB.')
  return trace
}

function region(html) {
  const offset = html.indexOf(START)
  const start = offset + START.length
  const end = html.indexOf(END, start)
  check(offset >= 0 && end >= 0, 'No Spool trace found in this file.')
  return [start, end]
}

export function parseTrace(text) {
  check(text.length <= MAX_REPORT_BYTES, 'Report is too large.')
  let raw = text.trim()
  if (raw.startsWith('<')) {
    const [start, end] = region(raw)
    raw = raw.slice(start, end)
  }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new Error('Could not read trace JSON.')
  }
  return validateTrace(data)
}

export function renderReport(template, trace) {
  const [start, end] = region(template)
  // Rendering arbitrary tool results as JSON in a script element requires
  // escaping the HTML tokenizer's opening delimiters, including </script>.
  const json = JSON.stringify(validateTrace(trace)).replaceAll('<', '\\u003c')
  return template.slice(0, start) + json + template.slice(end)
}

export function failed(call) {
  return Boolean(call.error || call.result?.isError)
}

export function elapsed(trace) {
  return trace.calls.reduce((end, call) => Math.max(end, call.startMs + call.durationMs), 0)
}

export function countMarkers(trace) {
  return JSON.stringify(trace).split('[REDACTED]').length - 1
}

export function isolate(trace, call) {
  const tools = trace.tools.filter(tool => tool.name === call.name)
  const { format, createdAt, client, server } = trace
  const peer = ({ name, version }) => ({ name, version })
  // A single-call repro does not need session-wide metadata or a conversation ID.
  const { id, name, args, durationMs, edited, result, error } = call
  const entry = { id, name, args, startMs: 0, durationMs, ...(edited && { edited }),
    ...(error ? { error } : { result }) }
  const scoped = { format, createdAt, client: peer(client), server: peer(server), tools, calls: [entry], redactions: 0 }
  scoped.redactions = countMarkers(scoped)
  return scoped
}
