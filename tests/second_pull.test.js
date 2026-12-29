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
