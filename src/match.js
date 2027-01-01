import { redact } from "./redact.js";
import { describeMismatch, mismatchReasons } from "./mismatch.js";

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

/** Index an already-sanitized Spool trace; each independent caller gets fresh queues. */
export function createReplay(trace, onMatch) {
  const tools = new Map();
  let remaining = trace.calls.length;
  let requestNumber = 0;

  for (const [index, { id, name, args, result, error }] of trace.calls.entries()) {
    if (!tools.has(name)) tools.set(name, new Map());
    const queues = tools.get(name);
    const key = canonicalJson(args);
    if (!queues.has(key)) queues.set(key, { entries: [], next: 0 });
    queues.get(key).entries.push({ id, index, response: structuredClone(error ? { error } : { result }) });
  }

  return {
    /** Replay the next matching entry, or return an error without consuming it. */
    call(name, args = {}, onMismatch) {
      requestNumber++;
      const queues = tools.get(name);
      let masked = null;
      let key;

      function miss(reason) {
        onMismatch?.(describeMismatch(reason, requestNumber, name, masked, tools, key));
        return { error: { code: -32004, message: `Replay mismatch: ${mismatchReasons[reason]}` } };
      }

      if (!queues && !onMismatch) return miss("unrecorded-tool");
      if (isArgumentObject(args)) {
        try {
          masked = redact(args).value;
          key = canonicalJson(masked);
        } catch {
          masked = null;
        }
      }
      if (!queues) return miss("unrecorded-tool");
      if (key === undefined) return miss("invalid-arguments");
      const queue = queues.get(key);
      if (!queue) return miss("arguments");
      if (queue.next === queue.entries.length) return miss("exhausted");
      remaining -= 1;
      const { id, response } = queue.entries[queue.next++];
      onMatch?.(id);
      return response;
    },
    remaining: () => remaining,
  };
}
