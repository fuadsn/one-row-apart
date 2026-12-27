"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const T = require("../src/one_row_apart/atlas_assets/terrain.js");
const P = require("../src/one_row_apart/atlas_assets/patterns.js");
const V = require("../src/one_row_apart/atlas_assets/relief.js");

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} differs from ${b}`);

test("each surveyed crossing has two complementary pieces with the measured slot width", () => {
  for (const stock of [0.5, 2.3, 5]) {
    const m = T.build({...T.kestrel(), stock});
    assert.deepEqual([m.width, m.depth, m.height, m.joints], [168, 120, 60, 35]);
    for (const [r, row] of m.rows.entries()) {
      for (const [c, col] of m.columns.entries()) {
        const a = row.slots[c], b = col.slots[r];
        near(a.right - a.left, stock);
        near(b.right - b.left, stock);
        near(a.center, col.offset);
        near(b.center, row.offset);
        near(a.seam, b.seam);
        near(a.seam * 2, 12 + 48 * (m.design.heights[r][c] - 100) / 400);
        for (const [piece, slot] of [[row, a], [col, b]]) {
          const at = x => T.heightAt(piece.values, m.design.pitch, x);
          assert.ok(at(slot.left) > slot.seam && at(slot.right) > slot.seam);
          assert.ok(slot.left > 0 && slot.right < piece.length);
        }
      }
    }
  }
});

test("a raised saddle changes both intersecting cuts and survives a design handoff", () => {
  const design = T.kestrel();
  const before = T.build(design);
  design.heights[2][3] = 400;
  design.stock = 3;
  const m = T.build(T.open(JSON.stringify(design), "terrain.atlas.JSON"));
  assert.equal(before.rows[2].slots[3].seam, 18);
  assert.equal(m.rows[2].slots[3].seam, 24);
  assert.deepEqual(m.rows[2].outline.filter(([x]) => x === 82.5), [[82.5, 48.75], [82.5, 24]]);
  assert.ok(m.columns[3].outline.some(([x, z]) => x === 58.5 && z === 24));
  assert.ok(m.columns[3].outline.some(([x, z]) => x === 60 && z === 48));
  assert.deepEqual(m.rows[0].values, before.rows[0].values);
  assert.deepEqual(T.read(design), design);
});

test("CSV preserves north and west, supports negative elevations, decimals and a level plain", () => {
  const imported = T.open("\ufeff-2.5, 0, 5\r\n-1, 2, 3\r\n-3, 1e1, +.5\r\n", "Basin.csv");
  const m = T.build(imported);
  assert.equal(imported.name, "Basin");
  assert.deepEqual(imported.heights[0], [-2.5, 0, 5]);
  assert.deepEqual([m.low, m.high], [-3, 10]);
  assert.deepEqual([m.columns[0].values[2], m.rows[2].values[1]], [12, 60]);
  for (const row of imported.heights) row.fill(-8.5);
  const flat = T.build(imported);
  assert.equal(flat.height, 12);
  assert.ok(flat.columns.every(c => c.slots.every(slot => slot.seam === 6)));
  assert.equal(T.heightAt([12, 60, 24], 24, 0), 12);
  assert.equal(T.heightAt([12, 60, 24], 24, 24), 36);
  assert.equal(T.heightAt([12, 60, 24], 24, 72), 24);
});

test("malformed or oversized surveys and invalid stock cannot become patterns", () => {
  for (const [csv, message] of [
    ["1,2,3\n1,2\n1,2,3", /Row 2/], ["1,2,3\n4,,6\n7,8,9", /R2\/C2/],
    ["0x2,2,3\n1,2,3\n1,2,3", /R1\/C1/], ["1,2,3", /3 to 12/],
    ["1,2,3\n4,12001,6\n7,8,9", /R2\/C2/],
  ]) assert.throws(() => T.fromCSV(csv, "test"), message);
  for (const change of [{stock: 0}, {pitch: "24"}, {relief: Infinity}, {paper: "a3"}, {version: 0}]) {
    assert.throws(() => T.build({...T.kestrel(), ...change}));
  }
  assert.throws(() => T.read({...T.kestrel(), heights: Array(13).fill([1, 2, 3])}), /3 to 12/);
  assert.deepEqual(T.kestrel().heights[2], [160, 345, 500, 300, 450, 320, 140]);
});

test("each piece occupies exactly one non-overlapping band inside the paper", () => {
  for (const paper of ["a4", "letter"]) {
    for (const [rows, cols, pitch, relief] of [[3, 12, 20, 80], [12, 3, 20, 0], [9, 9, 26, 50]]) {
      const heights = Array.from({length: rows}, (_, i) =>
        Array.from({length: cols}, (_, j) => ((i + j) % 2 ? 250 : -40)));
      const m = T.build({...T.kestrel(), heights, pitch, relief, paper});
      const plan = P.layout(m);
      const ids = [];
      for (const sheet of plan.sheets) {
        let end = 18; // header rule
        for (const {piece, labelY, baseline} of sheet) {
          assert.ok(labelY > end);
          assert.ok(baseline - piece.height > labelY);
          assert.ok(piece.length <= plan.paper.width - 28);
          assert.ok(baseline < plan.paper.height - 18);
          ids.push(piece.id);
          end = baseline;
        }
      }
      assert.deepEqual(ids, [...m.rows, ...m.columns].map(p => p.id));
      const bytes = P.pdf(m);
      assert.ok(Buffer.from(bytes).subarray(0, 8).equals(Buffer.from("%PDF-1.4")));
    }
  }
  const large = T.build({...T.kestrel(), paper: "letter", pitch: 36});
  assert.throws(() => P.pdf(large), /252 mm rib.*251.4 mm.*35.9 mm or less/);
});

test("lifting the column family exposes its underside and holds the rows on the table", () => {
  const m = T.build(T.kestrel());
  const seated = V.scene(m, 2, 3, false);
  const lifted = V.scene(m, 2, 3, true);
  assert.deepEqual(lifted.base, seated.base);
  assert.deepEqual(lifted.marks[0], seated.marks[0]);
  assert.ok(lifted.marks[1].at[1] < seated.marks[1].at[1] - 60);
  assert.equal(seated.faces.length, lifted.faces.length);
  assert.ok(lifted.faces.every(f => f.points.every(p => p.every(Number.isFinite))));
});
