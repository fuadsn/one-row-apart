"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {Observation} = require("../src/one_row_apart/third_plate_assets/observe.js");
const {field} = require("../src/one_row_apart/third_plate_assets/fields.js");
const {read} = require("../src/one_row_apart/third_plate_assets/fits.js");

function close(actual, expected, tolerance = 0.1) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
}

test("the live Larkspur pixels align, predict over unequal intervals and recover a third light", () => {
  const frames = field("larkspur");
  const run = new Observation([frames[2], frames[0], frames[1]]);
  const shift = run.views[1].drift;
  assert.ok(shift.count > 35);
  close(shift.x, 6);
  close(shift.y, -3);
  assert.equal(run.views.length, 2);
  assert.throws(() => run.reveal(), /both A and B/);
  assert.throws(() => run.mark(0, {x: 1, y: 1}), /No isolated source/);
  assert.throws(() => run.mark(0, run.views[0].sources[0]), /stays in place/);

  run.mark(0, {x: 127, y: 90});
  close(run.marks[0].x, 126);
  assert.equal(run.prediction(), null);
  run.mark(1, {x: 139, y: 96});
  close(run.prediction().vx, 1.5);
  close(run.prediction().vy, 0.75);
  close(run.prediction().x, 156, 0.2);
  close(run.prediction().y, 106, 0.2);
  const result = run.reveal();
  assert.equal(result.status, "recovered");
  close(result.observed.x, 156.6);
  close(result.observed.y, 105.5);
  close(result.error, 0.71, 0.03);
  assert.equal(run.reveal(), result);
  assert.equal(run.views.length, 3);
  assert.throws(() => run.mark(1, run.marks[0]), /another measurement/);
  run.reset();
  assert.equal(run.views.length, 2);
  assert.deepEqual(run.marks, [null, null]);
  assert.equal(run.result, null);
});

test("C is a holdout, and an isolated hot pixel at the prediction cannot rescue a vanished source", () => {
  const frames = field("saltmarsh");
  const c = frames[2];
  // The prediction is (199, 122) on A. The raw shift on C is (-4, +5).
  c.pixels[(127 - 1) * c.width + 195 - 1] = 20000;
  const run = new Observation(frames);
  run.mark(1, {x: 214, y: 131});
  run.mark(0, {x: 224, y: 137});
  close(run.prediction().x, 199);
  assert.equal(run.reveal().status, "empty");
  assert.equal(run.result.observed, null);
});

function starField(thirdPoints, times = [0, 3, 9], guideStars) {
  const guides = guideStars || [[9, 9], [54, 10], [10, 47], [48, 49], [29, 12], [59, 35]];
  return times.map((t, index) => {
    const pixels = new Float32Array(64 * 64);
    const sources = guides.concat(index === 2 ? thirdPoints : [[25 + index * 4, 29]]);
    for (const [x, y] of sources) {
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        pixels[(y + j - 1) * 64 + x + i - 1] = 50 / (1 + i * i + j * j);
      }
    }
    return {width: 64, height: 64, time: t * 60000, pixels};
  });
}

function marked(frames) {
  const run = new Observation(frames);
  run.mark(0, {x: 25, y: 29});
  run.mark(1, {x: 29, y: 29});
  return run;
}

test("opening C distinguishes a field star, a crowded gate, a missed detector and failed registration", () => {
  const fixed = [[8, 9], [57, 10], [9, 47], [49, 48], [37, 29], [59, 34]];
  assert.equal(marked(starField([], [0, 3, 9], fixed)).reveal().status, "field-star");
  assert.equal(marked(starField([[35, 29], [39, 29]])).reveal().status, "crowded");
  assert.equal(marked(starField([], [0, 3, 90])).reveal().status, "outside");
  const faint = starField([]);
  faint[2].pixels.fill(NaN);
  const run = marked(faint);
  assert.equal(run.views.length, 2);
  assert.equal(run.reveal().status, "unaligned");
  assert.equal(run.views[2].drift, null);
});

test("a short third interval can recover the mover within two pixels of its B mark", () => {
  const run = marked(starField([[30, 29]], [0, 4, 5]));
  assert.equal(run.reveal().status, "recovered");
  close(run.result.error, 0);
});

test("an observer can commit a negative call on a stationary sky", () => {
  const frames = starField([]);
  frames.forEach(f => { f.pixels = frames[2].pixels.slice(); });
  const run = new Observation(frames);
  const result = run.reveal({noCandidate: true});
  assert.equal(result.status, "no-candidate");
  assert.equal(result.predicted, null);
  assert.equal(run.views.length, 3);
  const positive = marked(starField([]));
  assert.throws(() => positive.reveal({noCandidate: true}), /Clear the marks/);
  assert.equal(positive.views.length, 2);
});

