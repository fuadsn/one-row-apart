import { randomBytes } from 'node:crypto'
import { elapsed, failed, validateTrace } from './trace.js'

// W3C trace and span IDs cannot be all zeroes.
function randomId(size) {
  let bytes
  do { bytes = randomBytes(size) } while (!bytes.some(Boolean))
  return bytes.toString('hex')
}

const attribute = (key, stringValue) => ({ key, value: { stringValue } })

function toolSpan(call) {
  // Spool accepts broader names than MCP. Don't export arbitrary prose as a name.
  const name = /^[\w.-]{1,128}$/.test(call.name) ? call.name : '_OTHER'
  const attributes = [
    attribute('mcp.method.name', 'tools/call'),
    attribute('gen_ai.tool.name', name),
  ]
  const { conversationId, toolCallId } = call.correlation ?? {}
  if (conversationId) attributes.push(attribute('gen_ai.conversation.id', conversationId))
  if (toolCallId) attributes.push(attribute('gen_ai.tool.call.id', toolCallId))
  if (call.edited) attributes.push({ key: 'spool.edited', value: { boolValue: true } })
  const error = failed(call)
  if (error) attributes.push(attribute('error.type', call.error ? String(call.error.code) : 'tool_error'))
  return { name: `tools/call ${name}`, kind: 3, attributes, status: { code: error ? 2 : 0 } }
}

/** Convert a recording into an OTLP/JSON ExportTraceServiceRequest without sending it. */
export function toOtlp(trace) {
  validateTrace(trace)
  const origin = BigInt(Date.parse(trace.createdAt))
  const duration = elapsed(trace)
  // OTLP timestamps are unsigned fixed64 nanoseconds, encoded as decimal strings.
  if (origin < 0n || (origin + BigInt(duration)) * 1_000_000n >= 2n ** 64n) {
    throw new RangeError('Trace timestamps are outside the OTLP range.')
  }
  const timestamp = offset => String((origin + BigInt(offset)) * 1_000_000n)
  const traceId = randomId(16)
  const root = {
    traceId, spanId: randomId(8), name: 'spool.session', kind: 1,
    startTimeUnixNano: timestamp(0), endTimeUnixNano: timestamp(duration),
    status: { code: trace.calls.some(failed) ? 2 : 0 },
  }
  const children = trace.calls.map(call => ({
    traceId, spanId: randomId(8), parentSpanId: root.spanId,
    startTimeUnixNano: timestamp(call.startMs),
    endTimeUnixNano: timestamp(call.startMs + call.durationMs),
    ...toolSpan(call),
  }))
  return {
    resourceSpans: [{
      resource: { attributes: [attribute('service.name', 'spool')] },
      scopeSpans: [{ scope: { name: 'spool-mcp' }, spans: [root, ...children] }],
    }],
  }
}
