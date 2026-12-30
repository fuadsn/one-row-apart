import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { redact } from './redact.js';
import { MAX_BYTES, validCorrelationId } from './trace.js';

const MAX_CALLS = 2000;
const MAX_TOOLS = 256;
const MAX_DEPTH = 40;
const own = (object, key) => Object.hasOwn(object, key);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Ignore oversized or unterminated records, without ever buffering an unbounded line.
function lines(onLine, onLimit) {
  let parts = [];
  let size = 0;
  let discarded = false;
  return (chunk) => {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    let start = 0;
    while (start < bytes.length) {
      const end = bytes.indexOf(10, start);
      const stop = end === -1 ? bytes.length : end;
      const length = stop - start;
      if (!discarded && size + length <= MAX_BYTES) {
        if (length) parts.push(Buffer.from(bytes.subarray(start, stop)));
        size += length;
      } else {
        if (!discarded) onLimit();
        parts = [];
        size = 0;
        discarded = true;
      }
      if (end === -1) break;
      if (!discarded) {
        let message;
        try {
          message = JSON.parse(Buffer.concat(parts, size).toString('utf8'));
        } catch {}
        if (message !== undefined) onLine(message, size);
      }
      parts = [];
      size = 0;
      discarded = false;
      start = end + 1;
    }
  };
}

function bounded(value, depth = 0) {
  if (depth > MAX_DEPTH) return false;
  if (typeof value === 'number' && !Number.isFinite(value)) return false;
  if (value && typeof value === 'object') {
    return Object.values(value).every((entry) => bounded(entry, depth + 1));
  }
  return true;
}

const validId = (id) => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id));
const validName = (name) => typeof name === 'string' && name.length > 0 && name.length <= 256;
const validIdentity = (x) => object(x) && validName(x.name) && typeof x.version === 'string';
const validTool = (x) => object(x) && validName(x.name) && object(x.inputSchema)
  && x.inputSchema.type === 'object' && (x.description === undefined || typeof x.description === 'string');

function traceIds(meta) {
  const correlation = {};
  for (const [key, field] of [['gen_ai.conversation.id', 'conversationId'], ['gen_ai.tool.call.id', 'toolCallId']]) {
    const id = meta?.[key];
    if (validCorrelationId(id) && !redact(id).count) correlation[field] = id;
  }
  return Object.keys(correlation).length ? { correlation } : {};
}

/**
 * Proxy a stdio MCP process while observing newline-delimited JSON-RPC.
 * Only complete, bounded lines and completed calls are recorded; non-NDJSON
 * transports, oversized/deep messages, notifications and incomplete calls are
 * not captured. Traffic itself is never modified. After input EOF, a child
 * that does not exit within five seconds is terminated.
 */
