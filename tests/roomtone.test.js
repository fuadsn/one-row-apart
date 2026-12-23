"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const audio = require("../src/one_row_apart/roomtone_assets/audio.js");
const project = require("../src/one_row_apart/roomtone_assets/project.js");
const demo = require("../src/one_row_apart/roomtone_assets/demo.js");

function chunk(id, payload) {
  const block = Buffer.alloc(8 + payload.length + payload.length % 2);
  block.write(id);
  block.writeUInt32LE(payload.length, 4);
  payload.copy(block, 8);
  return block;
}

function recording(values, {bits = 16, channels = 1, rate = 48000, extensible = false} = {}) {
  const width = bits / 8;
  const fmt = Buffer.alloc(extensible ? 40 : 16);
  fmt.writeUInt16LE(extensible ? 0xfffe : 1);
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(rate, 4);
  fmt.writeUInt32LE(rate * channels * width, 8);
  fmt.writeUInt16LE(width * channels, 12);
  fmt.writeUInt16LE(bits, 14);
  if (extensible) {
    fmt.writeUInt16LE(22, 16);
    fmt.writeUInt16LE(bits, 18);
    Buffer.from("0100000000001000800000aa00389b71", "hex").copy(fmt, 24);
  }
  const samples = Buffer.alloc(width * values.length);
  values.forEach((value, i) => {
    if (bits === 8) samples.writeUInt8(value, i);
    else samples.writeIntLE(value, width * i, width);
  });
  return chunk("RIFF", Buffer.concat([Buffer.from("WAVE"), chunk("fmt ", fmt),
    chunk("JUNK", Buffer.from("abc")), chunk("data", samples)]));
}

function tape(name, values) {
  return {name, pcm: Int16Array.from(values)};
}

test("read real RIFF chunks and the signed limits of recorder PCM formats", () => {
  const cases = [
    [8, [0, 128, 255], [-32768, 0, 32512]],
    [16, [-32768, -1, 32767], [-32768, -1, 32767]],
    [24, [-8388608, -256, 8388607], [-32768, -1, 32767]],
    [32, [-2147483648, -65536, 2147483647], [-32768, -1, 32767]],
  ];
  for (const [bits, values, expected] of cases) {
    const bytes = recording(values, {bits, extensible: bits > 16});
    assert.deepEqual([...audio.readWave(bytes)], expected);
  }
  const slice = Buffer.concat([Buffer.alloc(5), recording([-9, 11])]).subarray(5);
  assert.deepEqual([...audio.readWave(slice)], [-9, 11]);
});

test("fold stereo into mono and put different recorders on the same clock", () => {
  const interview = recording([1000, -3000, 3000, 7000], {channels: 2, rate: 24000});
  assert.deepEqual([...audio.readWave(interview)], [-1000, 2000, 5000, 5000]);
  const fast = recording([2000, -2000, 8000, 4000], {rate: 96000});
  assert.deepEqual([...audio.readWave(fast)], [0, 6000]);
  assert.throws(() => audio.readWave(interview, 3), /ten minutes/);
});

test("reject incomplete recordings, compressed audio and partial stereo frames", () => {
  assert.throws(() => audio.readWave(Buffer.from("ID3\0music")), /PCM WAV/);
  const valid = recording([1, 2]);
  assert.throws(() => audio.readWave(valid.subarray(0, valid.length - 1)), /incomplete/);
  const floating = Buffer.from(valid);
  floating.writeUInt16LE(3, 20);
  assert.throws(() => audio.readWave(floating), /integer PCM/);
  assert.throws(() => audio.readWave(recording([1, 2, 3], {channels: 2})), /sample data/);
  assert.throws(() => audio.readWave(recording([])), /empty/);
});

test("crossfades shorten the master and never consume both sides of a short cut", () => {
  const sources = [tape("Long", Array(8).fill(900)), tape("Short", Array(6).fill(0))];
  const cuts = [{source: 0, start: 0, end: 8}, {source: 1, start: 0, end: 6}, {source: 0, start: 0, end: 8}];
  const piece = project.revise(project.empty(), {sources, cuts, fadeMs: 2000});
  const {clips, frames} = project.sequence(piece);
  assert.deepEqual(clips.map(c => [c.at, c.overlap]), [[0, 0], [5, 3], [8, 3]]);
  assert.equal(frames, 16);
  assert.deepEqual([...project.mix(piece)], [900,900,900,900,900, 900,450,0, 0,450,900, 900,900,900,900,900]);
  const tiny = project.revise(piece, {cuts: [{source: 0, start: 0, end: 2}, {source: 1, start: 0, end: 2}]});
  assert.deepEqual([...project.mix(tiny)], [900, 450, 0]);
  assert.equal(project.sequence(project.revise(piece, {fadeMs: 0})).frames, 22);
});

