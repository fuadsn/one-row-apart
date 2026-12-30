import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createReplay } from "../src/replay.js";

const text = (value) => ({ content: [{ type: "text", text: value }] });
const schema = { type: "object", properties: {} };
const trace = (...calls) => ({
  format: "spool/1",
  createdAt: "2026-12-30T07:00:00.000Z",
  client: { name: "fixture-client", version: "1.0" },
  server: { name: "fixture-server", version: "1.0" },
  tools: [
    {
      name: "lookup",
      title: "Look up an item",
      description: "Recorded tool description",
      inputSchema: schema,
      annotations: { readOnlyHint: true },
    },
    { name: "status", inputSchema: schema },
    { name: "unused", inputSchema: schema },
  ],
  redactions: 0,
  calls: calls.map((call, index) => ({
    id: String(index + 1),
    startMs: index,
    durationMs: 1,
    ...call,
  })),
});

test("matches structural arguments and consumes repeated keys FIFO, independently", () => {
  const lookup = (args, value) => ({ name: "lookup", args, result: text(value) });
  const original = { nested: { a: true, b: 2 }, ordered: [1, "2"] };
  const reordered = { ordered: [1, "2"], nested: { b: 2, a: true } };
  const disjoint = { ...original, ordered: ["2", 1] };
  const replay = createReplay(
    trace(
      lookup(original, "first"),
      lookup(disjoint, "different arguments"),
      lookup(reordered, "second"),
      { name: "status", args: {}, result: text("different tool") },
    ),
  );

  assert.equal(replay.remaining(), 4);
  assert.deepEqual(replay.call("status"), { result: text("different tool") });
  assert.deepEqual(replay.call("lookup", disjoint), { result: text("different arguments") });
  assert.deepEqual(replay.call("lookup", reordered), { result: text("first") });
  assert.deepEqual(replay.call("lookup", original), { result: text("second") });
  assert.equal(replay.remaining(), 0);
  assert.match(replay.call("lookup", original).error.message, /already been used/i);
  assert.equal(replay.remaining(), 0);
});

test("mismatches explain the failure without echoing input or advancing", () => {
  const replay = createReplay(trace({ name: "lookup", args: { n: 1 }, result: text("ok") }));
  const attempts = [
    [replay.call("synthetic-private-name", {}), /no recorded calls/i],
    [replay.call("lookup", { "synthetic-private-key": "synthetic-private-value" }), /no recording matches/i],
    [replay.call("lookup", { n: "1" }), /no recording matches/i],
    [replay.call("lookup", null), /JSON object/i],
  ];
  for (const [{ error }, reason] of attempts) {
    assert.equal(error.code, -32004);
    assert.match(error.message, reason);
    assert.doesNotMatch(JSON.stringify(error), /synthetic-private/);
  }
  assert.equal(replay.remaining(), 1);
  assert.deepEqual(replay.call("lookup", { n: 1 }), { result: text("ok") });
});

test("sanitizes incoming arguments before matching already-redacted recordings", () => {
  const replay = createReplay(
    trace({
      name: "lookup",
      args: { apiKey: "[REDACTED]", id: 17 },
      result: text("ok"),
    }),
  );
  assert.deepEqual(replay.call("lookup", { id: 17, apiKey: "fixture-only-value" }), {
    result: text("ok"),
  });
});

test("consumes tool-level and JSON-RPC errors as recorded outcomes", () => {
  const result = { ...text("cannot look up item"), isError: true };
  const error = { code: -32017, message: "Unavailable", data: { retry: false } };
  const fixture = trace(
    { name: "lookup", args: {}, result },
    { name: "lookup", args: {}, error },
    { name: "lookup", args: {}, result: text("recovered") },
  );
  const ids = [];
  const replay = createReplay(fixture, id => ids.push(id));

  assert.deepEqual(replay.call("lookup"), { result });
  assert.equal(replay.call("lookup", { other: true }).error.code, -32004);
  assert.deepEqual(replay.call("lookup"), { error });
  assert.deepEqual(replay.call("lookup"), { result: text("recovered") });
  assert.deepEqual(ids, ["1", "2", "3"]);
  assert.equal(replay.remaining(), 0);
  assert.deepEqual(createReplay(fixture).call("lookup"), { result });
});

test("official MCP client replays captured tools and outcomes over stdio", { timeout: 10_000 }, async (t) => {
  const toolError = { ...text("tool error"), isError: true };
  const rpcError = { code: -32017, message: "Upstream unavailable", data: { retry: false } };
  const fixture = trace(
    { name: "lookup", args: { id: 1 }, result: toolError },
    { name: "lookup", args: { id: 1 }, error: rpcError },
    { name: "status", args: {}, result: { ...text("ready"), structuredContent: { ready: true } } },
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--input-type=module",
      "--eval",
      "const { serveReplay } = await import(process.argv[1]); await serveReplay(JSON.parse(process.argv[2]));",
      "--",
      new URL("../src/replay.js", import.meta.url).href,
      JSON.stringify(fixture),
    ],
  });
  const client = new Client({ name: "replay-test", version: "1.0" });
  t.after(() => client.close());

  await client.connect(transport);
  assert.deepEqual(client.getServerVersion(), fixture.server);
  assert.deepEqual((await client.listTools()).tools, fixture.tools);
  await assert.rejects(client.callTool({ name: "lookup", arguments: { id: 2 } }), {
    code: -32004,
    message: /no recording matches/i,
  });
  // An own "__proto__" key is JSON data, not an empty arguments object.
  await assert.rejects(
    client.callTool({ name: "status", arguments: JSON.parse('{"__proto__":"ordinary-key"}') }),
    { code: -32004 },
  );
  assert.deepEqual(await client.callTool({ name: "status" }), fixture.calls[2].result);
  assert.deepEqual(await client.callTool({ name: "lookup", arguments: { id: 1 } }), toolError);
  await assert.rejects(client.callTool({ name: "lookup", arguments: { id: 1 } }), {
    code: rpcError.code,
    message: `MCP error ${rpcError.code}: ${rpcError.message}`,
    data: rpcError.data,
  });
  await assert.rejects(client.callTool({ name: "lookup", arguments: { id: 1 } }), {
    code: -32004,
    message: /already been used/i,
  });
});
