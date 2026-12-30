import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough, Readable, Writable } from 'node:stream';
import { record } from '../src/record.js';

const line = (value) => `${JSON.stringify(value)}\n`;
const req = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
const response = (id, result) => ({ jsonrpc: '2.0', id, result });

test('forwards exact bytes and records concurrent calls, pagination, errors and sanitized snapshots', async () => {
  const responses = [
    'not json\n',
    line(response(1, { serverInfo: { name: 'srv', version: '1' } })),
    line(response(2, { tools: [{ name: 'first', description: 'Bearer syntheticSecret', inputSchema: { type: 'object', properties: {} } }], nextCursor: 'next' })),
    line(response(3, { tools: [{ name: 'second', inputSchema: { type: 'object', properties: {} } }] })),
    line({ jsonrpc: '2.0', id: 'b', error: { code: -32001, message: 'failed' } }),
    line(response('a', { content: [{ type: 'text', text: 'café ✓' }] })),
  ].join('');
  const source = `
    let chunks = [];
    process.stdin.on('data', chunk => chunks.push(chunk));
    process.stdin.on('end', () => {
      const received = Buffer.concat(chunks).toString('base64');
      process.stderr.write('');
      const output = Buffer.from(${JSON.stringify(responses)});
      process.stdout.write(Buffer.from('IN:' + received + '\\n'));
      for (let i = 0; i < output.length; i += 3) process.stdout.write(output.subarray(i, i + 3));
    });
  `;
  const requests = [
    line(req(1, 'initialize', { clientInfo: { name: 'cli', version: '2' } })),
    line(req(2, 'tools/list', {})),
    line(req(3, 'tools/list', { cursor: 'next' })),
    line(req('a', 'tools/call', { name: 'first', arguments: { token: 'supersecret' } })),
    line(req('b', 'tools/call', { name: 'second', arguments: {} })),
  ].join('');
  const input = Readable.from([Buffer.from(requests).subarray(0, 11), Buffer.from(requests).subarray(11)]);
  const chunks = [];
  const output = new Writable({ write(chunk, encoding, cb) { chunks.push(Buffer.from(chunk)); cb(); } });
  const snapshots = [];
  const code = await record({ command: process.execPath, args: ['-e', source], input, output,
    onTrace: (value) => snapshots.push(value) });
  assert.equal(code, 0);
  assert.equal(Buffer.concat(chunks).toString(), `IN:${Buffer.from(requests).toString('base64')}\n${responses}`);
  const trace = snapshots.at(-1);
  assert.deepEqual(trace.client, { name: 'cli', version: '2' });
  assert.deepEqual(trace.server, { name: 'srv', version: '1' });
  assert.deepEqual(trace.tools.map((tool) => tool.name), ['first', 'second']);
  assert.deepEqual(trace.calls.map((call) => call.id), ['1', '2']);
  assert.equal(trace.calls[0].args.token, '[REDACTED]');
  assert.equal(trace.calls[0].result.content[0].text, 'café ✓');
  assert.deepEqual(trace.calls[1].error, { code: -32001, message: 'failed' });
  assert.equal(trace.redactions, 2);
  assert.equal(trace.tools[0].description, 'Bearer [REDACTED]');
  assert.ok(snapshots.every((snapshot) => !JSON.stringify(snapshot).includes('supersecret')));
});

test('creates empty snapshot and handles EOF and missing executables', async () => {
  const snapshots = [];
  const sink = new Writable({ write(chunk, encoding, cb) { cb(); } });
  assert.equal(await record({ command: process.execPath,
    args: ['-e', "process.stdin.resume(); process.stdin.on('end', () => process.exit(7))"],
    input: Readable.from([]), output: sink, onTrace: (trace) => snapshots.push(trace) }), 7);
  assert.deepEqual(snapshots.at(-1).tools, []);
  await assert.rejects(record({ command: '/nonexistent/spool-command', args: [],
    input: Readable.from([]), output: sink, onTrace() {} }), { code: 'ENOENT' });
});

test('callback errors terminate the child and reject', async () => {
  const input = new PassThrough();
  const output = new Writable({ write(chunk, encoding, cb) { cb(); } });
  let count = 0;
  const run = record({ command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], input, output,
    onTrace() { if (++count > 1) throw new SyntaxError('callback failed'); } });
  input.write(line(req(1, 'initialize', { clientInfo: { name: 'c', version: '1' } })));
  await assert.rejects(run, /callback failed/);
});

test('oversized and invalid lines pass through without affecting later messages', async () => {
  const large = `${'x'.repeat(8 * 1024 * 1024 + 1)}\n`;
  const request = line(req(1, 'tools/call', { name: 'valid', arguments: {} }));
  const input = Readable.from([large, request]);
  let forwarded = 0;
  let warnings = 0;
  const output = new Writable({ write(chunk, encoding, cb) { forwarded += chunk.length; cb(); } });
  const snapshots = [];
  const server = `
    let buf = '';
    process.stdin.on('data', chunk => { process.stdout.write(chunk); buf += chunk; });
    process.stdin.on('end', () => {
      process.stdout.write(${JSON.stringify(line(response(1, { content: [] })))});
    });
  `;
  assert.equal(await record({ command: process.execPath, args: ['-e', server], input, output,
    onTrace: (trace) => snapshots.push(trace), onLimit: () => warnings++ }), 0);
  assert.equal(warnings, 1);
  assert.equal(forwarded, Buffer.byteLength(large + request + line(response(1, { content: [] }))));
  assert.equal(snapshots.at(-1).calls[0].name, 'valid');
});

test('terminates a child that ignores EOF', { timeout: 8000 }, async () => {
  const output = new Writable({ write(chunk, encoding, cb) { cb(); } });
  const result = await record({ command: process.execPath,
    args: ['-e', "process.stdin.resume(); setInterval(() => {}, 1000)"], input: Readable.from([]),
    output, onTrace() {} });
  assert.equal(result, 143);
});
