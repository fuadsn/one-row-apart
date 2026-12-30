"use strict";

const PullTraps = (edits => {
  const pickRadiusMm = 2;
  const distanceToSpan = (n, low, high) => Math.max(low - n, 0, n - high);

  // Edges live between marks on the aligned plates. Follow one continuous
  // interface, stopping at paper, overprint or an ambiguous four-way crossing.
  function findSeam(run, xMm, yMm) {
    const {width, height, grain, cells} = run;
    if (![xMm, yMm].every(Number.isFinite) || xMm < 0 || yMm < 0 || xMm > width * grain || yMm > height * grain) {
      throw new Error("Place the seam on the card, in millimetres from the left and top.");
    }
    function edge(x, y, vertical) {
      if (x < 0 || x >= width || y < 0 || y >= height || (vertical ? x === 0 : y === 0)) return null;
      const b = y * width + x, a = b - (vertical ? 1 : width);
      if (!(cells[a] === 1 && cells[b] === 2 || cells[a] === 2 && cells[b] === 1)) return null;
      return {x, y, vertical, first: cells[a] === 1 ? a : b, second: cells[a] === 2 ? a : b};
    }
    const px = xMm / grain, py = yMm / grain, reach = pickRadiusMm / grain;
    let seed, nearest = Infinity;
    for (let y = Math.max(0, Math.ceil(py - reach - 1)); y <= Math.min(height - 1, py + reach); y++) {
      for (let x = Math.max(0, Math.ceil(px - reach - 1)); x <= Math.min(width - 1, px + reach); x++) {
        for (const vertical of [true, false]) {
          const dx = distanceToSpan(px, x, vertical ? x : x + 1);
          const dy = distanceToSpan(py, y, vertical ? y + 1 : y);
          const d = dx * dx + dy * dy;
          if (d > reach * reach || d >= nearest) continue;
          const candidate = edge(x, y, vertical);
          if (candidate) { seed = candidate; nearest = d; }
        }
      }
    }
    if (!seed) throw new Error("No seam within " + pickRadiusMm + " mm. Pick an edge where ink 1 alone meets ink 2 alone.");

    const seam = [], seen = new Set(), pending = [seed];
    while (pending.length) {
      const current = pending.pop();
      const {x, y, vertical} = current;
      const key = 2 * (y * width + x) + Number(vertical);
      if (seen.has(key)) continue;
      seen.add(key);
      seam.push(current);
      for (const [u, v] of [[x, y], [vertical ? x : x + 1, vertical ? y + 1 : y]]) {
        const atCorner = [edge(u, v, true), edge(u, v - 1, true), edge(u, v, false), edge(u - 1, v, false)].filter(Boolean);
        if (atCorner.length === 2) {
          const next = atCorner.find(e => e.x !== x || e.y !== y || e.vertical !== vertical);
          pending.push(next);
        }
      }
    }
    return seam;
  }

  function spread(run, seam, ink, widthMm) {
    const {width, height, grain, cells} = run;
    const radius = widthMm / grain;
    if (ink !== 1 && ink !== 2) throw new Error("Choose plate 1 or plate 2 to spread.");
    if (!Number.isInteger(radius) || radius < 1 || radius > Math.max(width, height)) {
      throw new Error("Use a trap width in whole " + grain + " mm marks, up to " + Math.max(width, height) * grain + " mm.");
    }
    // Union the round-ended bands around the selected edges. Count interval
    // starts and ends so a long or folded seam doesn't repaint the same band.
    const stride = width + 1, spans = new Int32Array(stride * height);
    for (const {x, y, vertical} of seam) {
      const endX = vertical ? x : x + 1, endY = vertical ? y + 1 : y;
      const top = Math.max(0, Math.ceil(y - radius - 0.5));
      const bottom = Math.min(height - 1, Math.floor(endY + radius - 0.5));
      for (let row = top; row <= bottom; row++) {
        const dy = distanceToSpan(row + 0.5, y, endY);
        const reach = Math.sqrt(radius * radius - dy * dy);
        const left = Math.max(0, Math.ceil(x - reach - 0.5));
        const right = Math.min(width - 1, Math.floor(endX + reach - 0.5));
        spans[row * stride + left]++;
        spans[row * stride + right + 1]--;
      }
    }
    const available = new Uint8Array(cells.length);
    const receivingInk = 3 ^ ink;
    for (let y = 0; y < height; y++) {
      let covered = 0;
      for (let x = 0; x < width; x++) {
        covered += spans[y * stride + x];
        const i = y * width + x;
        if (covered && cells[i] === receivingInk) available[i] = 1;
      }
    }
    // Grow only through receiving ink touching this seam. A nearby island
    // inside the same distance band stays untouched across a sliver of paper.
    const marks = [];
    function take(i) {
      if (available[i]) { available[i] = 0; marks.push(i); }
    }
    for (const e of seam) take(ink === 1 ? e.second : e.first);
    for (let n = 0; n < marks.length; n++) {
      const i = marks[n], x = i % width;
      if (x > 0) take(i - 1);
      if (x + 1 < width) take(i + 1);
      if (i >= width) take(i - width);
      if (i + width < cells.length) take(i + width);
    }
    return marks;
  }

  function plan(run, layer, {x, y, ink, width}) {
    const seam = findSeam(run, x, y);
    const marks = spread(run, seam, ink, width);
    return {seam, count: marks.length, layer: edits.addTrap(layer, run, marks, ink)};
  }

  return {plan};
})(typeof module !== "undefined" && module.exports ? require("./plate-edits.js") : PullEdits);
if (typeof module !== "undefined" && module.exports) module.exports = PullTraps;
