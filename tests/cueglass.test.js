"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {parse, maxSize} = require("../src/one_row_apart/cueglass_assets/script.js");
const {Booth, webVTT, timestamp} = require("../src/one_row_apart/cueglass_assets/performance.js");

const small = "# Counter\n## The shop\n@ She whispers the cue\nTea < & > coffee.\nTwo cups.\n" +
  "| Du thé.\n| Deux tasses.\n@ Private knock\n[Knocking]\n## Outside\n@ A hand lifts\nEncore ?\n| Again?";

test("a volunteer's UTF-8 script carries private triggers, multiline captions and optional translations", () => {
  const show = parse("\uFEFF" + small.replace(/\n/g, "\r\n") + "\r\n");
  assert.equal(show.title, "Counter");
  assert.deepEqual(show.scenes, ["The shop", "Outside"]);
  assert.deepEqual(show.cues[0], {scene: 0, trigger: "She whispers the cue",
    original: "Tea < & > coffee.\nTwo cups.", translation: "Du thé.\nDeux tasses."});
  assert.equal(show.cues[1].translation, "");
  assert.equal(show.cues[2].scene, 1);
  assert.deepEqual(parse(small.replace(/\n/g, "\r")), show);
});

test("script errors locate the repair and the size limit counts UTF-8 bytes", () => {
  for (const [source, error] of [
    ["", /show title/],
    ["## Scene", /Line 1.*show title/],
    ["# Show\n# More", /Line 2.*one #/],
    ["# Show\n@ Private trigger\nHello", /Line 2.*scene heading/],
    ["# Show\n## Empty\n## Full", /Line 2.*at least one/],
    ["# Show\n## Scene\nA stray line", /Line 3.*standby cue/],
    ["# Show\n## Scene\n@", /Line 3.*Add text/],
    ["# Show\n## Scene\n@ Trigger", /Line 3.*audience line/],
    ["# Show\n## Scene\n@ Trigger\n| Bonjour", /Line 4.*original line/],
    ["# Show\n## Scene\n@ Trigger\nA\n| B\nC", /Line 6.*original lines together/],
    ["# Show\n## Scene\n@ Trigger\n1\n2\n3", /Line 6.*two lines/],
    ["# Show\n## Scene\n@ Trigger\nA\n| B\n| C\n| D", /Line 7.*two lines/],
    ["# Show\n## Scene\n@ Trigger\n" + "🪟".repeat(81), /Line 4.*80 characters/],
    ["# Show\n## Scene\n@ Trigger\nbad\u0000caption", /Line 4.*control character/],
    ["# Show\n## Scene\n" + "@ trigger\nLine\n".repeat(501), /500 cues/],
    ["# " + "é".repeat(maxSize / 2), /512 KiB/]
  ]) assert.throws(() => parse(source), error);
  assert.equal(parse("# S\n## I\n@ Lift\n" + "🪟".repeat(80)).cues.length, 1);
});

test("standby, skipping, restoring and returning to an earlier line are independent of the public feed", () => {
  const booth = new Booth(parse(small));
  assert.deepEqual(booth.output, {primary: "", secondary: ""});
  booth.step(-1);
  assert.equal(booth.standby, 0);
  booth.go();
  const first = booth.output;
  booth.arm(2);
  assert.deepEqual(booth.output, first);
  booth.toggleBlack();
  assert.equal(booth.output.primary, "");
  booth.toggleBlack();
  assert.deepEqual(booth.output, first);
  assert.equal(booth.standby, 2);
  booth.go();
  assert.equal(booth.live, 2);
  assert.equal(booth.standby, null);
  booth.go();
  booth.step(-1);
  assert.equal(booth.standby, 2);
  booth.toggleBlack();
  booth.arm(0);
  booth.go();
  assert.deepEqual(booth.output, first);
  assert.throws(() => booth.arm(-1), /running order/);
  assert.throws(() => booth.arm(3), /running order/);
  assert.equal(booth.standby, 1);
  assert.equal(booth.live, 0);
});

test("the 12-second opening-night rehearsal reproduces the distributed WebVTT track", () => {
  const html = fs.readFileSync(path.join(__dirname, "../src/one_row_apart/cueglass_assets/index.html"), "utf8");
  const script = html.match(/<textarea id="source"[^>]*>([\s\S]*?)<\/textarea>/)[1];
  let ms = 0;
  const booth = new Booth(parse(script), () => 23000 + ms);
  booth.startTake();
  ms = 1250;
  booth.go();                       // cue 01
  ms = 3000;
  booth.arm(2);                     // the house still sees 01
  ms = 4000;
  booth.go();                       // skip 02
  ms = 6500;
  booth.toggleBlack();
  ms = 7100;
  booth.arm(4);                     // standby changes in the dark
  ms = 8250;
  booth.toggleBlack();              // restore 03
  ms = 9000;
  booth.setMode("translation");      // same cue, different audience text
  ms = 10500;
  booth.go();                       // 05, French only
  ms = 12000;
  const take = booth.finishTake();
  assert.equal(take.duration, 12000);
  assert.equal(take.captions.length, 5);
  assert.equal(booth.output.primary, "");
  const expected = fs.readFileSync(path.join(__dirname, "../examples/parcel-room-rehearsal.vtt"), "utf8");
  assert.equal(webVTT(take), expected);
});

test("a take can start on air, change languages on cue, and finish without leaking private text", () => {
  let now = 7000;
  const booth = new Booth(parse(small), () => now);
  booth.setMode("original");
  booth.go();
  booth.startTake();
  now += 1500.75;
  booth.setMode("translation");
  now += 250;
  booth.go(); // A missing translation falls back to the original.
  assert.equal(booth.output.primary, "[Knocking]");
  now += 200;
  booth.setMode("original"); // Same public words, one unbroken interval.
  now += 300;
  const take = booth.finishTake();
  assert.deepEqual(take.captions, [
    {start: 0, end: 1500, text: "Tea < & > coffee.\nTwo cups."},
    {start: 1500, end: 1750, text: "Du thé.\nDeux tasses."},
    {start: 1750, end: 2250, text: "[Knocking]"}
  ]);
  const wire = webVTT(take);
  assert.match(wire, /Tea &lt; &amp; &gt; coffee\.\nTwo cups\./);
  assert.doesNotMatch(wire, /whispers|Private knock|Counter/);
  assert.equal(timestamp(100 * 3600000 + 61002), "100:01:01.002");
});

test("failed script changes preserve a running take; an earlier take survives a change of show", () => {
  let now = 4;
  const booth = new Booth(parse(small), () => now);
  booth.go();
  booth.startTake();
  const replacement = parse("# Next show\n## One\n@ An entrance\nBonsoir.");
  assert.throws(() => booth.load(replacement), /Finish this take/);
  assert.throws(() => booth.load(parse("broken")), /show title/);
  assert.throws(() => booth.startTake(), /already running/);
  assert.throws(() => booth.setMode("neither"), /Unknown/);
  now = 14;
  const first = booth.finishTake();
  booth.load(replacement);
  assert.equal(booth.live, null);
  assert.equal(booth.standby, 0);
  booth.startTake();
  now = 100;
  booth.go();
  booth.toggleBlack(); // Less than one millisecond of light.
  now += 400;
  assert.equal(webVTT(booth.finishTake()), "WEBVTT\n\n");
  assert.equal(first.title, "Counter");
  assert.equal(first.captions[0].end, 10);
  assert.throws(() => booth.finishTake(), /Start a take/);
});

test("a restore inside the same clock millisecond keeps one continuous subtitle", () => {
  let now = 0;
  const booth = new Booth(parse(small), () => now);
  booth.go();
  booth.startTake();
  now = 1400.1;
  booth.toggleBlack();
  now = 1400.9;
  booth.toggleBlack();
  now = 2000;
  const take = booth.finishTake();
  assert.equal(take.captions.length, 1);
  assert.deepEqual([take.captions[0].start, take.captions[0].end], [0, 2000]);
});