test("refuse ambiguous alignment, too few stars, mismatched images and duplicate times", () => {
  const small = starField([], undefined, [[8, 12], [49, 15]]);
  assert.throws(() => new Observation(small), /shared field stars/);
  const ambiguous = starField([], undefined, [[6, 8], [11, 12], [7, 17], [16, 19], [14, 5]]);
  // Two equally good copies of the first field in B.
  const a = ambiguous[0], b = ambiguous[1];
  b.pixels.fill(0);
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width - 18; x++) {
    const index = y * a.width + x;
    b.pixels[index] += a.pixels[index];
    b.pixels[index + 18] += a.pixels[index];
  }
  assert.throws(() => new Observation(ambiguous), /equally well/);
  const frames = starField([]);
  assert.throws(() => new Observation([frames[0], frames[0], frames[2]]), /distinct/);
  assert.throws(() => new Observation([frames[0], frames[1], {...frames[2], width: 63}]), /dimensions/);
  assert.throws(() => new Observation(frames.slice(0, 2)), /three exposures/);
});

function fits(bits, overrides = {}) {
  const cards = {SIMPLE: "T", BITPIX: bits, NAXIS: 2, NAXIS1: 32, NAXIS2: 32,
    "DATE-OBS": "'2026-12-28T23:59:58.125'", OBJECT: "'Bob''s / West field'",
    BSCALE: "2.5D+0", BZERO: 32000, ...overrides};
  const header = Object.entries(cards).map(([key, val]) => (key.padEnd(8) + "= " + val).padEnd(80)).join("");
  const bytes = Buffer.alloc(2880 * Math.ceil((2880 + 1024 * Math.abs(bits) / 8) / 2880));
  bytes.write((header + "END".padEnd(80)).padEnd(2880));
  return bytes;
}

test("decode signed and floating big-endian samples, escaped FITS text and blank values", () => {
  for (const [bits, writer, raw] of [[8, "writeUInt8", 17], [16, "writeInt16BE", -601],
    [32, "writeInt32BE", -500000], [-32, "writeFloatBE", -3.25], [-64, "writeDoubleBE", 3.125]]) {
    const bytes = fits(bits, bits > 0 ? {BLANK: 42} : {});
    bytes[writer](raw, 2880);
    bytes[writer](bits > 0 ? 42 : Infinity, 2880 + Math.abs(bits) / 8);
    const plate = read(bytes, "telescope.fit");
    assert.equal(plate.pixels[0], 32000 + 2.5 * raw);
    assert.ok(Number.isNaN(plate.pixels[1]));
    assert.equal(plate.object, "Bob's / West field");
    assert.equal(new Date(plate.time).toISOString(), "2026-12-28T23:59:58.125Z");
  }
});

test("bad dates, non-UTC times, corrupt headers, datacubes and incomplete arrays have useful diagnostics", () => {
  for (const [header, why] of [
    [{"DATE-OBS": "'2026-02-31T20:00:00'"}, /valid UTC/], [{"DATE-OBS": "'2026-12-28'"}, /including seconds/],
    [{TIMESYS: "'TAI'"}, /UTC/], [{NAXIS: 3}, /two-dimensional/],
    [{NAXIS1: 100000}, /32 and 1024/], [{BZERO: "nonsense"}, /BZERO/],
  ]) assert.throws(() => read(fits(16, header), "bad.fits"), why);
  assert.throws(() => read(fits(16).subarray(0, 3000), "cut.fit"), /truncated/);
  assert.throws(() => read(fits(16).subarray(0, 80), "header.fit"), /END card/);
  assert.throws(() => read(Buffer.alloc(2880), "wrong.fit"), /FITS image/);
  assert.throws(() => read(fits(64), "wide.fit"), /BITPIX/);
});

test("the displayed pair separates earlier and later light and raw clicks land on the registered grid", () => {
  const vm = require("node:vm");
  const fs = require("node:fs");
  const source = fs.readFileSync(require.resolve("../src/one_row_apart/third_plate_assets/eyepiece.js"), "utf8");
  const document = {createElement() {
    const sheet = {};
    sheet.getContext = () => ({
      createImageData(w, h) { return {data: new Uint8ClampedArray(w * h * 4)}; },
      putImageData(image) { sheet.rgba = image.data; },
    });
    return sheet;
  }};
  let painted;
  const context = {
    setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, fillText() {}, stroke() {},
    drawImage(sheet, x, y, w, h) { painted = {x, y, w, h}; },
  };
  const canvas = {getContext: () => context, getBoundingClientRect: () => ({width: 640, height: 400})};
  const eye = vm.runInNewContext(source + "\nnew Eyepiece(canvas)", {document, window: {devicePixelRatio: 1}, canvas});
  const run = new Observation(field("larkspur"));
  const pair = eye.colourPair(run);
  function rgb(x, y) {
    const offset = 4 * ((200 - y) * 320 + x - 1);
    return Array.from(pair.rgba.subarray(offset, offset + 3));
  }
  const early = rgb(126, 91), late = rgb(138, 97);
  assert.ok(early[0] - early[2] > 170);
  assert.ok(late[2] - late[0] > 170);
  const guide = run.views[0].sources[0];
  const fixed = rgb(Math.round(guide.x), Math.round(guide.y));
  assert.ok(Math.min(...fixed) > 180 && Math.max(...fixed) - Math.min(...fixed) < 20);

  for (const aligned of [false, true]) {
    eye.draw(run, 1, aligned, false);
    // B records the candidate at raw pixel (144, 94). Click its drawn pixel centre.
    const point = eye.pointAt(painted.x + (144 - 0.5) * painted.w / 320,
      painted.y + (200.5 - 94) * painted.h / 200);
    close(point.x, 138);
    close(point.y, 97);
  }
});
