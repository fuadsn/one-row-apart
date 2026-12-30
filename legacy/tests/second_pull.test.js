"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {deflateSync} = require("node:zlib");
const edition = require("../src/one_row_apart/second_pull_assets/edition.js");
const press = require("../src/one_row_apart/second_pull_assets/separation.js");
const masters = require("../src/one_row_apart/second_pull_assets/masters.js");
const starter = require("../src/one_row_apart/second_pull_assets/market-oranges.js");
const registration = require("../src/one_row_apart/second_pull_assets/registration.js");
const sampleScan = require("../src/one_row_apart/second_pull_assets/sample-scan.js");
const recipes = require("../src/one_row_apart/second_pull_assets/ink-recipe.js");
const strip = require("../src/one_row_apart/second_pull_assets/sample-strip.js");
const plums = require("../src/one_row_apart/second_pull_assets/plum-branch.js");
const screens = require("../src/one_row_apart/second_pull_assets/screens.js");
const slice = require("../src/one_row_apart/second_pull_assets/orange-slice.js");
const edits = require("../src/one_row_apart/second_pull_assets/plate-edits.js");
const openSignedPlum = require("../src/one_row_apart/second_pull_assets/signed-plum.js");
const flags = require("../src/one_row_apart/second_pull_assets/harbour-flags.js");
const traps = require("../src/one_row_apart/second_pull_assets/trapping.js");
const sheet = require("../src/one_row_apart/second_pull_assets/press-sheet.js");
const backs = require("../src/one_row_apart/second_pull_assets/card-back.js");
const bay = require("../src/one_row_apart/second_pull_assets/bay-leaves.js");
const runs = require("../src/one_row_apart/second_pull_assets/press-run.js");
const inspection = require("../src/one_row_apart/second_pull_assets/inspection.js");
const missingIndigo = require("../src/one_row_apart/second_pull_assets/missing-indigo.js");
const packages = require("../src/one_row_apart/second_pull_assets/shop-package.js");

function imageJob(paint, settings = edition.defaults) {
  const width = 600;
  const height = 400;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixels.set(paint(x, y), (y * width + x) * 4);
  }
  return edition.fromPixels({title: "Shop swatches", width, height, settings}, pixels);
}

test("fit preserves the entire picture on landscape and portrait stock", () => {
  assert.deepEqual(edition.fit(1200, 400),
    {width: 600, height: 400, drawWidth: 600, drawHeight: 200, x: 0, y: 100});
  assert.deepEqual(edition.fit(240, 960),
    {width: 400, height: 600, drawWidth: 150, drawHeight: 600, x: 125, y: 0});
  assert.equal(edition.fit(1, 50000).drawWidth, 1);
  assert.deepEqual(edition.fit(1, 1),
    {width: 600, height: 400, drawWidth: 400, drawHeight: 400, x: 100, y: 0});
  assert.throws(() => edition.fit(0, 50), /dimensions/);
});

test("each physical swatch makes its two expected bits at every grain, including the overlap", () => {
  const colours = [[255,244,220], [237,83,49], [23,102,98], [21,35,22]];
  assert.deepEqual(press.palette(edition.defaults), colours);
  const job = imageJob((x, y) => [...colours[(x >= 300 ? 1 : 0) + (y >= 200 ? 2 : 0)], 255]);
  for (const grain of [0.25, 0.5, 1]) {
    const run = press.separate({...job, settings: {...job.settings, grain}});
    assert.equal(run.width * grain, 150);
    assert.equal(run.height * grain, 100);
    assert.deepEqual(run.counts, Array(4).fill(run.cells.length / 4));
    const packed = [press.pack(run, 1), press.pack(run, 2)];
    for (let y = 0; y < run.height; y++) {
      for (let x = 0; x < run.width; x++) {
        const col = x >= run.width / 2;
        const row = y >= run.height / 2;
        const state = Number(col) + 2 * Number(row);
        assert.equal(run.cells[y * run.width + x], state);
        const byte = y * Math.ceil(run.width / 8) + Math.floor(x / 8);
        const bit = 128 >> (x % 8);
        assert.equal((packed[0][byte] & bit) === 0, col);
        assert.equal((packed[1][byte] & bit) === 0, row);
      }
    }
    if (run.width === 150) {
      assert.equal(packed[0].at(-1) & 3, 3); // two white padding bits
      assert.equal(packed[1].at(-1) & 3, 3);
    }
  }
});

test("diffusion renders half tone from alpha and keeps transparent margins bare", () => {
  const inks = {...edition.defaults, first: "#000000", second: "#ffffff", stock: "#ffffff"};
  const job = imageJob((x) => x >= 200 && x < 400 ? [0,0,0,128] : [172,6,54,0], inks);
  const run = press.separate(job);
  let exposed = 0;
  for (let i = 0; i < run.cells.length; i++) {
    const x = i % run.width;
    if (x < 100 || x >= 200) assert.equal(run.cells[i], 0);
    else exposed++;
  }
  assert.equal(run.counts[2] + run.counts[3], 0);
  assert.ok(Math.abs(run.counts[1] / exposed - 128 / 255) < 0.01);
  assert.deepEqual(press.separate(job).cells, run.cells);
});

test("a coarse mark averages all its source samples", () => {
  const inks = {...edition.defaults, first: "#000000", second: "#ffffff", stock: "#ffffff", grain: 1};
  const job = imageJob(x => x % 4 === 1 ? [0,0,0,255] : [255,255,255,255], inks);
  const run = press.separate(job);
  assert.ok(Math.abs(run.counts[1] / run.cells.length - 0.25) < 0.01);
});

test("slipping plate two moves it across both axes and clips at the card edge", () => {
  const tones = press.palette(edition.defaults);
  const run = {width: 4, height: 3, tones, cells: Uint8Array.from([2,0,0,2, 0,1,0,0, 0,0,2,0])};
  const states = (dx, dy) => {
    const rgba = press.proof(run, "proof", dx, dy);
    return [...run.cells].map((_, i) => tones.findIndex(c => c.every((v,k) => v === rgba[4*i+k])));
  };
  assert.deepEqual(states(0, 0), [...run.cells]);
  assert.deepEqual(states(1, 1), [0,0,0,0, 0,3,0,0, 0,0,0,0]);
  assert.deepEqual(states(-1, -1), [0,0,0,0, 0,3,0,0, 0,0,0,0]);
  assert.deepEqual(press.proof(run, "second", 3, 1), press.proof(run, "second"));
  assert.deepEqual(press.proof(run, "first").slice(20, 24), Uint8ClampedArray.of(0,0,0,255));
});

