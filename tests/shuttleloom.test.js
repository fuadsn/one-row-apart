"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const drafts = require("../src/one_row_apart/shuttleloom_assets/draft.js");
const loom = require("../src/one_row_apart/shuttleloom_assets/loom.js");

// Yarn A is assigned to every thread here. Identical dye must not hide a change of shed.
function draftFor(warp, weft, tieup, across = 1, along = 1) {
  return drafts.readDraft({...drafts.starter("plain"), tieup, across, along,
    warp: warp.map(shaft => ({shaft, yarn: 0})), weft: weft.map(treadle => ({treadle, yarn: 0}))});
}

function rowsOf(draft) {
  return drafts.drawdown(draft).rows.map(row => row.join(""));
}

test("an asymmetric draft interlaces in loom order and repeats in both directions", () => {
  const draft = draftFor([3, 1, 4, 2], [4, 2, 1], [[1, 2], [2, 3], [3, 4], [1, 4]], 2, 2);
  const repeat = ["01100110", "10011001", "01010101"];
  assert.deepEqual(rowsOf(draft), [...repeat, ...repeat]);

  draft.tieup[3] = [1];
  assert.deepEqual(rowsOf(draft), ["01000100", ...repeat.slice(1), "01000100", ...repeat.slice(1)]);
  draft.warp[0].shaft = 4;
  assert.equal(rowsOf(draft)[1], "00010001");
  draft.weft[0].treadle = 3;
  assert.equal(rowsOf(draft)[0], "10101010");
});

test("face floats cross internal repeat seams and stop at physical edges", () => {
  const draft = draftFor([1, 2, 1], [1, 2, 1], [[1], [2], [], []]);
  const single = drafts.drawdown(draft).floats;
  assert.equal(single.warp.length, 1);
  assert.equal(single.weft.length, 1);
  const cloth = drafts.drawdown({...draft, across: 2, along: 2});
  assert.deepEqual(cloth.floats, {
    warp: {length: 2, end: 0, pick: 2}, weft: {length: 2, end: 2, pick: 1},
  });
  const allUp = draftFor([1, 2], [1, 1], [[1, 2], [], [], []], 3, 3);
  assert.deepEqual(drafts.drawdown(allUp).floats, {warp: {length: 6, end: 0, pick: 0}, weft: null});
  allUp.tieup[0] = [3];
  assert.deepEqual(drafts.drawdown(allUp).floats, {warp: null, weft: {length: 6, end: 0, pick: 0}});
});

test("the full warp setup counts actual yarn ends and heddles independently of the weft", () => {
  const draft = drafts.starter("twill");
  assert.deepEqual(loom.warpPlan(draft), {ends: 48, heddles: [8, 16, 16, 8], yarnEnds: [40, 0, 8, 0]});
  draft.warp[0] = {shaft: 4, yarn: 3};
  draft.along = 1;
  assert.deepEqual(loom.warpPlan(draft), {ends: 48, heddles: [4, 16, 16, 12], yarnEnds: [36, 0, 8, 4]});
});

test("weaving requires a shed on each used treadle, including with unthreaded shafts", () => {
  const draft = draftFor([1, 2], [1, 2], [[1, 3], [2, 4], [], [1, 2, 3, 4]]);
  assert.equal(drafts.shedProblem(draft), "");
  assert.equal(loom.start(loom.create(draft)).onLoom.woven, 0);
  draft.tieup[1] = [3, 4];
  assert.throws(() => loom.start(loom.create(draft)), /Treadle 2 lifts none/);
  draft.tieup[1] = [1, 2, 3];
  assert.throws(() => loom.start(loom.create(draft)), /Treadle 2 lifts all/);
  // A half-edited draft can still travel, ready for its tie-up to be finished.
  const paused = loom.create(draft);
  assert.deepEqual(loom.open(JSON.stringify(paused)), paused);
});

