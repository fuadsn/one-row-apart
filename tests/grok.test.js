import assert from "node:assert/strict";
import test from "node:test";
import { buildRequest, runGrok } from "../src/grok.js";

const inputSchema = {
  type: "object",
  properties: { build: { type: "integer" } },
  required: ["build"],
};
const tool = { name: "get_build", description: "Read a build.", inputSchema };
const result = { content: [{ type: "text", text: "Recorded build output" }] };
// Even a recorded server error with the replay miss code is a match.
const error = { code: -32004, message: "Recorded failure" };
const trace = {
  server: { name: "private-server", version: "1.0" },
  tools: [{ ...tool, _meta: { private: true } }],
  calls: [
    { name: tool.name, args: { build: 12 }, result },
    { name: tool.name, args: { build: 12 }, error },
  ],
};
const options = { prompt: "Check build 12", apiKey: "mock-credential" };
const call = (id, build = 12) => ({
  type: "function_call",
  call_id: id,
  name: tool.name,
  arguments: JSON.stringify({ build }),
});
const answer = {
  type: "message",
  role: "assistant",
  content: [{ type: "output_text", text: "Done" }],
};

test("dry run sends the prompt and function schemas, not trace metadata or calls", () => {
  const request = buildRequest(trace, options.prompt);
  assert.equal(request.model, "grok-4.7");
  assert.equal(request.store, false);
  assert.deepEqual(request.include, ["reasoning.encrypted_content"]);
  assert.deepEqual(request.input, [{ role: "user", content: options.prompt }]);
  assert.deepEqual(request.tools, [
    { name: tool.name, type: "function", description: tool.description, parameters: inputSchema },
  ]);
  assert.doesNotMatch(JSON.stringify(request), /Recorded|private|mock-credential/);
});

test("answers parallel calls offline, preserves FIFO and resends all output items", async () => {
  const reasoning = { type: "reasoning", encrypted_content: "opaque" };
  const first = [reasoning, call("miss", 42), call("ok")];
  const second = [call("failed"), call("exhausted")];
  const turns = [first, second, [answer]];
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, ...init, body: JSON.parse(init.body) });
    return Response.json({ status: "completed", output: turns.shift() });
  };
  const response = await runGrok(trace, { ...options, model: "custom", fetchImpl });
  assert.deepEqual(response, {
    text: "Done",
    calls: [false, true, true, false].map(matched => ({ name: tool.name, matched })),
    turns: 3,
  });
  assert.equal(requests.length, 3);
  for (const req of requests) {
    assert.equal(req.url, "https://api.grok.com/v1/responses");
    assert.equal(req.method, "POST");
    assert.equal(req.redirect, "error");
    assert.ok(req.signal instanceof AbortSignal);
    assert.equal(req.headers.Authorization, `Bearer ${options.apiKey}`);
    assert.equal(req.body.model, "custom");
    assert.equal(req.body.store, false);
    assert.equal(req.body.previous_response_id, undefined);
    assert.doesNotMatch(JSON.stringify(req.body), /mock-credential/);
  }
  const [a, b, c] = requests.map(req => req.body.input);
  assert.deepEqual(a, [{ role: "user", content: options.prompt }]);
  assert.deepEqual(b.slice(0, -2), [...a, ...first]);
  assert.deepEqual(c.slice(0, -2), [...b, ...second]);
  const outputs = c.filter(item => item.type === "function_call_output");
  assert.deepEqual(outputs.map(item => item.call_id), ["miss", "ok", "failed", "exhausted"]);
  const values = outputs.map(item => JSON.parse(item.output));
  assert.equal(values[0].error.code, -32004);
  assert.deepEqual(values[1], result);
  assert.deepEqual(values[2], { error });
  assert.equal(values[3].error.code, -32004);
});

test("requires an explicit key and bounds turns before making requests", async () => {
  let count = 0;
  const fetchImpl = async () => Response.json({ output: [call(String(++count))] });
  await assert.rejects(runGrok(trace, { fetchImpl }), /key required/);
  for (const maxTurns of [0, 1.5, Infinity]) {
    await assert.rejects(runGrok(trace, { ...options, maxTurns, fetchImpl }), /maxTurns/);
  }
  assert.equal(count, 0);
  await assert.rejects(runGrok(trace, { ...options, fetchImpl }), /turn limit/);
  assert.equal(count, 6);
});

test("bounds tool fan-out, streamed responses and outgoing context", async () => {
  const many = Array.from({ length: 33 }, (_, i) => call(String(i)));
  const fetchImpl = async () => Response.json({ output: many });
  await assert.rejects(runGrok(trace, { ...options, fetchImpl }), /call limit/);
  const large = "x".repeat(2 * 1024 * 1024);
  await assert.rejects(runGrok(trace, {
    ...options,
    fetchImpl: async () => Response.json({ output: [answer], extra: large }),
  }), /oversized/);
  await assert.rejects(runGrok(trace, {
    ...options, prompt: large.repeat(6), fetchImpl,
  }), /request exceeds/);
});

test("propagates a finite timeout signal to fetch and hides abort details", async (t) => {
  const timeout = t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  const fetchImpl = async (_, { signal }) => signal.throwIfAborted();
  await assert.rejects(runGrok(trace, { ...options, fetchImpl }), /timed out/);
  assert.equal(timeout.mock.calls[0].arguments[0], 60_000);
});

test("network, API and parsing errors never echo provider text or credentials", async () => {
  const sensitive = "mock-credential: private provider text";
  const failures = [
    async () => { throw new Error(sensitive); },
    async () => new Response(sensitive, { status: 401 }),
    async () => new Response(sensitive),
    async () => Response.json({ error: { message: sensitive }, output: [answer] }),
    async () => Response.json({ output: [] }),
    async () => Response.json({ output: [{ ...call("bad"), arguments: sensitive }] }),
    async () => Response.json({ output: [{ ...call("bad"), arguments: "null" }] }),
    async () => Response.json({ output: [{ type: "function_call" }] }),
  ];
  for (const fetchImpl of failures) {
    await assert.rejects(runGrok(trace, { ...options, fetchImpl }), err => {
      assert.match(err.message, /Grok/);
      assert.doesNotMatch(err.message, /mock-credential|private provider text/);
      return true;
    });
  }
});
