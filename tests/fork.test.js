import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { forkTrace } from '../src/fork.js';
import { validateTrace } from '../src/trace.js';

const fixture = () => JSON.parse(readFileSync(new URL('../examples/release.spool.json', import.meta.url), 'utf8'));
const markerCount = trace => JSON.stringify(trace).split('[REDACTED]').length - 1;
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Reflect.ownKeys(value)) deepFreeze(value[key]);
  }
  return value;
};
const nested = (levels, leaf) => {
  let value = leaf;
  while (levels--) value = { next: value };
  return value;
};

test('replaces one call and preserves every other field and call', () => {
  const trace = fixture();
  const snapshot = structuredClone(trace);
  const replacement = {
    result: { content: [{ type: 'text', text: 'replaced output' }], structuredContent: { status: 'ok' } },
  };
  const fork = forkTrace(trace, '2', replacement);

  assert.deepEqual(trace, snapshot);
  assert.notEqual(fork, trace);
  assert.notEqual(fork.calls, trace.calls);
  assert.equal(fork.calls.length, trace.calls.length);
  assert.equal(fork.format, trace.format);
  assert.equal(fork.createdAt, trace.createdAt);
  assert.deepEqual(fork.client, trace.client);
  assert.deepEqual(fork.server, trace.server);
  assert.deepEqual(fork.tools, trace.tools);
  assert.equal(fork.redactions, trace.redactions);

  const edited = fork.calls[1];
  assert.equal(edited.edited, true);
  assert.equal(edited.id, '2');
  assert.equal(edited.name, trace.calls[1].name);
  assert.deepEqual(edited.args, trace.calls[1].args);
  assert.equal(edited.startMs, trace.calls[1].startMs);
  assert.equal(edited.durationMs, trace.calls[1].durationMs);
  assert.deepEqual(edited.result, replacement.result);
  assert.equal(Object.hasOwn(edited, 'error'), false);
  for (const [i, call] of trace.calls.entries()) {
    if (i !== 1) assert.equal(fork.calls[i], call);
  }
  assert.equal(validateTrace(fork), fork);
});

test('supports switching between result and error without retaining old output', () => {
  const trace = fixture();
  const originalResult = trace.calls[1].result;

  const failed = forkTrace(trace, '2', {
    error: { code: -32001, message: 'forced failure', data: { retryable: false } },
  });
  assert.equal(failed.calls[1].edited, true);
  assert.equal(Object.hasOwn(failed.calls[1], 'result'), false);
  assert.deepEqual(failed.calls[1].error, { code: -32001, message: 'forced failure', data: { retryable: false } });
  assert.ok(!JSON.stringify(failed).includes(originalResult.content[0].text));

  const succeeded = forkTrace(trace, '4', { result: { content: [{ type: 'text', text: 'now healthy' }] } });
  assert.equal(succeeded.calls[3].edited, true);
  assert.equal(Object.hasOwn(succeeded.calls[3], 'error'), false);
  assert.equal(succeeded.calls[3].result.isError, undefined);
  assert.equal(trace.calls[3].result.isError, true);
  validateTrace(failed);
  validateTrace(succeeded);
});

test('marks identical replacements as edited and returns fresh objects', () => {
  const trace = fixture();
  const call = trace.calls[0];
  const replacement = { result: structuredClone(call.result) };
  const fork = forkTrace(trace, call.id, replacement);

  assert.equal(fork.calls[0].edited, true);
  assert.notEqual(fork.calls[0], call);
  assert.deepEqual(fork.calls[0].result, call.result);
  assert.notEqual(fork.calls[0].result, call.result);
  assert.equal(call.edited, undefined);
  assert.equal(trace.calls[0].edited, undefined);
});

