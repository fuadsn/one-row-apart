import { redact } from "./redact.js";

export const isArgumentObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Encode JSON structurally, sorting object keys but preserving array order. */
export function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  const json = JSON.stringify(value);
  if (json === undefined || (typeof value === "number" && !Number.isFinite(value))) {
    throw new TypeError("Expected JSON data");
  }
  return json;
}

function mismatch(reason) {
  return { error: { code: -32004, message: `Replay mismatch: ${reason}` } };
}

/** Index an already-sanitized Spool trace; each independent caller gets fresh queues. */
export function createReplay(trace, onMatch) {
  const tools = new Map();
  let remaining = trace.calls.length;

  for (const { id, name, args, result, error } of trace.calls) {
    if (!tools.has(name)) tools.set(name, new Map());
    const queues = tools.get(name);
    const key = canonicalJson(args);
    if (!queues.has(key)) queues.set(key, { entries: [], next: 0 });
    queues.get(key).entries.push({ id, response: structuredClone(error ? { error } : { result }) });
  }

  return {
    /** Replay the next matching entry, or return an error without consuming it. */
    call(name, args = {}) {
      const queues = tools.get(name);
      if (!queues) {
        return mismatch("This tool has no recorded calls. Check the tool list and trace.");
      }

      if (!isArgumentObject(args)) {
        return mismatch("Tool arguments must be a JSON object.");
      }
      let key;
      try {
        key = canonicalJson(redact(args).value);
      } catch {
        return mismatch("Tool arguments must be a JSON object.");
      }

      const queue = queues.get(key);
      if (!queue) {
        return mismatch("No recording matches these arguments. Use the arguments from a recorded call.");
      }
      if (queue.next === queue.entries.length) {
        return mismatch("All recordings matching these arguments have already been used. Restart replay to reuse them.");
      }
      remaining -= 1;
      const { id, response } = queue.entries[queue.next++];
      onMatch?.(id);
      return response;
    },
    remaining: () => remaining,
  };
}
