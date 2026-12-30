import { redact } from './redact.js';
import { validateTrace } from './trace.js';

const MARK = '[REDACTED]';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function forkTrace(trace, id, replacement) {
  validateTrace(trace);
  if (typeof id !== 'string') throw new Error('Call ID must be a string.');
  const index = trace.calls.findIndex(call => call.id === id);
  if (index < 0) throw new Error('Call ID not found in trace.');
  if (!isObject(replacement)) throw new Error('Replacement must be an object.');
  const keys = Object.keys(replacement);
  if (keys.length !== 1 || (keys[0] !== 'result' && keys[0] !== 'error')) {
    throw new Error('Replacement must contain exactly one of result or error.');
  }

  const field = keys[0];
  const call = trace.calls[index];
  const edited = { ...call, edited: true };
  delete edited.result;
  delete edited.error;
  edited[field] = replacement[field];
  const staged = { ...trace, calls: trace.calls.map((entry, i) => (i === index ? edited : entry)) };
  // Previous search results only describe the outcomes they were saved with.
  delete staged.decisionEvidence;

  // Validate the supplied structure before redaction can collapse deep or
  // sensitive subtrees, then validate the returned trace after masking.
  validateTrace(staged);
  edited[field] = redact(replacement[field]).value;
  const forked = { ...staged, redactions: 0 };
  forked.redactions = JSON.stringify(forked).split(MARK).length - 1;
  return validateTrace(forked);
}
