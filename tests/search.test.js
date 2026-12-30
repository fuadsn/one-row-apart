import assert from "node:assert/strict";
import test from "node:test";
import { searchChanges } from "../src/search.js";

test("finds the globally smallest match even for a non-monotone predicate", async () => {
  const calls = [];
  const matches = new Set(["1,3", "2,3", "0,1,2"]);
  const result = await searchChanges(4, 15, (indices) => {
    calls.push(indices);
    return matches.has(indices.join(","));
  });

  assert.deepEqual(result, [1, 3]);
  assert.deepEqual(calls, [
    [0],
    [1],
    [2],
    [3],
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
  ]);
  assert.equal(new Set(calls).size, calls.length);
});

test("awaits each trial and accepts a match on the last allowed call", async () => {
  let active = 0;
  let calls = 0;
  const result = await searchChanges(5, 2, async (indices) => {
    assert.equal(active++, 0);
    calls++;
    await Promise.resolve();
    active--;
    return indices[0] === 1;
  });

  assert.deepEqual(result, [1]);
  assert.equal(calls, 2);
  assert.equal(active, 0);
});

test("tests the full set, skips the empty set, and stops on exhaustion", async () => {
  const expected = [[0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]];
  const calls = [];
  assert.deepEqual(
    await searchChanges(3, 7, (indices) => indices.length === 3),
    [0, 1, 2],
  );
  assert.deepEqual(await searchChanges(1, 1, () => true), [0]);
  const exhausted = await searchChanges(3, 128, (indices) => {
    calls.push(indices);
    return false;
  });
  assert.equal(exhausted, null);
  assert.deepEqual(calls, expected);
});

test("honors a strict budget for 2000 indices", async () => {
  const calls = [];
  const result = await searchChanges(2000, 128, (indices) => {
    calls.push(indices);
    return false;
  });
  assert.equal(result, null);
  assert.deepEqual(calls, Array.from({ length: 128 }, (_, i) => [i]));
});

test("rejects invalid bounds before calling the predicate", async () => {
  const invalidBounds = [[0, 1], [2001, 1], [1.5, 1], [1, 0], [1, 129], [1, NaN]];
  for (const [size, maxTrials] of invalidBounds) {
    await assert.rejects(
      searchChanges(size, maxTrials, () => {
        assert.fail("predicate called with invalid bounds");
      }),
      RangeError,
    );
  }
});
