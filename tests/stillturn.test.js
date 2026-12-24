"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const R = require("../src/one_row_apart/stillturn_assets/reel.js");
const png = require("../src/one_row_apart/stillturn_assets/apng.js");
const starter = require("../src/one_row_apart/stillturn_assets/starter.js");

test("playback counts exposures and wraps at the exact loop boundary", () => {
  const film = starter.film();
  assert.equal(film.title, "Air Mail");
  assert.equal(R.ticks(film) / film.fps, 1.5);
  assert.deepEqual(Array.from({length: 14}, (_, tick) => R.frameAtTick(film, tick)),
    [0, 0, 1, 2, 3, 4, 5, 6, 7, 7, 7, 7, 0, 0]);
  assert.equal(R.frameAtTick(film, 7.999), 6);
  assert.equal(R.frameAtTick(film, 12 * 100 + 8), 7);
  assert.equal(R.frameAtTick(R.create(), 0), -1);
});

test("an editor can hold the landing, move it, cut it and recover the untouched take", () => {
  const film = starter.film();
  const held = R.expose(film, 7, 8);
  assert.equal(R.ticks(held) / held.fps, 2);
  const moved = R.move(held, 7, 0);
  assert.equal(R.frameAtTick(moved, 7), 0);
  assert.equal(R.frameAtTick(moved, 8), 1);
  assert.equal(moved.frames[0].pixels, film.frames[7].pixels);
  assert.equal(moved.frames[0].hold, 8);
  const trimmed = R.remove(moved, 0);
  assert.deepEqual(trimmed.frames, film.frames.slice(0, -1));
  assert.equal(film.frames[7].hold, 4);
});

test("a bad batch is atomic, and the film and timing limits also apply at the edges", () => {
  const film = R.create("Cold morning", 24);
  const shot = R.frame(new Uint8ClampedArray(R.WIDTH * R.HEIGHT * 4), 24);
  assert.throws(() => R.append(film, [shot, {pixels: shot.pixels.subarray(0, 4), hold: 1}]), /complete/);
  assert.equal(film.frames.length, 0);
  const full = R.append(film, Array(R.MAX_FRAMES).fill(shot));
  assert.throws(() => R.append(full, [shot]), /72/);
  for (const value of [0, 25, 1.5, "8", NaN]) {
    assert.throws(() => R.expose(full, 0, value), /Exposure/);
    assert.throws(() => R.create("Film", value), /Frame rate/);
  }
  assert.throws(() => R.remove(full, -1), /Choose a frame/);
  assert.throws(() => R.move(full, 3, R.MAX_FRAMES), /Choose a frame/);
  assert.throws(() => R.create(" "), /title/);
  assert.deepEqual(R.remove(R.append(film, [shot]), 0), film);
});

test("portrait and landscape photos fit the set without cropping", () => {
  assert.deepEqual(R.fit(960, 640), {x: 0, y: 0, w: 480, h: 320});
  assert.deepEqual(R.fit(100, 200), {x: 160, y: 0, w: 160, h: 320});
  assert.deepEqual(R.fit(1280, 480), {x: 0, y: 70, w: 480, h: 180});
  assert.deepEqual(R.fit(1000, 1), {x: 0, y: 159, w: 480, h: 1});
  assert.throws(() => R.fit(0, 80), /dimensions/);
});

test("a single frame survives filtering, byte wrap and Unicode titles at full resolution", async () => {
  const data = new Uint8Array(R.WIDTH * R.HEIGHT * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i * 103 + Math.floor(i / 103)) & 255;
  const film = R.append(R.create("L'été · 紙", 23), [R.frame(data, 17)]);
  const bytes = await png.encode(film);
  const restored = await png.decode(bytes);
  assert.equal(restored.title, film.title);
  assert.equal(restored.fps, 23);
  assert.equal(restored.frames.length, 1);
  assert.equal(restored.frames[0].hold, 17);
  assert.deepEqual(Buffer.from(restored.frames[0].pixels), Buffer.from(data));
  await assert.rejects(png.encode(R.create()), /Add a picture/);
  const damaged = bytes.slice();
  damaged[damaged.length - 18] ^= 1;
  await assert.rejects(png.decode(damaged), /damaged/);
  await assert.rejects(png.decode(bytes.slice(0, -6)), /ended/);
  await assert.rejects(png.decode(Uint8Array.of(0, 1, 2)), /Add photos/);
});
