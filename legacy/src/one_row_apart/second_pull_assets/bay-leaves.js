"use strict";

// A cut-paper bay sprig over a Madder sun. Each leaf runs from its stem
// to its tip in millimetres, with a curved rib and four pairs of cut veins.
const BayLeaves = ((edition, plates, orangeSlice, sheet, runs, missingIndigo, acceptedPull) => {
  const leaves = [
    [40, 76, 22, 39, 8, -3], [46, 71, 83, 85, 8, 2.5],
    [56, 64, 45, 22, 9, -2], [67, 57, 110, 67, 9, 3],
    [82, 45, 76, 10, 7.5, -2], [90, 40, 131, 44, 8, 2],
    [103, 34, 128, 14, 6, -1.5],
  ];
  const stems = [[22, 87], [40, 76], [56, 64], [67, 57], [82, 45], [90, 40], [103, 34], [116, 24]];

  function open() {
    const settings = {...orangeSlice.settings, grain: 0.25};
    const width = 600, height = 400;
    const cells = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (Math.hypot((x + 0.5) / 4 - 83, (y + 0.5) / 4 - 48) < 31) cells[y * width + x] = 1;
      }
    }
    // Visit only the bounding box of each cut. The two plates meet in
    // overprint wherever the sprig crosses the edge of the sun.
    function cut(ax, ay, bx, by, radius, inside) {
      const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy);
      const left = Math.max(0, Math.floor((Math.min(ax, bx) - radius) * 4));
      const right = Math.min(width, Math.ceil((Math.max(ax, bx) + radius) * 4));
      const top = Math.max(0, Math.floor((Math.min(ay, by) - radius) * 4));
      const bottom = Math.min(height, Math.ceil((Math.max(ay, by) + radius) * 4));
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const u = (x + 0.5) / 4 - ax, v = (y + 0.5) / 4 - ay;
          const t = (u * dx + v * dy) / (length * length);
          if (t >= 0 && t <= 1 && inside(t, (v * dx - u * dy) / length)) cells[y * width + x] |= 2;
        }
      }
    }
    stems.slice(1).forEach((end, i) => {
      cut(...stems[i], ...end, 1, (t, across) => Math.abs(across) < 0.94 - 0.086 * (i + t));
    });
    for (const [ax, ay, bx, by, half, bend] of leaves) {
      cut(ax, ay, bx, by, half + Math.abs(bend) + 1, (t, across) => {
        const arc = Math.sin(Math.PI * t), side = Math.abs(across - bend * arc);
        const edge = half * arc * (1.15 - 0.3 * t);
        if (side >= edge || t > 0.06 && t < 0.94 && side < 0.32) return false;
        const rib = t - 0.24 * side / half;
        return side > edge * 0.85 || ![0.17, 0.35, 0.53, 0.71].some(root => Math.abs(rib - root) < 0.012);
      });
    }
    const pixels = new Uint8ClampedArray(width * height * 4);
    const tones = plates.palette(settings).map(rgb => [...rgb, 255]);
    cells.forEach((state, i) => pixels.set(tones[state], i * 4));
    return edition.fromPixels({title: "Bay Leaves", width, height, settings}, pixels);
  }

  async function sampleSheet() {
    const oranges = sheet.front(await edition.decode(orangeSlice)), leaves = sheet.front(open());
    oranges.back = {credit: "Oranges", lines: 4, motif: "orange"};
    leaves.back = {credit: "Leaves", lines: 3, motif: "leaf"};
    return {layout: sheet.defaults, fronts: [oranges, leaves], pass: sheet.defaultPass};
  }
  async function sampleAtBack() {
    const run = await runs.create(await sampleSheet(), 20);
    for (const pass of ["front-1", "front-2"]) run.ticket = runs.record(run.ticket, {pass, good: 20, spoiled: 0});
    return run;
  }
  async function trimSample() {
    const pair = await sampleSheet();
    return {...pair, layout: {...pair.layout, margins: {top: 14, right: 8, bottom: 6, left: 16}}};
  }
  async function sampleRun() {
    const run = await sampleAtBack();
    run.ticket = runs.record(run.ticket, {pass: "back", good: 18, spoiled: 2, note: "Two backs smeared. Pull two fresh sheets of Oat cover."});
    return run;
  }
  async function inspectionRun() {
    const run = await sampleAtBack();
    run.ticket = runs.record(run.ticket, {pass: "back", good: 19, spoiled: 0});
    run.ticket = runs.attach(run.ticket, missingIndigo);
    return run;
  }
  async function finishedRun() {
    const run = await sampleAtBack();
    run.ticket = runs.record(run.ticket, {pass: "back", good: 19, spoiled: 0, note: "Keep the last sheet for the other shop."});
    run.ticket = runs.attach(run.ticket, acceptedPull);
    run.ticket = runs.decide(run, [true, true]);
    return run;
  }
  const blueFlax = {format: "second-pull-recipe", version: 1, firstInk: "Madder", secondInk: "Indigo",
    stockName: "Blue flax", colours: {stock: "#ccdfe2", first: "#ae6463", second: "#48697c", both: "#523e56"}};
  return {open, sampleSheet, trimSample, sampleRun, inspectionRun, finishedRun, blueFlax};
})(typeof module !== "undefined" && module.exports ? require("./edition.js") : PullEdition,
   typeof module !== "undefined" && module.exports ? require("./separation.js") : SpotPlates,
   typeof module !== "undefined" && module.exports ? require("./orange-slice.js") : OrangeSlice,
   typeof module !== "undefined" && module.exports ? require("./press-sheet.js") : PullSheet,
   typeof module !== "undefined" && module.exports ? require("./press-run.js") : PullRun,
   typeof module !== "undefined" && module.exports ? require("./missing-indigo.js") : MissingIndigo,
   typeof module !== "undefined" && module.exports ? require("./accepted-pull.js") : AcceptedPull);
if (typeof module !== "undefined" && module.exports) module.exports = BayLeaves;
