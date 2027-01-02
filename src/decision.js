import { createReplay } from "./match.js";

class UnrecordedCallError extends Error {
  constructor() {
    super("Decision used an unrecorded tool call");
  }
}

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
    if (!unrecorded) throw new Error("Decision failed");
  }
  if (unrecorded) throw new UnrecordedCallError();
  if (!isDecisionLabel(decision)) {
    throw new Error("Invalid decision label");
  }
  return { decision, calls };
}

/** Keep the consumed path even when a policy fails or requests an unavailable attempt. */
export async function observeDecision(trace, policy) {
  const callIds = [];
  try {
    const { decision } = await runDecision(trace, policy, id => callIds.push(id));
    return { decision, callIds };
  } catch (error) {
    const status = error instanceof UnrecordedCallError ? "incomplete" : "error";
    return { status, error: error.message, callIds };
  }
}