test("the fixed piece keeps its threading, lifts and yarn when the working draft changes", () => {
  let project = loom.start(loom.create(drafts.starter("twill")));
  const initial = loom.cue(project.onLoom);
  project.draft.warp[0].shaft = 4;
  project.draft.weft[0].treadle = 3;
  project.draft.yarns[1].name = "Woad";
  project.draft.tieup[0].pop();
  assert.deepEqual(initial, {number: 1, total: 36, repeat: 1, step: 1, treadle: 1,
    shafts: [1, 2], yarn: {name: "Flax", color: "#e9ce9e"}});
  assert.deepEqual(loom.cue(project.onLoom), initial);
  assert.equal(project.onLoom.draft.warp[0].shaft, 1);
  for (let i = 0; i < 6; i++) project = loom.move(project, 1);
  const restored = loom.open(JSON.stringify(project));
  assert.deepEqual(loom.cue(restored.onLoom), {...initial, number: 7, repeat: 2});
  assert.deepEqual(loom.cue(loom.move(restored, -1).onLoom), {number: 6, total: 36,
    repeat: 1, step: 6, treadle: 2, shafts: [2, 3], yarn: {name: "Sage", color: "#9aab85"}});
  assert.equal(restored.onLoom.woven, 6);
  assert.throws(() => loom.start(restored), /Clear the current piece/);
});

test("a completed piece has no pending pick, survives handoff and can undo its last pick", () => {
  const project = loom.create(draftFor([1, 2], [1], [[2], [], [], []]));
  assert.throws(() => loom.move(project, 1), /Start weaving/);
  const start = loom.start(project);
  assert.throws(() => loom.move(start, -1), /edge/);
  assert.throws(() => loom.move(start, 2), /one pick/);
  const finished = loom.open(JSON.stringify(loom.move(start, 1)));
  assert.equal(loom.cue(finished.onLoom), null);
  assert.throws(() => loom.move(finished, 1), /edge/);
  assert.deepEqual(loom.move(finished, -1), start);
});

test("portable projects validate both drafts, repeat bounds and the saved place", () => {
  const project = loom.start(loom.create(drafts.starter("twill")));
  for (const bad of ["{", "{}", "x".repeat(loom.FILE_LIMIT + 1)]) {
    assert.throws(() => loom.open(bad));
  }
  assert.throws(() => loom.open(JSON.stringify({...project, note: "紡".repeat(22000)})), /64 KiB/);
  for (const edit of [
    copy => { copy.format = "shuttleloom.project.v2"; },
    copy => { delete copy.onLoom; },
    copy => { copy.draft.yarns[0].color = "transparent"; },
    copy => { copy.draft.yarns[0].name = "fLAx"; },
    copy => { copy.draft.title = " "; },
    copy => { copy.draft.warp = []; },
    copy => { copy.draft.warp = Array(17).fill({shaft: 1, yarn: 0}); },
    copy => { copy.draft.weft[0].treadle = "1"; },
    copy => { copy.draft.across = 13; },
    copy => { copy.draft.along = 1.5; },
    copy => { copy.onLoom.draft.warp[0].yarn = -1; },
    copy => { copy.onLoom.draft.tieup[0] = [2, 2]; },
    copy => { copy.onLoom.draft.tieup[0] = []; },
    copy => { copy.onLoom.woven = -1; },
    copy => { copy.onLoom.woven = 37; },
    copy => { copy.onLoom.woven = null; },
  ]) {
    const copy = structuredClone(project);
    edit(copy);
    assert.throws(() => loom.open(JSON.stringify(copy)));
  }
  assert.deepEqual(loom.open(JSON.stringify(project)), project);
});

test("the largest supported piece still has a distinct final pick and final end", () => {
  const sequence = Array.from({length: drafts.MAX_STEPS}, (_, i) => i % 4 + 1);
  const draft = draftFor(sequence, sequence, [[1, 3], [2, 4], [1, 3], [2, 4]], 12, 12);
  const cloth = drafts.drawdown(draft);
  assert.equal(cloth.rows.length, 192);
  assert.equal(cloth.rows.at(-1).length, 192);
  assert.deepEqual(cloth.floats, {warp: {length: 1, end: 0, pick: 0}, weft: {length: 1, end: 1, pick: 0}});
  const project = loom.start(loom.create(draft));
  project.onLoom.woven = 191;
  const last = loom.cue(loom.open(JSON.stringify(project)).onLoom);
  assert.deepEqual([last.number, last.repeat, last.step, last.treadle, last.shafts], [192, 12, 16, 4, [2, 4]]);
});