export async function record({ command, args, onTrace, onLimit = () => {}, includeTraceIds = false, input = process.stdin, output = process.stdout }) {
  let trace = {
    format: 'spool/1',
    createdAt: new Date().toISOString(),
    client: { name: 'unknown', version: 'unknown' },
    server: { name: 'unknown', version: 'unknown' },
    tools: [],
    redactions: 0,
    calls: [],
  };
  const pending = new Map();
  let pendingBytes = 0;
  let nextCall = 0;
  let truncated = false;
  function limit() {
    if (!truncated) onLimit();
    truncated = true;
  }
  const started = performance.now();

  // Sanitize each completed exchange just once. Keep only sanitized state,
  // and budget the encoded size without serializing earlier calls again.
  const bytes = value => Buffer.byteLength(JSON.stringify(value));
  let headBytes = bytes(trace);
  let callBytes = 0;
  const counts = new Map();
  function updateHead(field, { value, count }) {
    const header = { ...trace, [field]: value, calls: [] };
    const delta = count - (counts.get(field) ?? 0);
    header.redactions += delta;
    const size = bytes(header);
    if (!bounded(header) || size + callBytes > MAX_BYTES - 10) return limit();
    headBytes = size;
    counts.set(field, count);
    trace = { ...header, calls: trace.calls };
  }
  // Pagination can combine freshly received tools with previously masked ones.
  // Keep a per-name count, so later pages and replacements do not erase it.
  let toolCounts = new Map();
  function updateTools(page) {
    const tools = new Map(trace.tools.map(tool => [tool.name, tool]));
    const nextCounts = new Map(toolCounts);
    for (const tool of page) {
      if (!validTool(tool)) continue;
      const { value, count } = redact(tool);
      if (!validTool(value) || (!tools.has(value.name) && tools.size >= MAX_TOOLS)) {
        limit();
        continue;
      }
      tools.set(value.name, value);
      nextCounts.set(value.name, count);
    }
    const before = trace;
    updateHead('tools', { value: [...tools.values()], count: [...nextCounts.values()].reduce((a, b) => a + b, 0) });
    if (before !== trace) toolCounts = nextCounts;
  }
  function complete(raw) {
    const { value: call, count } = redact(raw);
    const size = bytes(call) + (trace.calls.length ? 1 : 0);
    if (!bounded(call, 2) || headBytes + callBytes + size > MAX_BYTES - 10) return limit();
    callBytes += size;
    const calls = trace.calls.slice();
    const at = calls.findLastIndex(c => Number(c.id) < Number(call.id)) + 1;
    calls.splice(at, 0, call);
    trace = { ...trace, redactions: trace.redactions + count, calls };
  }

  // Establish an empty trace even if the server exposes no tools or calls.
  onTrace(trace);
  const child = spawn(command, args, { shell: false, stdio: ['pipe', 'pipe', 'inherit'] });

  return new Promise((resolve, reject) => {
    let failure;
    let killTimer;
    let eofTimer;
    const terminate = (signal = 'SIGTERM') => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill(signal);
      if (!killTimer) {
        killTimer = setTimeout(() => child.kill('SIGKILL'), 1000);
        killTimer.unref();
      }
    };
    const fail = (error) => {
      failure ??= error;
      terminate();
    };
    const onSignalInt = () => terminate('SIGINT');
    const onSignalTerm = () => terminate('SIGTERM');
    process.on('SIGINT', onSignalInt);
    process.on('SIGTERM', onSignalTerm);

    function observe(message, direction, size) {
      if (failure || !object(message) || message.jsonrpc !== '2.0') return;
      if (!bounded(message)) return limit();
      if (direction === 'client') {
        if (!validId(message.id) || typeof message.method !== 'string' || pending.has(message.id)) return;
        if (pending.size >= MAX_CALLS + MAX_TOOLS || pendingBytes + size > MAX_BYTES) return limit();
        const params = message.params;
        if (message.method === 'initialize') {
          pending.set(message.id, { kind: 'initialize', size });
          if (object(params) && validIdentity(params.clientInfo)) {
            updateHead('client', redact({ name: params.clientInfo.name, version: params.clientInfo.version }));
          }
        } else if (message.method === 'tools/list') {
          pending.set(message.id, { kind: 'list', size });
        } else if (message.method === 'tools/call' && object(params)
          && validName(params.name) && (params.arguments === undefined || object(params.arguments))) {
          if (nextCall >= MAX_CALLS) return limit();
          const now = performance.now();
          pending.set(message.id, {
            kind: 'call', size,
            call: { id: String(++nextCall), name: params.name, args: params.arguments ?? {},
              ...(includeTraceIds && traceIds(params._meta)),
              startMs: Math.max(0, Math.floor(now - started)) },
            started: now,
          });
        }
        if (pending.has(message.id)) pendingBytes += size;
      } else {
        if (!validId(message.id) || typeof message.method === 'string') return;
        const request = pending.get(message.id);
        if (!request) return;
        // Invalid/noisy responses do not consume the matching request.
        const hasResult = own(message, 'result');
        const hasError = own(message, 'error');
        if (hasResult === hasError) return;
        if (hasError && (!object(message.error) || !Number.isSafeInteger(message.error.code)
          || typeof message.error.message !== 'string')) return;
        if (!hasError && !object(message.result)) return;
        if (!hasError && request.kind === 'call'
          && (!Array.isArray(message.result.content)
            || !message.result.content.every((item) => object(item) && typeof item.type === 'string'
              && (item.type !== 'text' || typeof item.text === 'string'))
            || (message.result.structuredContent !== undefined && !object(message.result.structuredContent))
            || (message.result.isError !== undefined && typeof message.result.isError !== 'boolean'))) return;
        if (!hasError && request.kind === 'list' && !Array.isArray(message.result.tools)) return;
        pending.delete(message.id);
        pendingBytes -= request.size;
        if (request.kind === 'initialize' && !hasError && validIdentity(message.result.serverInfo)) {
          const { name, version } = message.result.serverInfo;
          updateHead('server', redact({ name, version }));
        } else if (request.kind === 'list' && !hasError) {
          updateTools(message.result.tools);
        } else if (request.kind === 'call') {
          const call = { ...request.call, durationMs: Math.max(0, Math.floor(performance.now() - request.started)) };
          if (hasError) {
            const { code, message: text, data } = message.error;
            call.error = { code, message: text, ...(own(message.error, 'data') ? { data } : {}) };
          } else call.result = message.result;
          complete(call);
        }
      }
    }
    function observeChunks(direction) {
      const parse = lines((message, size) => observe(message, direction, size), limit);
      return chunk => {
        const previous = trace;
        try {
          parse(chunk);
          if (trace !== previous) onTrace(trace);
        } catch (error) { fail(error); }
      };
    }
    const inputData = observeChunks('client');
    const outputData = observeChunks('server');
    const inputError = (error) => fail(error);
    const inputEnd = () => {
      eofTimer = setTimeout(() => terminate(), 5000);
      eofTimer.unref();
    };
    const outputError = (error) => fail(error);
    const stdinError = (error) => { if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_DESTROYED') fail(error); };
    input.on('data', inputData);
    input.on('error', inputError);
    input.on('end', inputEnd);
    output.on('error', outputError);
    child.stdin.on('error', stdinError);
    child.stdout.on('data', outputData);
    child.stdout.on('error', fail);
    child.on('error', fail);
    input.pipe(child.stdin);
    child.stdout.pipe(output, { end: false });
    child.on('close', (code, signal) => {
      clearTimeout(killTimer);
      clearTimeout(eofTimer);
      input.unpipe(child.stdin);
      input.pause();
      child.stdout.unpipe(output);
      input.removeListener('data', inputData);
      input.removeListener('error', inputError);
      input.removeListener('end', inputEnd);
      output.removeListener('error', outputError);
      process.removeListener('SIGINT', onSignalInt);
      process.removeListener('SIGTERM', onSignalTerm);
      if (failure) reject(failure);
      else resolve(code ?? (128 + (constants.signals[signal] ?? 0)));
    });
  });
}
