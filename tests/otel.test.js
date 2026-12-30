import assert from 'node:assert/strict'
import test from 'node:test'
import { toOtlp } from '../src/otel.js'

const fixture = () => ({
  format: 'spool/1', createdAt: '2023-11-14T22:13:20.001Z', redactions: 0,
  server: { name: 'private-server', version: 'private-version' },
  client: { name: 'private-client', version: 'private-version' },
  tools: [{ name: 'lookup', description: 'private-description', inputSchema: { type: 'object', title: 'private-schema' } }],
  calls: [
    {
      id: 'private-1', name: 'lookup', startMs: 4, durationMs: 30, args: { key: 'private-key' },
      result: { content: [{ type: 'text', text: 'private-output' }], structuredContent: { value: 'private-value' } },
    },
    {
      id: 'private-2', name: 'check', startMs: 5, durationMs: 1, args: {},
      result: { isError: true, content: [{ type: 'text', text: 'private-error' }] },
    },
    {
      id: 'private-3', name: 'check', startMs: 7, durationMs: 0, args: {},
      error: { code: -32602, message: 'private-message', data: { reason: 'private-data' } },
    },
  ],
})

const spans = trace => toOtlp(trace).resourceSpans[0].scopeSpans[0].spans
const attributes = span => Object.fromEntries(span.attributes.map(({ key, value }) => [key, value.stringValue]))

test('OTLP JSON links overlapping calls to one session with exact recorded times', () => {
  const trace = fixture()
  const original = structuredClone(trace)
  const request = toOtlp(trace)
  assert.deepEqual(trace, original)
  assert.deepEqual(JSON.parse(JSON.stringify(request)), request)
  const [resource] = request.resourceSpans
  assert.deepEqual(attributes(resource.resource), { 'service.name': 'spool' })
  const [root, ...calls] = resource.scopeSpans[0].spans
  assert.equal(root.kind, 1)
  assert.equal(root.parentSpanId, undefined)
  assert.match(root.traceId, /^(?!0+$)[a-f0-9]{32}$/)
  assert.notEqual(root.traceId, spans(trace)[0].traceId)
  assert.equal(new Set([root, ...calls].map(s => s.spanId)).size, 4)
  for (const span of [root, ...calls]) assert.match(span.spanId, /^(?!0+$)[a-f0-9]{16}$/)
  for (const span of calls) {
    assert.equal(span.traceId, root.traceId)
    assert.equal(span.parentSpanId, root.spanId)
    assert.equal(span.kind, 3)
  }
  assert.deepEqual([root, ...calls].map(s => [s.startTimeUnixNano, s.endTimeUnixNano]), [
    ['1700000000001000000', '1700000000035000000'],
    ['1700000000005000000', '1700000000035000000'],
    ['1700000000006000000', '1700000000007000000'],
    ['1700000000008000000', '1700000000008000000'],
  ])
})

test('only MCP tool names, failure classifications and explicit correlations leave the trace', () => {
  const trace = fixture()
  trace.calls[1].correlation = { conversationId: 'chat-123', toolCallId: 'call-456' }
  trace.calls[2].correlation = { toolCallId: 'call-789' }
  trace.calls[2].name = 'private arbitrary prose'
  const request = toOtlp(trace)
  assert.doesNotMatch(JSON.stringify(request), /private/)
  const [root, ok, tool, rpc] = request.resourceSpans[0].scopeSpans[0].spans
  assert.deepEqual([root, ok, tool, rpc].map(s => s.status), [{ code: 2 }, { code: 0 }, { code: 2 }, { code: 2 }])
  assert.equal(ok.name, 'tools/call lookup')
  assert.deepEqual(attributes(ok), { 'mcp.method.name': 'tools/call', 'gen_ai.tool.name': 'lookup' })
  assert.deepEqual(attributes(tool), {
    'mcp.method.name': 'tools/call', 'gen_ai.tool.name': 'check', 'error.type': 'tool_error',
    'gen_ai.conversation.id': 'chat-123', 'gen_ai.tool.call.id': 'call-456',
  })
  assert.deepEqual(attributes(rpc), {
    'mcp.method.name': 'tools/call', 'gen_ai.tool.name': '_OTHER', 'error.type': '-32602',
    'gen_ai.tool.call.id': 'call-789',
  })
})

test('empty sessions are valid; invalid offsets and out-of-range fixed64 times are not', () => {
  const trace = fixture()
  const [root] = spans({ ...trace, calls: [] })
  assert.equal(root.status.code, 0)
  assert.equal(root.startTimeUnixNano, root.endTimeUnixNano)
  assert.throws(() => toOtlp({ ...trace, createdAt: '1969-12-31T23:59:59.999Z' }), RangeError)
  trace.createdAt = new Date(18_446_744_073_709 - 34).toISOString()
  assert.equal(spans(trace)[0].endTimeUnixNano, '18446744073709000000')
  trace.calls[0].durationMs++
  assert.throws(() => toOtlp(trace), RangeError)
  trace.calls[0].startMs = -1
  assert.throws(() => toOtlp(trace), /Invalid trace entry/)
})