test("a received edition yields exactly the same master pair independently of proof displacement", async () => {
  const job = await edition.decode(starter);
  const run = press.separate(job);
  assert.deepEqual(run.counts, [20244, 14432, 11071, 14253]);
  const pdf = masters.pdf(job, run);
  assert.notDeepEqual(press.proof(run, "proof", 2, -1), press.proof(run));
  assert.deepEqual(pdf, masters.pdf(job, run));
  const saved = await edition.encode(job);
  const received = await edition.decode(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(received, job);
  assert.deepEqual(masters.pdf(received, press.separate(received)), pdf);
});

test("invalid settings, wrong dimensions and short or oversized inflated images fail before printing", async () => {
  for (const change of [{first: "#xyz123"}, {second: 123}, {stock: "#fff"}, {grain: 0}, {sheet: "roll"}]) {
    await assert.rejects(edition.decode({...starter, settings: {...starter.settings, ...change}}));
  }
  for (const change of [{version: 2}, {width: 100_000}, {title: ""}, {rgbaDeflate: "bad!"}]) {
    await assert.rejects(edition.decode({...starter, ...change}));
  }
  for (const size of [12, 600 * 400 * 4 + 1]) {
    const data = deflateSync(Buffer.alloc(size)).toString("base64");
    await assert.rejects(edition.decode({...starter, rgbaDeflate: data}), /picture/);
  }
});

test("the marked test pull measures both axes and the opposite press move brings both crosses together", async () => {
  const reading = registration.measure(sampleScan);
  assert.equal(reading.pxPerMm, 12);
  for (const offset of [reading.upperLeft, reading.lowerRight, reading.shift]) {
    assert.ok(Math.abs(offset.x - 1.5) < 0.1);
    assert.ok(Math.abs(offset.y - 0.5) < 0.1);
  }
  assert.equal(registration.describe(reading.adjustment), "1.5 mm left, 0.5 mm up");
  const pulled = registration.preview(reading, false);
  const corrected = registration.preview(reading, true);
  for (const offset of Object.values(corrected)) assert.deepEqual(offset, {x: 0, y: 0});

  const job = await edition.decode(starter);
  const run = press.separate(job);
  const pdf = masters.pdf(job, run);
  const slipped = press.measuredProof(run, pulled.shift);
  const aligned = press.measuredProof(run, corrected.shift);
  assert.notDeepEqual(slipped.pixels, aligned.pixels);
  // Read both previews back at every master mark on the actual Market Oranges edition.
  for (const [frame, dx, dy] of [[slipped, 3, 1], [aligned, 0, 0]]) {
    assert.deepEqual([frame.width, frame.height], [1800, 1200]);
    const expected = press.proof(run, "proof", dx, dy);
    for (let y = 0; y < run.height; y++) {
      for (let x = 0; x < run.width; x++) {
        const p = 4 * (y * run.width + x);
        const q = 4 * ((6 * y + 3) * frame.width + 6 * x + 3);
        for (let i = 0; i < 4; i++) assert.equal(frame.pixels[q + i], expected[p + i]);
      }
    }
  }
  assert.deepEqual(masters.pdf(job, run), pdf);
});

test("the printed rule sets the axes on a rotated scan and unequal corners keep their residuals", () => {
  // Sheet right points down in this crop. The first corner shifted left and
  // down on paper, the second left and up. Both are 10 pixels per mm.
  const marks = {ruleStart: [700, 200], ruleEnd: [700, 700],
    upperFirst: [650, 100], upperSecond: [640, 82], lowerFirst: [150, 800], lowerSecond: [164, 778]};
  const record = {width: 900, height: 900, marks};
  const reading = registration.measure(record);
  assert.deepEqual(reading.upperLeft, {x: -1.8, y: 1});
  assert.deepEqual(reading.lowerRight, {x: -2.2, y: -1.4});
  assert.equal(registration.describe(reading.adjustment), "2 mm right, 0.2 mm down");
  const after = registration.preview(reading, true);
  assert.equal(registration.describe(after.upperLeft), "0.2 mm right, 1.2 mm down");
  assert.equal(registration.describe(after.lowerRight), "0.2 mm left, 1.2 mm up");
  const aligned = registration.measure({...record, marks: {...marks, upperSecond: marks.upperFirst, lowerSecond: marks.lowerFirst}});
  assert.equal(registration.describe(aligned.shift), "In register");
});

test("the measured proof translates plate 2 by part of a coarse mark and clips the impression", () => {
  const run = {width: 3, height: 1, grain: 1, cells: Uint8Array.of(2, 1, 2), tones: press.palette(edition.defaults)};
  const {width, pixels} = press.measuredProof(run, {x: 0.25, y: -0.5});
  const row = y => Array.from({length: width}, (_, x) => {
    const p = (y * width + x) * 4;
    return run.tones.findIndex(rgb => rgb.every((v, i) => v === pixels[p + i]));
  });
  assert.equal(row(5).join(""), "000222222222333111111111000222222222");
  assert.equal(row(6).join(""), "000000000000111111111111000000000000");
});

test("a reading needs a usable ruler and two complete, distinct corners inside the original image", () => {
  for (const marks of [{ruleEnd: sampleScan.marks.ruleStart}, {ruleStart: [-1, 0]}, {lowerSecond: null},
    {upperFirst: [2520, 100]}, {upperSecond: [NaN, 2]}, {lowerFirst: sampleScan.marks.upperFirst}]) {
    assert.throws(() => registration.measure({...sampleScan, marks: {...sampleScan.marks, ...marks}}), /[Mm]ark/);
  }
  assert.throws(() => registration.measure({marks: sampleScan.marks}), /width and height/);
});

test("sample the dry strip and reopen its recipe on Plum Branch to read the plum overprint", async () => {
  const scan = await edition.unpackPixels(strip.rgbaDeflate, strip.width * strip.height * 4);
  const colours = {};
  for (const [patch, [x, y]] of Object.entries(strip.centres)) {
    const window = [];
    for (let row = y - 2; row <= y + 2; row++) {
      const p = (row * strip.width + x - 2) * 4;
      window.push(...scan.subarray(p, p + 5 * 4));
    }
    colours[patch] = recipes.sample(window);
  }
  assert.deepEqual(colours, {stock: "#f3e6cf", first: "#c46253", second: "#59677e", both: "#684253"});
  const oranges = await edition.decode(starter);
  oranges.settings = edition.settings({...oranges.settings, recipe: recipes.create(strip, colours)});
  assert.deepEqual(oranges.settings.recipe, require("../examples/madder-indigo-oat.ink.json"));
  const saved = JSON.stringify(oranges.settings.recipe);

  const card = await edition.decode(plums);
  const before = press.separate(card);
  card.settings = edition.settings({...card.settings, recipe: recipes.read(JSON.parse(saved))});
  const run = press.separate(card);
  assert.equal(recipes.title(card.settings.recipe), "Madder then Indigo on Oat cover");
  assert.deepEqual(run.tones.map(recipes.hex), Object.values(colours));
  // Centre of the plum on the right, in mark coordinates on this second card.
  const x = 215, y = 134;
  const pixel = (y * run.width + x) * 4;
  assert.equal(press.stateAt(run, x + 0.5, y + 0.5), 3);
  assert.equal(recipes.hex([...press.proof(run).slice(pixel, pixel + 3)]), "#684253");
  for (const mask of [1, 2]) {
    const packed = press.pack(run, mask);
    assert.equal(packed[y * Math.ceil(run.width / 8) + (x >> 3)] & (128 >> (x % 8)), 0);
    assert.notDeepEqual(packed, press.pack(before, mask));
  }
  const handoff = await edition.encode(card);
  assert.equal(handoff.version, 2);
  const received = await edition.decode(JSON.parse(JSON.stringify(handoff)));
  assert.deepEqual(received.settings.recipe, card.settings.recipe);
  assert.deepEqual(masters.pdf(received, press.separate(received)), masters.pdf(card, run));
});

test("measured colours outside the estimated paper-to-overlap range can each own a whole patch", () => {
  const colours = {stock: "#384050", first: "#ade214", second: "#1f76ff", both: "#684253"};
  const recipe = recipes.create(strip, colours);
  const settings = edition.settings({...edition.defaults, recipe});
  const tones = press.palette(settings);
  const card = imageJob((x, y) => {
    const state = Number(x >= 300) + 2 * Number(y >= 200);
    return [...tones[state], state ? 255 : 0];
  }, settings);
  const run = press.separate(card);
  assert.deepEqual(run.counts, Array(4).fill(15000));
  for (let y = 0; y < run.height; y++) {
    for (let x = 0; x < run.width; x++) {
      assert.equal(run.cells[y * run.width + x], Number(x >= 150) + 2 * Number(y >= 100));
    }
  }
});

test("a patch reading discards dust and transparent pixels, and a recipe needs all four named readings", async () => {
  const rgba = [[1, 2, 3, 0], [250, 250, 250, 255], [104, 66, 83, 255], [104, 66, 83, 255]];
  assert.equal(recipes.sample(rgba.flat()), "#684253");
  assert.throws(() => recipes.sample([255, 255, 255, 0]), /opaque/);
  const colours = {stock: "#FFFFFF", first: "#e32143", second: "#138aec", both: "#684253"};
  const recipe = recipes.create(strip, colours);
  assert.equal(recipe.colours.stock, "#ffffff");
  for (const bad of [null, {...recipe, version: 2}, {...recipe, stockName: "  "}, {...recipe, firstInk: "a\nb"},
    {...recipe, secondInk: "a".repeat(49)}, {...recipe, colours: {...colours, both: undefined}},
    {...recipe, colours: {...colours, first: "#abc"}}]) {
    assert.throws(() => recipes.read(bad));
    await assert.rejects(edition.decode({...starter, version: 2, settings: {...starter.settings, recipe: bad}}));
  }
  const old = await edition.decode({...starter, settings: {...starter.settings, recipe}});
  assert.deepEqual(old.settings, starter.settings);
  assert.equal((await edition.encode(old)).version, 1);
});

test("both dot sizes gather each plate into discs at its own pitch and keep transparent edges bare", () => {
  const settings = {...edition.defaults, recipe: slice.settings.recipe};
  const tones = press.palette(settings);
  const job = imageJob((x, y) => {
    if (x < 7 || y > 394 || x + y === 500) return [70, 20, 10, 0];
    const ink = x < 300 ? 1 : 2;
    return [...tones[ink], 110];
  }, settings);
  const base = press.separate({...job, settings: {...settings, grain: 0.25}});
  const runFor = press.screensFor(job);
  for (const [screen, side] of [["round-fine", 8], ["round-coarse", 16]]) {
    const run = runFor(screen);
    assert.equal(run.grain, 0.25);
    assert.equal(run.counts.reduce((a, b) => a + b), job.width * job.height);
    for (const mask of [1, 2]) {
      assert.equal(run.counts[mask] + run.counts[3], base.counts[mask] + base.counts[3]);
      // Inspect adjacent tiles in a flat tint for each ink. Every filled
      // address must be at least as close to the dot centre as any empty one.
      const phase = mask === 1 ? 0 : side / 4;
      const x0 = Math.floor((mask === 1 ? 100 : 400) / side) * side - phase;
      const top = side * 4 - phase;
      for (const left of [x0, x0 + side]) {
        const ink = [], paper = [];
        for (let y = 0; y < side; y++) {
          for (let x = 0; x < side; x++) {
            const radii = run.cells[(top + y) * run.width + left + x] & mask ? ink : paper;
            radii.push((x + 0.5 - side / 2) ** 2 + (y + 0.5 - side / 2) ** 2);
          }
        }
        assert.ok(ink.length > 4 && paper.length > 4);
        assert.ok(Math.max(...ink) <= Math.min(...paper));
      }
    }
    for (let i = 0; i < run.cells.length; i++) {
      if (job.pixels[i * 4 + 3] === 0) assert.equal(run.cells[i], 0);
    }
  }
});

test("the artist's chosen orange-slice trial travels with its crop, full-card masks and dry ink colours", async () => {
  const trialJob = await edition.decode(slice);
  assert.deepEqual(trialJob.settings.recipe, require("../examples/madder-indigo-oat.ink.json"));
  const trials = press.trials(trialJob);
  assert.deepEqual(trials.map(t => [t.screen.letter, t.screen.name]), [
    ["A", "Stipple"], ["B", "Fine round-dot"], ["C", "Coarse round-dot"],
  ]);
  for (const {screen, run} of trials) {
    const chosen = {...trialJob, settings: {...trialJob.settings, screen: screen.id}};
    const saved = await edition.encode(chosen);
    assert.equal(saved.version, 3);
    const received = await edition.decode(JSON.parse(JSON.stringify(saved)));
    assert.deepEqual(received.settings, chosen.settings);
    assert.deepEqual(received.crop, {x: 83, y: 33});
    const full = press.separate(received);
    const overprint = press.proof(run);
    for (let y = 0; y < run.height; y++) {
      for (let x = 0; x < run.width; x++) {
        const i = y * run.width + x;
        const whole = (33 / full.grain + y) * full.width + 83 / full.grain + x;
        assert.equal(run.cells[i], full.cells[whole]);
        assert.deepEqual([...overprint.subarray(i * 4, i * 4 + 3)], full.tones[full.cells[whole]]);
      }
    }
    assert.deepEqual(full.tones.map(recipes.hex), Object.values(chosen.settings.recipe.colours));
  }
  for (const mask of [1, 2]) {
    assert.notDeepEqual(press.pack(trials[1].run, mask), press.pack(trials[2].run, mask));
  }
});

test("legacy editions ignore later screen fields and an invalid new crop or screen cannot silently reprint", async () => {
  const old = await edition.decode(starter);
  const measured = await edition.decode({...slice, version: 2});
  for (const [version, job] of [[1, old], [2, measured]]) {
    const file = {...slice, version, settings: {...slice.settings, screen: "round-coarse"}, crop: {x: -1, y: 90}};
    const decoded = await edition.decode(file);
    assert.deepEqual(decoded, job);
    assert.deepEqual(masters.pdf(decoded, press.separate(decoded)), masters.pdf(job, press.separate(job)));
    assert.equal((await edition.encode(decoded)).version, version);
  }
  for (const crop of [null, {}, {x: "1", y: 0}, {x: 0.25, y: 0}, {x: -1, y: 0}, {x: 111, y: 0}, {x: 0, y: 71}]) {
    await assert.rejects(edition.decode({...slice, crop}), /crop/);
  }
  for (const screen of ["hatch", "", null, undefined]) {
    await assert.rejects(edition.decode({...slice, settings: {...slice.settings, screen}}), /screen/);
  }
  assert.deepEqual(screens.crop({width: 400, height: 600}), {x: 30, y: 60});
  assert.throws(() => screens.crop({width: 400, height: 600}, {x: 61, y: 120}), /crop/);
  const proofed = await edition.decode(await edition.encode({...old, crop: {x: 7, y: 13}}));
  assert.equal(proofed.settings.screen, "stipple");
  assert.deepEqual(proofed.crop, {x: 7, y: 13});
  assert.equal(proofed.settings.recipe, undefined);
});

test("brush strokes join samples, clip to the work area and restore the screen beneath overlapping inks", () => {
  const cells = Uint8Array.from({length: 70}, (_, i) => i % 4);
  const counts = values => [0, 1, 2, 3].map(state => values.filter(value => value === state).length);
  const base = {width: 7, height: 10, grain: 0.5, cells, counts: counts(cells)};
  const layer = new Uint8Array(14 * 20);
  const expected = cells.slice();
  // The ends leave opposite sides of a portrait card.
  edits.paint(layer, base, [-3, 2], [11, 2], 0.5, "paper");
  expected.fill(0, 14, 21);
  edits.paint(layer, base, [0, 0], [6, 6], 0.5, "first");
  for (let i = 0; i <= 6; i++) expected[i * 7 + i] = 1;
  edits.paint(layer, base, [3, 1], [3, 8], 0.5, "both", {x: 1, y: 2, width: 4, height: 3});
  for (let y = 2; y <= 4; y++) expected[y * 7 + 3] = 3;
  edits.paint(layer, base, [3, 3], [3, 3], 1.5, "second");
  for (let y = 2; y <= 4; y++) expected.fill(2, y * 7 + 2, y * 7 + 5);
  edits.paint(layer, base, [3, 3], [3, 3], 0.5, "screen");
  expected[24] = cells[24];
  const painted = edits.apply(base, layer);
  assert.deepEqual(painted.cells, expected);
  assert.deepEqual(painted.counts, counts(expected));
  assert.deepEqual(base.cells, Uint8Array.from({length: 70}, (_, i) => i % 4));
  assert.deepEqual(base.counts, counts(base.cells));
  // Each 0.5 mm brush mark is still a square of four addresses on a fine screen.
  const fine = {width: 14, height: 20, grain: 0.25, cells: new Uint8Array(280), counts: [280, 0, 0, 0]};
  const fineRun = edits.apply(fine, layer);
  for (const [x, y, state] of [[0, 0, 1], [2, 4, 2], [3, 3, 0], [6, 2, 0], [6, 6, 1]]) {
    for (const offset of [0, 1, 14, 15]) assert.equal(fineRun.cells[2 * y * 14 + 2 * x + offset], state);
  }
});

test("reserve a highlight, sign in the first ink and read both exported plates after reopening the edition", async () => {
  const job = await edition.decode({...plums, version: 3, settings: {...plums.settings,
    recipe: slice.settings.recipe, screen: "round-fine"}, crop: {x: 95, y: 58}});
  const bases = press.screenBases(job);
  const base = bases("round-fine");
  const layer = new Uint8Array(job.width * job.height);
  // The highlight cuts through both plates on the right-hand plum. The
  // angular signature begins on the fruit and ends on the unprinted margin.
  edits.paint(layer, base, [398, 262], [408, 246], 1.25, "paper");
  const mark = [[444, 294], [457, 282], [460, 314], [495, 334]];
  for (let i = 1; i < mark.length; i++) edits.paint(layer, base, mark[i - 1], mark[i], 1, "first");
  assert.equal(press.stateAt(base, 398, 262), 3);
  assert.equal(press.stateAt(base, 444, 294), 3);
  assert.equal(press.stateAt(base, 495, 334), 0);
  const painted = {...job, edits: layer};
  const file = await edition.encode(painted);
  assert.equal(file.version, 4);
  const received = await edition.decode(JSON.parse(JSON.stringify(file)));
  assert.deepEqual(received, painted);
  const full = press.separate(received);
  const pdf = masters.pdf(received, full);
  assert.deepEqual(pdf, masters.pdf(painted, press.screensFor(painted, bases)()));
  const masks = Array.from(Buffer.from(pdf).toString("ascii").matchAll(/\/AHx ID\n([\da-f]+)>/g),
    match => Buffer.from(match[1], "hex"));
  assert.equal(masks.length, 2);
  const overprint = press.proof(full);
  for (const [x, y, state] of [[398, 262, 0], [403, 254, 0], [408, 246, 0],
    ...mark.map(([x, y]) => [x, y, 1]), [477, 324, 1], [430, 268, 3]]) {
    const p = y * full.width + x, stride = Math.ceil(full.width / 8);
    assert.deepEqual([...overprint.slice(4 * p, 4 * p + 3)], full.tones[state]);
    for (const pass of [1, 2]) {
      const black = !(masks[pass - 1][y * stride + (x >> 3)] & (128 >> (x % 8)));
      assert.equal(black, Boolean(state & pass), "pass " + pass + " at " + x + ", " + y);
    }
  }
  // Screen choice, proof-strip crop, coverage and slip all read the edited plates.
  for (const {screen, run} of press.trials(received)) {
    const rescreened = press.separate({...received, settings: {...received.settings, screen: screen.id}});
    assert.deepEqual(run.cells, screens.cut(rescreened, received.crop).cells);
    const highlight = [Math.floor(100.75 / run.grain), Math.floor(63.5 / run.grain)];
    assert.equal(press.stateAt(rescreened, ...highlight), 0);
    assert.deepEqual(rescreened.counts, [0,1,2,3].map(state => rescreened.cells.filter(v => v === state).length));
  }
  assert.equal(press.stateAt(full, 398, 262, -32, -6), 2);
  assert.equal(press.stateAt(bases("round-fine"), 398, 262), 3);
});

test("only painted editions need the edit layer, and a damaged layer cannot silently lose brushwork", async () => {
  const job = await openSignedPlum();
  const saved = await edition.encode(job);
  const size = job.width * job.height;
  for (const editsDeflate of [undefined, "bad!", ...[Buffer.alloc(1), Buffer.alloc(size + 1), Buffer.alloc(size, 5)]
    .map(bytes => deflateSync(bytes).toString("base64"))]) {
    await assert.rejects(edition.decode({...saved, editsDeflate}), /plate edit layer/);
  }
  const old = await edition.decode(starter);
  assert.equal((await edition.encode({...old, edits: new Uint8Array(size)})).version, 1);
  for (const version of [1, 2, 3]) {
    const legacy = {...saved, version};
    delete legacy.editsDeflate;
    const clean = await edition.decode(legacy);
    const received = await edition.decode({...legacy, editsDeflate: saved.editsDeflate});
    assert.deepEqual(received, clean);
    assert.equal(received.edits, undefined);
    assert.equal((await edition.encode(received)).version, version);
  }
});

test("a hand mark on a transparent portrait margin stays at the same trim corner after a grain change", async () => {
  const job = edition.fromPixels({title: "Visitor's card", width: 400, height: 600,
    settings: {...edition.defaults, grain: 1}}, new Uint8ClampedArray(400 * 600 * 4));
  const grid = press.separate(job);
  const layer = new Uint8Array(job.width * job.height);
  edits.paint(layer, grid, [99, 149], [99, 149], 1, "second");
  const received = await edition.decode(await edition.encode({...job, edits: layer}));
  assert.equal(received.settings.screen, "stipple");
  assert.equal(received.crop, undefined);
  for (const grain of [1, 0.5, 0.25]) {
    const run = press.separate({...received, settings: {...received.settings, grain}});
    const painted = 1 / grain;
    assert.deepEqual(run.counts, [run.cells.length - painted ** 2, 0, painted ** 2, 0]);
    for (let y = run.height - painted; y < run.height; y++) {
      for (let x = run.width - painted; x < run.width; x++) assert.equal(press.stateAt(run, x, y), 2);
    }
  }
  edits.paint(received.edits, grid, [99, 149], [99, 149], 1, "screen");
  assert.deepEqual(press.separate(received).cells, grid.cells);
});

test("a half-millimetre trap closes the slipped flag seam and adds exactly one strip to the first master", async () => {
  const job = flags.open(), before = press.separate(job);
  assert.equal(before.grain, 0.5);
  const original = masters.pdf(job, before);
  const draft = traps.plan(before, job.edits, {x: 75, y: 50, ink: 1, width: 0.5});
  assert.equal(draft.count, 84);
  assert.deepEqual(masters.pdf(job, press.separate(job)), original);
  const file = await edition.encode({...job, edits: draft.layer});
  assert.equal(file.version, 5);
  const received = await edition.decode(JSON.parse(JSON.stringify(file)));
  const after = press.separate(received);
  assert.deepEqual(after.cells, edits.apply(before, draft.layer).cells);
  assert.deepEqual(masters.pdf(received, after), masters.pdf(job, edits.apply(before, draft.layer)));
  const changed = [];
  for (let i = 0; i < after.cells.length; i++) {
    if (before.cells[i] !== after.cells[i]) {
      assert.equal(before.cells[i], 2);
      assert.equal(after.cells[i], 3);
      changed.push(i);
    }
  }
  // One column from 18 to 60 mm down the card; the lower pennant is untouched.
  assert.deepEqual(changed, Array.from({length: 84}, (_, y) => (36 + y) * before.width + 150));
  assert.deepEqual(press.pack(after, 2), press.pack(before, 2));

  const {shift} = registration.measure(flags.scan);
  assert.deepEqual(shift, {x: 0.5, y: 0});
  const area = {x: 149, y: 36, width: 3, height: 84};
  for (const [run, line] of [[before, 0], [after, 1]]) {
    const proof = press.measuredProof(run, shift, area);
    assert.deepEqual([proof.width, proof.height], [18, 504]);
    for (let y = 0; y < proof.height; y++) {
      for (let x = 0; x < proof.width; x++) {
        const p = 4 * (y * proof.width + x);
        const state = x < 6 ? 1 : x < 12 ? line : 2;
        assert.deepEqual([...proof.pixels.subarray(p, p + 3)], run.tones[state]);
      }
    }
  }
  await assert.rejects(edition.decode({...file, version: 4}), /plate edit layer/);
  for (const bad of [undefined, "bad!", deflateSync(Buffer.alloc(job.width * job.height, 8)).toString("base64")]) {
    await assert.rejects(edition.decode({...file, editsDeflate: bad}), /plate edit layer/);
  }
});

function blockRun(rows, grain = 0.5) {
  const cells = Uint8Array.from(rows.join(""), Number);
  return {width: rows[0].length, height: rows.length, grain, cells, tones: press.palette(edition.defaults),
    counts: [0, 1, 2, 3].map(state => cells.filter(s => s === state).length)};
}

test("a trap follows a corner into the chosen ink and stops at paper islands and four-way crossings", () => {
  const blocks = blockRun(["1220211", "1220211", "1120211", "1120211"]);
  const spread = traps.plan(blocks, undefined, {x: 0.5, y: 0.25, ink: 1, width: 2});
  assert.equal(spread.seam.length, 5);
  assert.deepEqual(edits.apply(blocks, spread.layer).cells, blockRun(["1330211", "1330211", "1130211", "1130211"]).cells);
  const crossing = blockRun(["12", "21"]);
  const single = traps.plan(crossing, undefined, {x: 0.5, y: 0.25, ink: 1, width: 0.5});
  assert.equal(single.seam.length, 1);
  assert.deepEqual(edits.apply(crossing, single.layer).cells, blockRun(["13", "21"]).cells);

  // A closed seam spreads outwards by physical distance from its four edges.
  const dot = blockRun(["2222222", "2222222", "2222222", "2221222", "2222222", "2222222", "2222222"]);
  const ring = traps.plan(dot, undefined, {x: 1.5, y: 1.75, ink: 1, width: 1});
  assert.equal(ring.seam.length, 4);
  assert.deepEqual(edits.apply(dot, ring.layer).cells,
    blockRun(["2222222", "2233322", "2333332", "2331332", "2333332", "2233322", "2222222"]).cells);

  const rows = blockRun(["111", "111", "111", "222", "222", "000"]);
  const under = traps.plan(rows, undefined, {x: 1.5, y: 1.5, ink: 2, width: 1});
  const result = edits.apply(rows, under.layer);
  assert.deepEqual(result.cells, blockRun(["111", "333", "333", "222", "222", "000"]).cells);
  assert.deepEqual(press.pack(result, 1), press.pack(rows, 1));
  assert.deepEqual(result.counts, [3, 3, 6, 6]);
  // A fractional shift samples beyond the loupe's bounds on both axes.
  const area = {x: 1, y: 1, width: 2, height: 3}, slip = {x: -0.25, y: 0.75};
  const full = press.measuredProof(result, slip), loupe = press.measuredProof(result, slip, area);
  for (let y = 0; y < loupe.height; y++) {
    const p = 4 * (full.width * (y + 6) + 6), q = 4 * loupe.width * y;
    assert.deepEqual(loupe.pixels.subarray(q, q + 4 * loupe.width), full.pixels.subarray(p, p + 4 * loupe.width));
  }
});

test("approved traps keep the receiving plate and fine brushwork when the screen changes", () => {
  const blocks = blockRun(["12", "12"]);
  const old = new Uint8Array(16);
  old[2] = edits.brushes.paper;   // Fine highlight hidden at the coarser grain.
  old[15] = edits.brushes.second; // A hand-painted receiving mark on the seam.
  const draft = traps.plan(edits.apply(blocks, old), old, {x: 0.5, y: 0.5, width: 0.5, ink: 1});
  assert.equal(draft.count, 2);
  assert.deepEqual(edits.apply(blocks, draft.layer).cells, Uint8Array.of(1, 3, 1, 3));
  const fine = blockRun(["1122", "1101", "1112", "1100"], 0.25);
  assert.deepEqual(edits.apply(fine, draft.layer).cells, blockRun(["1103", "1101", "1113", "1103"], 0.25).cells);
  assert.equal(old[15], edits.brushes.second);
  edits.paint(draft.layer, fine, [3, 0], [3, 0], 0.25, "screen");
  assert.equal(edits.apply(fine, draft.layer).cells[3], 2);
});

test("a trap needs a touching pair of single inks, an on-card position and a printable width", () => {
  const job = flags.open(), run = press.separate(job);
  const good = {x: 75, y: 50, ink: 1, width: 0.5};
  for (const width of [0, -0.5, 0.25, 200, NaN, Infinity]) {
    assert.throws(() => traps.plan(run, undefined, {...good, width}), /whole 0.5 mm/);
  }
  for (const x of [-0.1, 150.1, NaN]) assert.throws(() => traps.plan(run, undefined, {...good, x}), /on the card/);
  assert.throws(() => traps.plan(run, undefined, {...good, ink: 3}), /plate 1 or plate 2/);
  assert.throws(() => traps.plan(run, undefined, {...good, x: 8, y: 1}), /No seam/);
  assert.throws(() => traps.plan(blockRun(["132", "102"]), undefined, {...good, x: 0.5, y: 0}), /No seam/);
});

test("both trim rectangles, register marks and tickets fit inside asymmetric printable margins", async () => {
  const {fronts} = await bay.sampleSheet();
  // Exactly 170 x 248 mm are printable, leaving only the reserved mark and ticket space.
  const options = {sheet: "letter", gutter: 8, margins: {top: 23, right: 15.9, bottom: 8.4, left: 30}};
  const layout = sheet.plan(options);
  layout.slots.forEach((slot, index) => {
    assert.ok(Math.abs(slot.x - 40) < 1e-8 && Math.abs(slot.y - (43 + index * 108)) < 1e-8);
    assert.deepEqual([slot.width, slot.height], [150, 100]);
  });
  const region = layout.printable;
  function inside(x, y) {
    assert.ok(x >= region.x && x <= region.x + region.width);
    assert.ok(y >= region.y && y <= region.y + region.height);
    assert.ok(layout.slots.every(slot => x <= slot.x || x >= slot.x + slot.width ||
      y <= slot.y || y >= slot.y + slot.height));
  }
  const pen = {
    path(points) { points.forEach(([x, y]) => inside(x, y)); },
    text(x, y, label, size) {
      // All tickets use Courier, whose advance is 0.6 em.
      inside(x, y - size * 25.4 / 72);
      inside(x + label.length * size * 0.6 * 25.4 / 72, y + size * 0.25 * 25.4 / 72);
    },
  };
  sheet.marks(pen, layout);
  for (const pass of [1, 2]) sheet.ticket(pen, layout, fronts, pass);
  for (const invalid of [{sheet: "legal"}, {gutter: NaN}, {gutter: 0}, {gutter: 8.1},
    {margins: {...options.margins, top: -1}}, {margins: {...options.margins, right: 16}}, {margins: {}}]) {
    assert.throws(() => sheet.plan({...options, ...invalid}), /sheet|gutter|margin/);
  }
});

test("a sheet shares the physical ink pair and stock while each front keeps its own screen", async () => {
  const {fronts, layout} = await bay.sampleSheet();
  const [top, bottom] = fronts;
  assert.deepEqual(fronts.map(f => f.run.grain), [0.5, 0.25]);
  const settings = bottom.job.settings, recipe = settings.recipe;
  const pair = settings => [top, {...bottom, job: {...bottom.job, settings}}];
  for (const other of [undefined, {...recipe, firstInk: recipe.secondInk, secondInk: recipe.firstInk},
    {...recipe, stockName: "Linen"}, {...recipe, colours: {...recipe.colours, both: "#604053"}}]) {
    assert.throws(() => sheet.pdf(pair({...settings, recipe: other}), layout), /same measured ink recipe/);
  }
  const measured = pair({...settings, sheet: "letter", stock: "#ffffff"});
  assert.deepEqual(sheet.pdf(measured, layout), sheet.pdf(fronts, layout)); // measured stock takes precedence
  const legacy = sheet.front(await edition.decode(starter));
  const changed = {...legacy, job: {...legacy.job, settings: {...legacy.job.settings, second: "#112233"}}};
  assert.throws(() => sheet.pdf([legacy, changed], layout), /swatches/);
  assert.throws(() => sheet.pdf([legacy, null], layout), /both positions/);
});

test("a portable sheet keeps a trapped front beside its version 1 neighbour in print order", async () => {
  const flag = flags.open();
  const proposal = traps.plan(press.separate(flag), undefined, {x: 75, y: 50, width: 0.5, ink: 1});
  const fronts = [sheet.front({...flag, edits: proposal.layer}), sheet.front(await edition.decode(starter))];
  const layout = {sheet: "letter", gutter: 6.5, margins: {top: 12, right: 9, bottom: 10, left: 8}};
  const file = await sheet.encode(fronts, layout);
  assert.deepEqual(file.fronts.map(f => [f.title, f.version]), [["Harbour Flags", 5], ["Market Oranges", 1]]);
  const received = await sheet.decode(JSON.parse(JSON.stringify(file)));
  assert.deepEqual(received.layout, layout);
  assert.deepEqual(received.fronts[0].job.edits, proposal.layer);
  assert.deepEqual(sheet.pdf(received.fronts, received.layout), sheet.pdf(fronts, layout));
  const reversed = await sheet.encode([...fronts].reverse(), layout);
  assert.deepEqual(reversed.fronts.map(f => f.title), ["Market Oranges", "Harbour Flags"]);
  for (const damaged of [{version: 2}, {fronts: file.fronts.slice(1)}, {layout: {sheet: "a4"}},
    {fronts: [file.fronts[1], {...file.fronts[0], editsDeflate: ""}]}]) {
    await assert.rejects(sheet.decode({...file, ...damaged}));
  }
});

test("turning the stock reflects every front cut and cross about the chosen paper edge", () => {
  const layout = sheet.plan({sheet: "letter", gutter: 6, margins: {top: 14, right: 8, bottom: 10, left: 16}});
  function segments(plan, transform) {
    const result = [];
    sheet.marks({path(points) {
      result.push(points.map(p => transform(p).map(v => v.toFixed(4)).join(",")).sort().join(" to "));
    }}, plan);
    return result.sort();
  }
  for (const edge of ["short", "long"]) {
    const turned = sheet.backPlan(layout, edge);
    assert.deepEqual(turned.slots.map(slot => slot.frontIndex), edge === "short" ? [1, 0] : [0, 1]);
    const flip = ([x, y]) => edge === "short" ? [x, 279.4 - y] : [215.9 - x, y];
    assert.deepEqual(segments(turned, p => p), segments(layout, flip));
    for (const slot of turned.slots) {
      const face = layout.slots[slot.frontIndex];
      const centre = flip([face.x + 75, face.y + 50]);
      assert.ok(Math.abs(slot.x + 75 - centre[0]) < 1e-8 && Math.abs(slot.y + 50 - centre[1]) < 1e-8);
    }
  }
  // These fronts just clear the feed margins. Turning end over end clips the head ticket.
  const offCentre = sheet.plan({...sheet.defaults, margins: {top: 46, right: 10, bottom: 0, left: 10}});
  assert.throws(() => sheet.checkBackFit(sheet.backPlan(offCentre, "short")), /back crosses and ticket/);
  assert.doesNotThrow(() => sheet.checkBackFit(sheet.backPlan(offCentre, "long")));
});

test("the short-edge sample master letters Leaves above Oranges, upright from the back face", async () => {
  const {fronts, layout, pass} = await bay.sampleSheet();
  assert.deepEqual(fronts.map(f => [f.job.title, f.back.credit]), [["Market Oranges", "Oranges"], ["Bay Leaves", "Leaves"]]);
  const pdf = Buffer.from(sheet.backPdf(fronts, layout, pass)).toString("ascii");
  assert.match(pdf, /\/Count 1\b/);
  assert.match(pdf, /BACK MASTER  \/  DRUM 2   Indigo/);
  const pt = 72 / 25.4;
  const credits = [...pdf.matchAll(/BT \/F4 (\d+) Tf ([\d.]+) ([\d.]+) Td \((Leaves|Oranges)\) Tj ET/g)];
  assert.deepEqual(credits.map(m => m[4]), ["Leaves", "Oranges"]);
  for (const [i, [, size, x, y]] of credits.entries()) {
    assert.ok(Number(size) > 0);
    assert.ok(Math.abs(Number(x) / pt - 38) < 0.001);
    assert.ok(Math.abs(297 - Number(y) / pt - (44.5 + i * 108 + 90)) < 0.001);
  }
  // These positive-size text runs use the upright page axes and default text matrix.
  assert.doesNotMatch(pdf, /\b(?:cm|Tm)\b/);
});

test("credits and illustrations travel with each approved front and the saved back pass", async () => {
  const {fronts, layout} = await bay.sampleSheet();
  const drums = sheet.pdf(fronts, layout);
  const custom = {credit: "Maëlle (Été) — A", lines: 5, motif: "plain"};
  fronts[0].back = custom;
  assert.deepEqual(sheet.pdf(fronts, layout), drums);
  fronts.reverse();
  const pass = {turn: "long", ink: 1};
  const file = await sheet.encode(fronts, layout, pass);
  assert.equal(file.version, 2);
  assert.deepEqual(file.reverse.cards, [fronts[0].back, custom]);
  const opened = await sheet.decode(JSON.parse(JSON.stringify(file)));
  assert.deepEqual(opened.pass, pass);
  assert.deepEqual(opened.fronts.map(f => [f.job.title, f.back]), [["Bay Leaves", fronts[0].back], ["Market Oranges", custom]]);
  assert.deepEqual(sheet.backPdf(opened.fronts, opened.layout, opened.pass), sheet.backPdf(fronts, layout, pass));
  for (const broken of [null, {...file.reverse, turn: "corner"}, {...file.reverse, ink: 3},
    {...file.reverse, cards: [custom]}, ...[{lines: 0}, {credit: ""}, {credit: "x".repeat(73)}, {motif: "other"}]
      .map(change => ({...file.reverse, cards: [{...custom, ...change}, custom]}))]) {
    await assert.rejects(sheet.decode({...file, reverse: broken}));
  }
  const old = await sheet.decode({format: file.format, version: 1, fronts: file.fronts, layout});
  assert.deepEqual(old.pass, {turn: "short", ink: 2});
  assert.deepEqual(old.fronts.map(f => sheet.backFor(f).credit), ["Bay Leaves", "Market Oranges"]);
  assert.deepEqual(sheet.pdf(old.fronts, old.layout), sheet.pdf(fronts, layout));
  assert.equal((await sheet.encode(old.fronts, old.layout, old.pass)).version, 1);
});

test("a full-length artist credit wraps inside the message half and leaves every address rule clear", () => {
  const credit = "Atelier Églantine / " + "W".repeat(52);
  const design = backs.read({credit, lines: 5, motif: "leaf"});
  const words = [];
  backs.draw({path() {}, text(x, y, label, size, face) {
    if (face !== "F3") return;
    assert.ok(x >= 8 && x + label.length * size * 0.6 * 25.4 / 72 < 75);
    assert.ok(y > 60 && y <= 90);
    words.push(label);
  }}, {x: 0, y: 0}, design);
  assert.equal(words.join("").replaceAll(" ", ""), credit.replaceAll(" ", ""));
  // A legacy title can expand when transliterated to a starting credit.
  assert.equal(backs.read(backs.forTitle("ﬃ".repeat(50))).credit.length, 72);
});

test("spoil two of twenty backs, hand off eighteen of each card and run two replacements through all passes", async () => {
  const pair = await bay.sampleSheet();
  let {ticket} = await runs.create(pair, 20);
  assert.deepEqual(runs.tally(ticket).rows.map(row => [row.ready, row.due]), [[20, 20], [0, 20], [0, 20]]);
  for (const pass of ["front-1", "front-2"]) {
    ticket = runs.record(ticket, {pass, good: 20, spoiled: 0});
    assert.equal(runs.tally(ticket).accepted, 0);
  }
  ticket = runs.record(ticket, {pass: "back", good: 18, spoiled: 2, note: "Two wet backs."});
  const received = await runs.open(JSON.parse(runs.serialize(ticket)));
  const count = runs.tally(received.ticket);
  assert.equal(count.accepted, 18);
  assert.equal(count.remaining, 2);
  assert.deepEqual(received.sheet.fronts.map(f => f.job.title), ["Market Oranges", "Bay Leaves"]);
  assert.deepEqual(count.rows, [
    {pass: "front-1", good: 20, spoiled: 0, ready: 2, due: 2},
    {pass: "front-2", good: 20, spoiled: 0, ready: 0, due: 2},
    {pass: "back", good: 18, spoiled: 2, ready: 0, due: 2},
  ]);
  assert.equal(received.ticket.batches.at(-1).note, "Two wet backs.");
  assert.deepEqual(runs.tally((await bay.sampleRun()).ticket), count);
  ticket = received.ticket;
  assert.throws(() => runs.record(ticket, {pass: "back", good: 2, spoiled: 0}), /0 sheets are ready/);
  for (const pass of runs.passes) ticket = runs.record(ticket, {pass, good: 2, spoiled: 0});
  const finished = runs.tally(ticket);
  assert.equal(finished.accepted, 20);
  assert.deepEqual(finished.rows.map(row => row.good), [22, 22, 20]);
  assert.ok(finished.rows.every(row => row.ready === 0 && row.due === 0));
  assert.throws(() => runs.record(ticket, {pass: "front-1", good: 1, spoiled: 0}), /0 sheets are ready/);
});

test("partial batches leave separate stacks in flight and spoiled fronts return to fresh stock", () => {
  let log = {quantity: 5, batches: []};
  log = runs.record(log, {pass: "front-1", good: 3, spoiled: 1});
  log = runs.record(log, {pass: "front-2", good: 1, spoiled: 1});
  assert.deepEqual(runs.tally(log).rows.map(row => [row.ready, row.due]), [[3, 3], [1, 4], [1, 5]]);
  const next = runs.record(log, {pass: "back", good: 1, spoiled: 0});
  assert.deepEqual(runs.tally(next).rows.map(row => [row.ready, row.due]), [[3, 3], [1, 4], [0, 4]]);
  assert.equal(runs.tally(log).accepted, 0);
  assert.equal(runs.tally(next).accepted, 1);
  assert.deepEqual(runs.tally({...next, batches: next.batches.slice(0, -1)}), runs.tally(log));
});

test("a run replays the batch log and refuses impossible counts even in a received ticket", async () => {
  const {ticket} = await runs.create(await bay.sampleSheet(), 10);
  const valid = {pass: "front-1", good: 10, spoiled: 0};
  for (const bad of [null, {...valid, pass: "side"}, {...valid, pass: "front-2"}, {...valid, good: 0},
    {...valid, good: -1}, {...valid, good: "2"}, {...valid, good: 0.5}, {...valid, spoiled: -1},
    {...valid, spoiled: 1}, {...valid, note: "x\nx"}, {...valid, note: "x".repeat(161)}]) {
    assert.throws(() => runs.record(ticket, bad));
    await assert.rejects(runs.open({...ticket, batches: [bad]}));
  }
  for (const change of [{format: "other"}, {version: 3}, {quantity: 0}, {quantity: Number.MAX_SAFE_INTEGER + 1},
    {quantity: 1.5}, {batches: {}}, {sheet: null}, {sheet: {...ticket.sheet, fronts: []}}]) {
    await assert.rejects(runs.open({...ticket, ...change}));
  }
  assert.equal(ticket.batches.length, 0);
});

test("a run keeps the approved artwork, turn and stock apart from later layout edits", async () => {
  const pair = await sheet.decode({format: "second-pull-sheet", version: 1, layout: sheet.defaults,
    fronts: [starter, {...starter, title: "Garden card"}]});
  pair.pass = {turn: "long", ink: 1};
  const frontMaster = sheet.pdf(pair.fronts, pair.layout), backMaster = sheet.backPdf(pair.fronts, pair.layout, pair.pass);
  const created = await runs.create(pair, 8);
  pair.fronts.reverse();
  pair.fronts[0].back = {credit: "Replacement", lines: 3, motif: "leaf"};
  pair.pass.ink = 2;
  pair.layout = {...pair.layout, sheet: "letter"};
  for (const run of [created, await runs.open(JSON.parse(runs.serialize(created.ticket)))]) {
    const {fronts, layout, pass} = run.sheet;
    assert.deepEqual(fronts.map(f => f.job.title), ["Market Oranges", "Garden card"]);
    assert.deepEqual(sheet.pdf(fronts, layout), frontMaster);
    assert.deepEqual(sheet.backPdf(fronts, layout, pass), backMaster);
  }
  const layout = {...sheet.defaults, margins: {top: 46, right: 10, bottom: 0, left: 10}};
  await assert.rejects(runs.create({...pair, layout, pass: {turn: "short", ink: 1}}, 3), /back crosses/);
});

test("align the production scan, find every missing Indigo mark on Leaves alone and put just that card back on order", async () => {
  const sample = await bay.inspectionRun();
  const run = await runs.open(JSON.parse(runs.serialize(sample.ticket)));
  const pull = run.ticket.pendingPull;
  const [oranges, leaves] = inspection.compare(run.sheet, pull, await inspection.pixels(pull));
  assert.deepEqual(oranges.observed, oranges.run.cells);
  assert.deepEqual(leaves.observed, leaves.run.cells.map(bits => bits & 1));
  assert.equal(oranges.unknown + leaves.unknown, 0);
  assert.deepEqual([oranges.different, leaves.different], [0, 40538]);
  assert.deepEqual(leaves.inks, [{missing: 0, extra: 0}, {missing: 40538, extra: 0}]);
  assert.equal(leaves.different, leaves.run.counts[2] + leaves.run.counts[3]);
  const first = inspection.overlay(leaves, 1), second = inspection.overlay(leaves, 2);
  const [r, g, b] = inspection.colours.missing;
  assert.ok(leaves.run.cells.every((bits, i) => {
    const p = i * 4;
    const marked = second[p] === r && second[p + 1] === g && second[p + 2] === b;
    return marked === Boolean(bits & 2) && first[p] === first[p + 1];
  }));

  assert.throws(() => runs.record(run.ticket, {pass: "back", good: 1, spoiled: 0}), /Reserve one sheet/);
  const sorted = runs.decide(run, [true, false]);
  assert.equal(sorted.pendingPull, undefined);
  const handoff = await runs.open(JSON.parse(runs.serialize(sorted)));
  assert.deepEqual(handoff.ticket.batches.at(-1).pull, pull);
  assert.deepEqual(runs.tally(handoff.ticket).cards, [{accepted: 20, due: 0, spare: 0}, {accepted: 19, due: 1, spare: 0}]);
  assert.deepEqual(runs.tally(sorted).rows.map(row => [row.ready, row.due]), [[1, 1], [0, 1], [0, 1]]);
  assert.equal(runs.tally(sorted).split, 1);
  assert.throws(() => runs.decide(handoff, [true, false]), /Attach/);
  assert.deepEqual(runs.undo(sorted), run.ticket);

  let next = handoff.ticket;
  for (const pass of runs.passes) next = runs.record(next, {pass, good: 1, spoiled: 0});
  assert.deepEqual(runs.tally(next).cards, [{accepted: 20, due: 0, spare: 1}, {accepted: 20, due: 0, spare: 0}]);
  assert.equal(runs.tally(next).remaining, 0);
});

test("read either ink, substitutions and unclassifiable marks against a different shop's four dried patches", async () => {
  const colours = {stock: "#eadcb3", first: "#2d7274", second: "#953161", both: "#824c3a"};
  const recipe = recipes.create({firstInk: "Green", secondInk: "Berry", stockName: "Linen"}, colours);
  const settings = {...edition.defaults, recipe, grain: 1};
  const tones = press.palette(settings);
  const top = sheet.front(imageJob(() => [...tones[1], 255], settings));
  const bottom = sheet.front(imageJob(() => [...tones[3], 255], settings));
  const layout = {...sheet.defaults, sheet: "letter", gutter: 6, margins: {left: 12, right: 10, top: 9, bottom: 12}};
  const pair = {layout, fronts: [top, bottom]};
  const {slots, paper} = sheet.plan(layout);
  const width = Math.ceil(paper.width * 4), height = Math.ceil(paper.height * 4);
  const pixels = new Uint8ClampedArray(width * height * 4);
  const edge = masters.cross.fromTrim;
  const [upper, lower] = slots, x = upper.x - edge, y = upper.y - edge, right = upper.x + 150 + edge, foot = lower.y + 100 + edge;
  const crosses = [[x, y], [right, y], [right, foot], [x, foot]].map(point => point.map(mm => mm * 4));
  for (const [i, slot] of slots.entries()) {
    const {run} = pair.fronts[i];
    for (let row = 0; row < run.height; row++) {
      for (let col = 0; col < run.width; col++) {
        const p = (Math.floor((slot.y + row + 0.5) * 4) * width + Math.floor((slot.x + col + 0.5) * 4)) * 4;
        let rgb = i ? tones[3] : tones[1], alpha = 255;
        if (i === 0 && col === 0) rgb = tones[2]; // Replaced first ink with second.
        if (i === 1 && row === 0) rgb = tones[0]; // Missing both inks.
        if (i === 1 && row === 1) alpha = 0; // Transparent scanner border.
        if (i === 1 && row === 2) rgb = [0, 255, 0]; // Outside all four measured colours.
        pixels.set([...rgb.map(c => Math.max(0, c - 2)), alpha], p);
      }
    }
  }
  const pull = {name: "Shop scan", width, height, crosses, rgbaDeflate: await edition.compress(pixels)};
  const [a, b] = inspection.compare(pair, pull, await inspection.pixels(pull));
  assert.deepEqual(a.inks, [{missing: 100, extra: 0}, {missing: 0, extra: 100}]);
  assert.equal(a.different, 100);
  assert.deepEqual(b.inks, [{missing: 150, extra: 0}, {missing: 150, extra: 0}]);
  assert.deepEqual([b.different, b.unknown], [150, 300]);
  for (const [mask, colour] of [[1, "missing"], [2, "extra"], [3, "mixed"]]) {
    assert.deepEqual([...inspection.overlay(a, mask).slice(0, 3)], inspection.colours[colour]);
  }
  assert.deepEqual([...inspection.overlay(b).slice(150 * 4, 150 * 4 + 3)], inspection.colours.unread);
});

test("split sheets can fill opposite stacks, and an inspected sheet can also be wholly good or spoiled", async () => {
  const run = await runs.create(await bay.sampleSheet(), 3);
  run.ticket = runs.attach(run.ticket, missingIndigo);
  assert.throws(() => runs.decide(run, [true, false]), /both front passes/);
  for (const pass of ["front-1", "front-2"]) run.ticket = runs.record(run.ticket, {pass, good: 3, spoiled: 0});
  function inspect(keep) {
    run.ticket = runs.attach(run.ticket, missingIndigo);
    run.ticket = runs.decide(run, keep);
  }
  run.ticket = runs.decide(run, [true, false]);
  assert.equal(runs.tally(run.ticket).rows[0].ready, 1);
  inspect([false, true]);
  assert.equal(runs.tally(run.ticket).rows[0].ready, 1);
  inspect([false, false]);
  const count = runs.tally(run.ticket);
  assert.equal(count.rows[0].ready, 2);
  assert.deepEqual(count.rows[2], {pass: "back", ready: 0, good: 0, spoiled: 1, due: 2});
  assert.deepEqual(count.cards.map(card => card.accepted), [1, 1]);
  for (const pass of ["front-1", "front-2"]) run.ticket = runs.record(run.ticket, {pass, good: 2, spoiled: 0});
  run.ticket = runs.attach(run.ticket, missingIndigo);
  run.ticket = runs.record(run.ticket, {pass: "back", good: 1, spoiled: 0}); // Other sheet in the same stack.
  run.ticket = runs.decide(run, [true, true]);
  assert.equal(runs.tally(run.ticket).remaining, 0);
  assert.deepEqual(runs.tally(run.ticket).cards.map(card => [card.accepted, card.spare]), [[3, 0], [3, 0]]);
});

test("resume partial cross readings, reject bad alignment and refuse damaged or double-counted inspection records", async () => {
  const run = await bay.inspectionRun(), {sheet: pair, ticket} = run, pull = ticket.pendingPull;
  assert.throws(() => runs.attach(ticket, pull), /Finish the attached pull/);
  for (const crosses of [[...pull.crosses.slice(0, 3), null], [...pull.crosses].reverse(), Array(4).fill([20, 20]),
    [[30, 40], [40, 40], [40, 50], [30, 50]]]) {
    const marked = runs.placeCrosses(ticket, crosses);
    assert.throws(() => runs.decide({sheet: pair, ticket: marked}, [true, false]), /cross|scan/);
  }
  const draft = runs.placeCrosses(ticket, [[240, 320], null, null, null]);
  const opened = await runs.open(JSON.parse(runs.serialize(draft)));
  assert.deepEqual(opened.ticket.pendingPull.crosses, [[240, 320], null, null, null]);
  opened.ticket = runs.placeCrosses(opened.ticket, pull.crosses);
  assert.equal(runs.tally(runs.decide(opened, [true, false])).cards[1].due, 1);
  for (const crosses of [[], [[-1, 0], ...pull.crosses.slice(1)], [[0, Infinity], ...pull.crosses.slice(1)]]) {
    assert.throws(() => runs.placeCrosses(ticket, crosses), /inside the scan/);
  }
  const sorted = runs.decide(run, [false, true]), last = sorted.batches.at(-1);
  for (const bad of [{...last, good: 1}, {...last, keep: [true]}, {...last, keep: [true, 0]}, {...last, pass: "front-2"},
    {...last, pull: {...pull, rgbaDeflate: "bad"}}, {...last, pull: {...pull, width: pull.width + 1}}]) {
    await assert.rejects(runs.open({...sorted, batches: [...ticket.batches, bad]}));
  }
  await assert.rejects(runs.open({...sorted, version: 1}));
  assert.equal(runs.tally(runs.detach(ticket)).rows[2].ready, 1);
});

test("reopen a finished shop package, print the approved bytes and proof the same marks on local stock", async () => {
  const original = await bay.finishedRun(), before = runs.serialize(original.ticket);
  const {fronts, layout, pass} = original.sheet;
  const drums = sheet.pdf(fronts, layout), back = sheet.backPdf(fronts, layout, pass);
  const posted = JSON.stringify(await runs.pack(original));
  const received = await runs.openPackage(JSON.parse(posted));
  assert.deepEqual(received.masters, {drums, back});
  assert.deepEqual(received.ticket, JSON.parse(before));
  const scan = inspection.compare(received.sheet, received.pull, await inspection.pixels(received.pull));
  assert.deepEqual(bay.blueFlax, require("../examples/madder-indigo-blue-flax.ink.json"));
  const local = runs.reissue(received, bay.blueFlax, 12);
  assert.equal(runs.tally(received.ticket).accepted, 20);
  assert.deepEqual(runs.tally(local.ticket).rows.map(r => r.ready), [12, 0, 0]);
  for (const [i, front] of local.sheet.fronts.entries()) {
    assert.deepEqual(front.run.cells, fronts[i].run.cells);
    assert.deepEqual(front.back, fronts[i].back);
    assert.equal(scan[i].different + scan[i].unknown, 0);
    const proof = press.proof(front.run);
    // Read each of the four actual ink states at the same place in both impressions.
    for (const [bits, key] of ["stock", "first", "second", "both"].entries()) {
      const p = front.run.cells.indexOf(bits) * 4;
      assert.ok(p >= 0);
      assert.equal(recipes.hex(proof.subarray(p, p + 3)), bay.blueFlax.colours[key]);
      assert.notDeepEqual(Array.from(scan[i].scan.subarray(p, p + 3)), fronts[i].run.tones[bits]);
      assert.notEqual(recipes.hex(scan[i].scan.subarray(p, p + 3)), bay.blueFlax.colours[key]);
    }
  }
  local.ticket = runs.record(local.ticket, {pass: "front-1", good: 9, spoiled: 1});
  const reopened = await runs.open(JSON.parse(runs.serialize(local.ticket)));
  assert.deepEqual(runs.tally(reopened.ticket).rows.map(r => r.ready), [3, 9, 0]);
  assert.deepEqual(press.proof(reopened.sheet.fronts[1].run), press.proof(local.sheet.fronts[1].run));
  assert.deepEqual(reopened.reference.masters, {drums, back});
  assert.deepEqual(reopened.reference.pull, received.pull);
  assert.equal(JSON.stringify(reopened.reference.file), posted);
  assert.equal(runs.serialize(original.ticket), before);
});

test("only a finished measured run and a wholly accepted inspection can travel as the reference", async () => {
  const run = await bay.finishedRun();
  const last = run.ticket.batches.at(-1), pending = runs.undo(run.ticket);
  await assert.rejects(runs.pack({...run, ticket: pending}), /Finish the order/);
  const rejected = runs.decide({...run, ticket: pending}, [true, false]);
  let replaced = rejected;
  for (const pass of runs.passes) replaced = runs.record(replaced, {pass, good: 1, spoiled: 0});
  await assert.rejects(runs.pack({...run, ticket: replaced}), /both cards kept/);
  await assert.rejects(runs.pack(run, 3), /reference batch/);
  const unmeasured = structuredClone(run.ticket);
  for (const front of unmeasured.sheet.fronts) delete front.settings.recipe;
  await assert.rejects(runs.pack(await runs.open(unmeasured)), /measured ink/);

  const earlier = {...last, pull: {...last.pull, name: "Artist’s reference"}};
  const batches = [...run.ticket.batches.slice(0, 2), {...run.ticket.batches[2], good: 18}, earlier, last];
  const file = await runs.pack({...run, ticket: {...run.ticket, batches}}, 4);
  assert.deepEqual(packages.acceptedBatches(file.run), [4, 5]);
  assert.equal((await runs.openPackage(file)).pull.name, "Artist’s reference");
  for (const broken of [{...file, version: 2}, {...file, referenceBatch: 3}, {...file, referenceBatch: null},
    {...file, run: {...file.run, reference: file}}, {...file, masters: {drums: file.masters.back, back: file.masters.drums}},
    {...file, masters: {...file.masters, back: {...file.masters.back, deflate: "broken"}}}]) {
    await assert.rejects(runs.openPackage(broken));
  }
  const original = await runs.openPackage(file);
  assert.throws(() => runs.reissue(original, {...bay.blueFlax, colours: {}}, 2), /patch/);
  assert.throws(() => runs.reissue(original, bay.blueFlax, 0), /positive/);
});

test("count and inspect a reissue, then pass on its own accepted sheet without nesting old runs", async () => {
  const first = await runs.openPackage(await runs.pack(await bay.finishedRun()));
  const local = runs.reissue(first, bay.blueFlax, 1);
  for (const pass of ["front-1", "front-2"]) local.ticket = runs.record(local.ticket, {pass, good: 1, spoiled: 0});
  const pull = {...first.pull, name: "Receiving printer’s signed sheet"};
  local.ticket = runs.attach(local.ticket, pull);
  assert.equal(local.ticket.version, 3);
  const resumed = await runs.open(JSON.parse(runs.serialize(local.ticket)));
  resumed.ticket = runs.decide(resumed, [true, true]);
  assert.deepEqual(runs.undo(resumed.ticket), local.ticket);
  const onward = await runs.openPackage(await runs.pack(resumed));
  assert.equal(onward.ticket.quantity, 1);
  assert.equal(onward.ticket.reference, undefined);
  assert.equal(onward.pull.name, pull.name);
  assert.deepEqual(onward.masters.drums, sheet.pdf(local.sheet.fronts, local.sheet.layout));
  assert.equal(onward.sheet.fronts[1].job.settings.recipe.stockName, "Blue flax");
  assert.equal(first.sheet.fronts[1].job.settings.recipe.stockName, "Oat cover");
});

const backRegister = require("../src/one_row_apart/second_pull_assets/back-registration.js");
const backRegisterSample = require("../src/one_row_apart/second_pull_assets/back-register-sample.js");

test("the four low back crosses meet the actual front cuts after moving the short-edge sample up 2 mm", () => {
  const result = backRegister.measure(backRegisterSample);
  assert.deepEqual(result.offsets.map(p => registration.describe(p)), Array(4).fill("2 mm down"));
  assert.equal(registration.describe(result.adjustment), "2 mm up");
  assert.deepEqual(result.residuals.map(p => registration.describe(p)), Array(4).fill("In register"));
  // The printed fronts are 1 mm right and low. Their turned cuts differ from the planned back.
  const rounded = result.cuts.map(slot => slot.map(p => p.map(n => Number(n.toFixed(3)))));
  assert.deepEqual(rounded, [
    [[31, 43.5], [181, 43.5], [181, 143.5], [31, 143.5]],
    [[31, 151.5], [181, 151.5], [181, 251.5], [31, 251.5]],
  ]);
});

test("paper edges remove independent scan rotation, crop and perspective while preserving press skew on either turn", () => {
  const layout = {sheet: "letter", gutter: 6, margins: {top: 14, right: 8, bottom: 10, left: 16}};
  const plan = sheet.plan(layout), {width, height} = plan.paper;
  const edges = [[0, 0], [width, 0], [width, height], [0, height]];
  function frontScan([x, y]) {
    const w = 1 + x * 0.0007 - y * 0.0002;
    return [(1250 - 4*y + 0.15*x) / w, (60 + 4*x + 0.1*y) / w];
  }
  function backScan([x, y]) {
    const w = 1 - x * 0.0006 + y * 0.0005;
    return [(80 + 5*x - 0.12*y) / w, (75 + 5*y + 0.09*x) / w];
  }
  const frontPrint = ([x, y]) => [x + 1.5 + y*0.003, y - 0.9 + x*0.005];
  const printed = backRegister.rectangle(sheet.crossFrame(plan)).map(frontPrint);
  const front = {width: 1400, height: 1200, paper: edges.map(frontScan), crosses: printed.map(frontScan)};
  function near(value, expected) { assert.ok(Math.abs(value - expected) < 1e-7, value + " vs " + expected); }

  for (const turn of ["short", "long"]) {
    const flip = ([x, y]) => turn === "short" ? [x, height - y] : [width - x, y];
    const order = turn === "short" ? [3, 2, 1, 0] : [1, 0, 3, 2];
    const crossed = order.map((j, i) => {
      const [x, y] = flip(printed[j]);
      return [x - 1.25, y + (i < 2 ? 0.25 : 1.25)];
    });
    const back = {width: 1500, height: 1700, paper: edges.map(backScan), crosses: crossed.map(backScan)};
    const result = backRegister.measure({...backRegisterSample, layout, turn, front, back});
    near(result.adjustment.x, 1.25); near(result.adjustment.y, -0.75);
    result.residuals.forEach((p, i) => {
      near(p.x, 0); near(p.y, i < 2 ? -0.5 : 0.5);
    });
    result.cuts.forEach((cuts, i) => {
      const frontSlot = plan.slots[turn === "short" ? 1 - i : i];
      const turned = backRegister.rectangle(frontSlot).map(frontPrint).map(flip);
      cuts.forEach(([x, y], k) => { near(x, turned[order[k]][0]); near(y, turned[order[k]][1]); });
    });
  }
});

test("incomplete, crossed or misplaced sightings cannot produce a back-pass instruction", () => {
  const rejected = (change, message) => {
    const record = structuredClone(backRegisterSample);
    change(record);
    assert.throws(() => backRegister.measure(record), message);
  };
  rejected(r => { r.version = 2; }, /back registration readings/);
  rejected(r => { r.turn = "side"; }, /short or long/);
  rejected(r => { r.front = null; }, /Front scan/);
  rejected(r => { r.back.crosses[2] = null; }, /Back scan.*all four/);
  rejected(r => { r.back.paper[3] = r.back.paper[0]; }, /Back scan.*distinct/);
  rejected(r => { r.front.paper.reverse(); }, /Front scan.*clockwise/);
  rejected(r => { r.back.crosses[0] = [-1, 0]; }, /inside the scan/);
  rejected(r => { r.back.crosses[0] = [8, 8]; }, /inside the paper/);
  rejected(r => { r.front.crosses.push(r.front.crosses.shift()); }, /same printed upper left/);
});
