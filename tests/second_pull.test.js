"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {deflateSync} = require("node:zlib");
const edition = require("../src/one_row_apart/second_pull_assets/edition.js");
const press = require("../src/one_row_apart/second_pull_assets/separation.js");
const masters = require("../src/one_row_apart/second_pull_assets/masters.js");
const starter = require("../src/one_row_apart/second_pull_assets/market-oranges.js");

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
