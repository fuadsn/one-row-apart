import { createReplay } from "./match.js";

export function isDecisionLabel(value) {
  return (typeof value === "string" && value.length <= 128 && value.trim().length > 0) ||
    typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
}

/** Run a decision against an independent in-memory replay. Tool calls must be awaited. */
export async function runDecision(trace, decide, onMatch) {
  const replay = createReplay(trace, onMatch);
  let calls = 0;
  let unrecorded = false;

  async function callTool(name, args = {}) {
    calls += 1;
    const before = replay.remaining();
    const response = replay.call(name, args);
    if (replay.remaining() === before) unrecorded = true;
    if (response.error) {
      const error = new Error(response.error.message);
      error.code = response.error.code;
      if (Object.hasOwn(response.error, "data")) error.data = response.error.data;
      throw error;
    }
    return response.result;
  }

  let decision;
  try {
    decision = await decide(callTool);
  } catch {
    if (unrecorded) throw new Error("Decision used an unrecorded tool call");
    throw new Error("Decision failed");
  }
  if (unrecorded) throw new Error("Decision used an unrecorded tool call");
  if (!isDecisionLabel(decision)) {
    throw new Error("Invalid decision label");
  }
  return { decision, calls };
}
