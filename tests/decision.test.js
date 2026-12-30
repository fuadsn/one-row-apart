import test from "node:test";
import assert from "node:assert/strict";
import { runDecision } from "../src/decision.js";

const trace = () => ({
  calls: [
    { name: "lookup", args: {}, result: { content: [{ type: "text", text: "value" }], isError: true } },
    { name: "fail", args: {}, error: { code: -32004, message: "recorded", data: { detail: "x" } } },
  ],
});

test("returns results, counts calls, and starts fresh without mutating input", async () => {
  const input = trace();
  const original = structuredClone(input);
  const decide = async (call) => {
    const result = await call("lookup");
    assert.equal(result.isError, true);
    result.content[0].text = "changed";
    return true;
  };
  assert.deepEqual(await runDecision(input, decide), { decision: true, calls: 1 });
  assert.deepEqual(await runDecision(input, decide), { decision: true, calls: 1 });
  assert.deepEqual(input, original);
});

test("recorded RPC errors retain code and data, even for mismatch code", async () => {
  const result = await runDecision(trace(), async (call) => {
    await assert.rejects(call("fail"), (error) => {
      assert.ok(error instanceof Error);
      assert.equal(error.code, -32004);
      assert.deepEqual(error.data, { detail: "x" });
      return true;
    });
    return 4;
  });
  assert.deepEqual(result, { decision: 4, calls: 1 });
});

test("unrecorded calls reject even if caught, including exhausted recordings", async () => {
  for (const decide of [
    async (call) => { await call("missing").catch(() => {}); return "ok"; },
    async (call) => { await call("lookup", { wrong: true }).catch(() => {}); return "ok"; },
    async (call) => { await call("lookup"); await call("lookup").catch(() => {}); return "ok"; },
    async (call) => { await call("missing"); },
  ]) {
    await assert.rejects(runDecision(trace(), decide), /unrecorded/);
  }
});

test("callback failures are sanitized", async () => {
  await assert.rejects(runDecision(trace(), () => { throw new Error("secret payload"); }), (error) => {
    assert.match(error.message, /decision/i);
    assert.doesNotMatch(error.message, /secret payload/);
    return true;
  });
});

test("accepts only bounded primitive labels", async () => {
  for (const label of ["a", "x".repeat(128), false, 0, -1.5]) {
    assert.deepEqual(await runDecision(trace(), () => label), { decision: label, calls: 0 });
  }
  for (const label of ["", "  ", "x".repeat(129), NaN, Infinity, null, undefined, {}, []]) {
    await assert.rejects(runDecision(trace(), () => label), /decision/i);
  }
});