test("the bed loops on program time and peak protection scales the whole mix", () => {
  const sources = [tape("Voice", [30000, 15000, -30000, 0]), tape("Wind", [10000, -20000])];
  const cuts = [{source: 0, start: 0, end: 4}];
  const piece = project.revise(project.empty(), {sources, cuts, bed: 1, bedLevel: 50});
  assert.deepEqual([...project.mix(piece)], [35000, 5000, -25000, -10000].map(n => Math.round(n * 32767 / 35000)));
  assert.deepEqual(project.mix(project.revise(piece, {bedLevel: 0})), sources[0].pcm);
  const full = tape("Full range", [-32768, 32767]);
  const dry = project.revise(project.empty(), {sources: [full], cuts: [{source: 0, start: 0, end: 2}]});
  assert.deepEqual(project.mix(dry), full.pcm);
});

test("invalid edits preserve source material and the current playable cut", () => {
  const sources = [tape("Voices", [1, 2, 3, 4])];
  const cuts = [{source: 0, start: 1, end: 3}];
  const piece = project.revise(project.empty(), {sources, cuts});
  for (const bad of [
    {cuts: [{source: 1, start: 0, end: 1}]}, {cuts: [{source: 0, start: 2, end: 2}]},
    {cuts: [{source: 0, start: 0.2, end: 3}]}, {cuts: [{source: 0, start: 1, end: 5}]},
    {bed: -1}, {bedLevel: 101}, {fadeMs: -1}, {title: "   "},
  ]) assert.throws(() => project.revise(piece, bad));
  assert.deepEqual([...project.mix(piece)], [2, 3]);
  assert.deepEqual([...piece.sources[0].pcm], [1, 2, 3, 4]);
  const long = {name: "Loop", pcm: new Int16Array(2 * audio.RATE)};
  assert.throws(() => project.revise(piece, {sources: [long],
    cuts: Array(151).fill({source: 0, start: 0, end: long.pcm.length})}), /five minutes/);
  assert.throws(() => project.mix(project.empty()), /Add a cut/);
});

test("the starter master survives a portable handoff and a new running order changes the sound", () => {
  const first = demo();
  const master = audio.wave(project.mix(first));
  assert.equal(master.length, 44 + 272880 * 2);
  assert.ok(audio.readWave(master).some(value => Math.abs(value) > 6000));
  const second = project.unpack(project.pack(first));
  assert.deepEqual(second, first);
  assert.deepEqual(audio.wave(project.mix(second)), master);
  const reordered = project.revise(second, {cuts: [second.cuts[1], second.cuts[0], second.cuts[2]]});
  assert.equal(project.sequence(reordered).frames, 272880);
  assert.notDeepEqual(project.mix(reordered).subarray(0, 20000), project.mix(first).subarray(0, 20000));
  assert.deepEqual(audio.wave(project.mix(first)), master);
});

test("a handoff preserves unused tapes, ambiguous names, Unicode and exact cut boundaries", () => {
  const sources = [tape("Témoignage", [20, 0]), tape("Témoignage", [-20, 10, 15])];
  const piece = project.revise(project.empty("渡し船"), {sources, cuts: [{source: 1, start: 1, end: 3}]});
  const bytes = project.pack(piece);
  const restored = project.unpack(Buffer.concat([Buffer.alloc(3), bytes]).subarray(3));
  bytes.fill(0);
  assert.deepEqual(restored, piece);
  assert.deepEqual([...project.mix(restored)], [10, 15]);
  assert.deepEqual(project.unpack(project.pack(project.empty())), project.empty());
});

test("damaged and future project files cannot turn missing audio or dangling cuts into a master", () => {
  const piece = project.revise(project.empty("Q"), {
    sources: [tape("A", [8, 10, 12])], cuts: [{source: 0, start: 1, end: 3}],
  });
  const good = Buffer.from(project.pack(piece));
  const future = Buffer.from(good);
  future.write("ROOMTONE/2");
  const badCut = Buffer.from(good);
  badCut.write('"end":9', good.indexOf('"end":3'));
  assert.throws(() => project.unpack(future), /version 1/);
  assert.throws(() => project.unpack(badCut), /out point/);
  assert.throws(() => project.unpack(good.subarray(0, good.length - 1)), /incomplete/);
  assert.throws(() => project.unpack(Buffer.concat([good, Buffer.alloc(2)])), /Unexpected data/);
});