test('redacts replacement output and recalculates redaction markers', () => {
  const trace = fixture();
  trace.calls[1].result.content[0].text = 'old output with [REDACTED] marker';
  trace.redactions = 2;
  const snapshot = structuredClone(trace);

  const fork = forkTrace(trace, '2', {
    result: {
      content: [{ type: 'text', text: 'Authorization: Bearer topsecretvalue' }],
      structuredContent: { apiKey: 'sk-example-secret-value', note: 'safe' },
    },
  });
  const edited = fork.calls[1];
  assert.equal(edited.result.content[0].text, 'Authorization: Bearer [REDACTED]');
  assert.equal(edited.result.structuredContent.apiKey, '[REDACTED]');
  assert.equal(edited.result.structuredContent.note, 'safe');
  assert.ok(!JSON.stringify(fork).includes('topsecretvalue'));
  assert.ok(!JSON.stringify(fork).includes('sk-example-secret-value'));
  assert.ok(!JSON.stringify(fork).includes('old output with'));
  assert.equal(fork.redactions, markerCount(fork));
  assert.equal(fork.redactions, 3);
  assert.deepEqual(trace, snapshot);

  const errorFork = forkTrace(trace, '2', {
    error: { code: -32002, message: 'denied', data: { password: 'hunter2', detail: 'safe' } },
  });
  assert.equal(errorFork.calls[1].error.data.password, '[REDACTED]');
  assert.equal(errorFork.calls[1].error.data.detail, 'safe');
  assert.ok(!JSON.stringify(errorFork).includes('hunter2'));
  assert.equal(errorFork.redactions, markerCount(errorFork));
});

test('rejects invalid traces, IDs and replacement shapes', () => {
  const trace = fixture();
  const ok = { result: { content: [] } };
  assert.throws(() => forkTrace({ ...trace, format: 'spool/2' }, '1', ok), /Spool v1/);
  assert.throws(() => forkTrace(trace, 1, ok), /Call ID/);
  assert.throws(() => forkTrace(trace, '', ok), /not found/);
  assert.throws(() => forkTrace(trace, 'missing', ok), /not found/);

  for (const bad of [
    null,
    undefined,
    [],
    'result',
    42,
    {},
    { output: { content: [] } },
    { result: { content: [] }, error: { code: 1, message: 'x' } },
    { result: { content: [] }, extra: true },
    Object.assign(Object.create({ result: { content: [] } }), {}),
  ]) {
    assert.throws(() => forkTrace(trace, '1', bad), /Replacement must/);
  }

  for (const bad of [
    { result: null },
    { result: {} },
    { result: { content: 'no' } },
    { result: { content: [{}] } },
    { result: { content: [{ type: 3 }] } },
    { result: { content: [], isError: 'yes' } },
    { error: null },
    { error: {} },
    { error: { code: 1.5, message: 'x' } },
    { error: { code: '1', message: 'x' } },
    { error: { code: 1, message: 3 } },
  ]) {
    assert.throws(() => forkTrace(trace, '1', bad), /Invalid trace entry/);
  }
});

test('rejects excessive nesting and oversized output', () => {
  const trace = fixture();
  assert.doesNotThrow(() => forkTrace(trace, '2', {
    result: { content: [], structuredContent: nested(20, { leaf: true }) },
  }));
  assert.throws(() => forkTrace(trace, '2', {
    result: { content: [], structuredContent: nested(50, { leaf: true }) },
  }), /nesting/);
  assert.throws(() => forkTrace(trace, '2', {
    result: { content: [], structuredContent: { credentials: nested(50, 'secret') } },
  }), /nesting/);
  assert.throws(() => forkTrace(trace, '2', {
    error: { code: -32000, message: 'x', data: nested(50, null) },
  }), /nesting/);
  assert.throws(() => forkTrace(trace, '2', {
    result: { content: [{ type: 'text', text: 'x'.repeat(8 * 1024 * 1024) }] },
  }), /8 MiB/);
});

test('never mutates frozen trace or replacement inputs', () => {
  const trace = deepFreeze(fixture());
  const before = JSON.stringify(trace);
  const replacement = deepFreeze({
    result: {
      content: [{ type: 'text', text: 'token ghp_abcdefghijklmnopqrstuvwxyz' }],
      structuredContent: { apiKey: 'secret-value' },
    },
  });
  const replacementBefore = JSON.stringify(replacement);

  const fork = forkTrace(trace, '2', replacement);
  assert.equal(JSON.stringify(trace), before);
  assert.equal(JSON.stringify(replacement), replacementBefore);
  assert.equal(replacement.result.structuredContent.apiKey, 'secret-value');
  assert.equal(fork.calls[1].result.structuredContent.apiKey, '[REDACTED]');
  assert.notEqual(fork.calls[1].result, replacement.result);
  assert.ok(!JSON.stringify(fork).includes('ghp_'));
  assert.equal(fork.redactions, markerCount(fork));
});
