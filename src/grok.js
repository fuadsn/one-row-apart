import { createReplay } from "./match.js";

const ENDPOINT = "https://api.grok.com/v1/responses";
const MAX_CALLS = 32;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 60_000;

/** Build a dry-run body from the tool catalog only, never the recorded exchanges. */
export function buildRequest(trace, prompt, model = "grok-4.7") {
  return {
    model,
    store: false,
    include: ["reasoning.encrypted_content"],
    max_output_tokens: 8192,
    input: [{ role: "user", content: prompt }],
    tools: trace.tools.map(({ name, description, inputSchema }) => ({
      type: "function",
      name,
      ...(description !== undefined && { description }),
      parameters: inputSchema,
    })),
  };
}

/** Limit decoded bytes while streaming, even for compressed or chunked responses. */
async function readResponse(response) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > MAX_RESPONSE_BYTES) throw new RangeError();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
}

async function requestOutput(request, apiKey, fetchImpl) {
  const body = JSON.stringify(request);
  if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) {
    throw new Error("Grok request exceeds the size limit.");
  }
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: "POST",
      redirect: "error",
      signal,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body,
    });
  } catch {
    throw new Error(signal.aborted ? "Grok request timed out." : "Grok request failed.");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Grok request failed (HTTP ${response.status}).`);
  }

  let data;
  try {
    data = await readResponse(response);
  } catch {
    if (signal.aborted) throw new Error("Grok request timed out.");
    throw new Error("Invalid or oversized Grok response.");
  }
  if (
    data?.error ||
    (data?.status && data.status !== "completed") ||
    !Array.isArray(data?.output) ||
    data.output.some((item) => typeof item?.type !== "string")
  ) {
    throw new Error("Invalid or incomplete Grok response.");
  }
  return data.output;
}

function parseArguments(call) {
  if (
    typeof call.name !== "string" || !call.name ||
    typeof call.call_id !== "string" || !call.call_id ||
    typeof call.arguments !== "string"
  ) {
    throw new Error("Invalid Grok function call.");
  }
  let args;
  try {
    args = JSON.parse(call.arguments);
  } catch {
    throw new Error("Invalid Grok function arguments.");
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Expected a Grok function argument object.");
  }
  return args;
}

/** Run a bounded stateless conversation. Only the offline replay can answer calls. */
export async function runGrok(
  trace,
  { prompt, model, apiKey, fetchImpl = globalThis.fetch, maxTurns = 6 },
) {
  if (typeof apiKey !== "string" || !apiKey.trim()) throw new Error("Grok API key required.");
  if (!Number.isInteger(maxTurns) || maxTurns < 1 || maxTurns > 12) {
    throw new RangeError("maxTurns must be an integer from 1 to 12.");
  }

  const request = buildRequest(trace, prompt, model);
  const replay = createReplay(trace);
  const calls = [];
  for (let turns = 1; turns <= maxTurns; turns++) {
    const output = await requestOutput(request, apiKey, fetchImpl);
    const pending = output.filter((item) => item.type === "function_call");
    if (!pending.length) {
      const text = output
        .filter((item) => item.type === "message" && Array.isArray(item.content))
        .flatMap((item) => item.content)
        .filter((part) => part?.type === "output_text" && typeof part.text === "string")
        .map((part) => part.text)
        .join("\n");
      if (!text.trim()) throw new Error("Grok returned no answer.");
      return { text, calls, turns };
    }
    if (calls.length + pending.length > MAX_CALLS) {
      throw new Error("Grok tool call limit exceeded.");
    }

    // With store:false, Grok needs every prior output item, including encrypted reasoning.
    request.input = request.input.concat(output);
    for (const call of pending) {
      // A recorded server error can itself have the replay miss code (-32004).
      const before = replay.remaining();
      const { result, error } = replay.call(call.name, parseArguments(call));
      calls.push({ name: call.name, matched: replay.remaining() < before });
      request.input.push({
        type: "function_call_output",
        call_id: call.call_id,
        output: JSON.stringify(error ? { error } : result),
      });
    }
  }
  throw new Error("Grok turn limit reached without an answer.");
}
