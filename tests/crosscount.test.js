"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/one_row_apart/crosscount_assets/score.js");
const {passes} = require("../src/one_row_apart/crosscount_assets/spacing.js");
const {track, card} = require("../src/one_row_apart/crosscount_assets/calls.js");
const floor = require("../src/one_row_apart/crosscount_assets/floor.js");

function duet(entries, spacing = 1) {
  return S.read({...S.sideDoor(), cast: ["First", "Second"], spacing,
    formations: entries.map(([count, marks]) => ({count, marks, name: "Call " + count}))});
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`);
}

test("the captain finds the count-four crossing and reroutes one dancer without moving the others", () => {
  const original = S.sideDoor();
  const [crossing] = passes(original);
  assert.deepEqual([crossing.a, crossing.b, crossing.count, crossing.distance], [0, 1, 4, 0]);
  near(crossing.start, 10 / 3);
  near(crossing.end, 14 / 3);

  const inserted = S.setFormation(original, 4, "Passing mark");
  assert.deepEqual(passes(inserted), [crossing]);
  for (let count = 0; count <= 16; count += 0.25) {
    assert.deepEqual(S.positionsAt(inserted, count), S.positionsAt(original, count));
  }
  const revised = S.place(inserted, 4, 0, 5, 3.5);
  assert.deepEqual(passes(revised), []);
  assert.deepEqual(S.positionsAt(revised, 2), [[3.5, 2.75], [6.5, 2], [2.625, 4.5625], [7.375, 4.5625]]);
  assert.deepEqual(S.positionsAt(revised, 6)[0], [6.5, 2.75]);
  assert.deepEqual(S.positionsAt(original, 4)[0], [5, 2]);
  assert.deepEqual(S.removeFormation(revised, 4), original);
  assert.deepEqual(S.read(JSON.parse(JSON.stringify(revised))), revised);
});

test("a short crossing entirely between integer counts has an exact window", () => {
  const score = duet([[0, [[0, 2], [1, 2]]], [1, [[4, 2], [1, 2]]]], 0.25);
  assert.deepEqual(passes(score), [{a: 0, b: 1, start: 0.1875, end: 0.3125, count: 0.25, distance: 0}]);
});

test("intersecting trails at different times, parallel paths and touching the spacing limit", () => {
  assert.deepEqual(passes(duet([[0, [[0, 2], [4, 0]]], [8, [[8, 2], [4, 2]]]], 0.5)), []);
  assert.deepEqual(passes(duet([[0, [[0, 0], [4, 1]]], [8, [[8, 0], [4, 1]]]])), []);
  const parallel = duet([[0, [[1, 1], [1, 1.5]]], [8, [[7, 3], [7, 3.5]]], [16, [[7, 3], [7, 3.5]]]]);
  assert.deepEqual(passes(parallel), [{a: 0, b: 1, start: 0, end: 16, count: 0, distance: 0.5}]);
});

test("a pair can separate and have a second close pass later in the piece", () => {
  const score = duet([[0, [[2, 2], [4, 2]]], [4, [[2, 2], [2, 2]]],
                      [8, [[2, 2], [4, 2]]], [12, [[2, 2], [2, 2]]]]);
  assert.deepEqual(passes(score).map(p => [p.start, p.count, p.end]), [[2, 4, 6], [10, 12, 12]]);
  const atPlaces = duet([[0, [[2, 2], [2.5, 2]]]]);
  assert.deepEqual(passes(atPlaces), [{a: 0, b: 1, start: 0, end: 0, count: 0, distance: 0.5}]);
});

test("inserting a non-midpoint formation preserves the continuous paths and closest approach", () => {
  const score = duet([[0, [[0, 2.1], [8, 1]]], [9, [[7.5, 3.3], [1, 4]]]]);
  const split = S.setFormation(score, 5, "Turn");
  for (let at = 0; at <= 9; at += 0.125) {
    const expected = S.positionsAt(score, at).flat();
    S.positionsAt(split, at).flat().forEach((n, i) => near(n, expected[i]));
  }
  const [first] = passes(score), [second] = passes(split);
  for (const field of ["start", "end", "count", "distance"]) near(first[field], second[field]);
});

test("a new company can block from places to curtain including a held extension", () => {
  const score = S.create({title: "  Duet at dusk ", width: 7, depth: 5, cast: ["May", "Jun"]});
  assert.equal(score.title, "Duet at dusk");
  assert.deepEqual(score.formations.map(f => f.count), [0, 8]);
  const moved = S.place(score, 8, 1, 0, 5);
  const longer = S.setFormation(moved, 23, "Exit");
  assert.deepEqual(longer.formations.at(-1).marks, moved.formations[1].marks);
  assert.equal(track(longer, 1).at(-1).instruction, "Hold this mark for 15 counts.");
  const renamed = S.setFormation(longer, 23, "Blackout");
  assert.deepEqual(renamed.formations.map(f => f.name), ["Places", "First eight", "Blackout"]);
  assert.deepEqual(passes(S.create({title: "Solo", width: 2, depth: 32, cast: ["One"]})), []);
});

test("an incomplete or out-of-bounds score fails before it can replace a rehearsal", () => {
  const score = S.sideDoor();
  for (const change of [{format: "other"}, {version: 3}, {width: 0}, {tempo: NaN}, {spacing: 0},
                        {cast: ["Nia", " nia "]}, {cast: []}, {formations: []},
                        {formations: score.formations.slice(1)},
                        {formations: [{...score.formations[0], marks: [[0, 0]]}]}]) {
    assert.throws(() => S.read({...score, ...change}));
  }
  assert.throws(() => S.read({...score, formations: [...score.formations, score.formations.at(-1)]}));
  assert.throws(() => S.place(score, 0, 4, 1, 1));
  assert.throws(() => S.place(score, 0, 0, -1, 1));
  assert.throws(() => S.place(score, 0, 0, 1, Infinity));
  assert.throws(() => S.place(score, 2, 0, 1, 1));
  for (const count of [-1, 1.5, 257]) assert.throws(() => S.setFormation(score, count, "A"));
  assert.throws(() => S.removeFormation(score, 0));
  assert.throws(() => S.setFormation(score, 1, " "));
  assert.equal(score.formations.length, 3);
});

test("the dancer's copy contains the revised marks, travel directions, tempo and audience orientation", () => {
  let score = S.place(S.setFormation(S.sideDoor(), 4, "Pass <upstage>"), 4, 0, 5, 3.5);
  score = S.read({...score, title: 'Left & "right"', cast: ["Nia </script>", ...score.cast.slice(1)]});
  const calls = track(score, 0);
  assert.deepEqual(calls.map(c => [c.count, c.x, c.y]), [[0, 2, 2], [4, 5, 3.5], [8, 8, 2], [16, 8, 3]]);
  assert.equal(calls[1].instruction, "Over 4 counts, travel 3 m toward the right tape and 1.5 m toward the back tape.");
  assert.match(calls[2].instruction, /1.5 m toward the front tape/);
  const html = card(score, 0);
  assert.match(html, /Nia &lt;\/script&gt;/);
  assert.match(html, /Pass &lt;upstage&gt;/);
  assert.match(html, /Left &amp; &quot;right&quot; · 96 counts\/min/);
  assert.match(html, /from the audience/);
  assert.doesNotMatch(html, /\bSol\b|\bKit\b|\bPaz\b|<script src=|<link href=/);
  assert.equal((html.match(/<\/script>/g) || []).length, 1);
});

test("tape coordinates match pointer positions for both wide and narrow floors", () => {
  const score = S.sideDoor();
  for (const [w, h] of [[718, 378], [350, 240], [900, 250]]) {
    const view = floor.frame(w, h, score);
    for (const mark of [[0, 0], [10, 6], [5, 3.5]]) {
      assert.deepEqual(floor.coordinates(view, ...floor.project(view, ...mark), score), mark);
    }
    assert.deepEqual(floor.coordinates(view, -10, -10, score), [0, 6]);
    const tied = S.positionsAt(score, 4), [x, y] = floor.project(view, 5, 2);
    assert.equal(floor.hit(view, tied, x, y, 1), 1);
    assert.equal(floor.hit(view, tied, x, y, 0), 0);
  }
});
