import { redact } from './redact.js';
import { countMarkers, validateTrace } from './trace.js';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A new experiment invalidates findings saved against the old responses. */
function forkBase(trace, calls) {
  const { decisionEvidence, fieldEvidence, ...base } = trace;
  return { ...base, calls };
}

export function editedTrace(trace, calls) {
  const fork = forkBase(trace, calls);
  fork.redactions = countMarkers(fork);
  return validateTrace(fork);
}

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
  const calls = trace.calls.map((entry, i) => (i === index ? edited : entry));

  // Validate the supplied structure before redaction can collapse deep or
  // sensitive subtrees, then validate the returned trace after masking.
  validateTrace(forkBase(trace, calls));
  edited[field] = redact(replacement[field]).value;
  return editedTrace(trace, calls);
}
