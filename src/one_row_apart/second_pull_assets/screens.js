"use strict";

const PullScreens = (() => {
  const choices = [
    {id: "stipple", letter: "A", name: "Stipple"},
    {id: "round-fine", letter: "B", name: "Fine round-dot", pitch: 2},
    {id: "round-coarse", letter: "C", name: "Coarse round-dot", pitch: 4},
  ];
  const cropWidth = 40, cropHeight = 30; // millimetres on the trimmed card

  function choice(id) {
    const found = choices.find(screen => screen.id === id);
    if (!found) throw new Error("Choose stipple, round-fine or round-coarse for the card screen.");
    return found;
  }

  function spacing(screen, grain) {
    return screen.pitch ? screen.pitch + " mm pitch" : grain + " mm marks";
  }

  function crop(job, position = job.crop) {
    const maxX = job.width / 4 - cropWidth, maxY = job.height / 4 - cropHeight;
    if (position === undefined) return {x: Math.round(maxX / 2), y: Math.round(maxY / 2)};
    const {x, y} = position || {};
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > maxX || y < 0 || y > maxY) {
      throw new Error(`Place the crop in whole millimetres, 0 to ${maxX} from the left and 0 to ${maxY} from the top.`);
    }
    return {x, y};
  }

  // Collect the fine separation's ink into growing discs, one screen cell at
  // a time. Each plate keeps its ink count, even at trim and transparent edges.
  function roundDots(base, pixels, pitch) {
    const {width, height, grain, tones} = base;
    const side = pitch / grain;
    const order = [];
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const radius2 = (x + 0.5 - side / 2) ** 2 + (y + 0.5 - side / 2) ** 2;
        order.push({x, y, radius2});
      }
    }
    order.sort((a, b) => a.radius2 - b.radius2);
    const cells = new Uint8Array(base.cells.length);
    for (const mask of [1, 2]) {
      // Stagger the two lattices by a quarter pitch in both axes. Their
      // origins are fixed to the card, including cells clipped at the trim.
      const phase = mask === 1 ? 0 : side / 4;
      for (let top = -phase; top < height; top += side) {
        for (let left = -phase; left < width; left += side) {
          let hits = 0;
          for (let y = Math.max(0, top); y < Math.min(height, top + side); y++) {
            for (let x = Math.max(0, left); x < Math.min(width, left + side); x++) {
              if (base.cells[y * width + x] & mask) hits++;
            }
          }
          for (const point of order) {
            if (!hits) break;
            const x = left + point.x, y = top + point.y;
            if (x < 0 || y < 0 || x >= width || y >= height) continue;
            const i = y * width + x;
            if (!pixels[i * 4 + 3]) continue;
            cells[i] |= mask;
            hits--;
          }
        }
      }
    }
    const counts = [0, 0, 0, 0];
    for (const state of cells) counts[state]++;
    return {width, height, grain, tones, cells, counts};
  }

  function cut(run, {x, y}) {
    const width = cropWidth / run.grain, height = cropHeight / run.grain;
    const left = x / run.grain, top = y / run.grain;
    const cells = new Uint8Array(width * height);
    for (let row = 0; row < height; row++) {
      const start = (top + row) * run.width + left;
      cells.set(run.cells.subarray(start, start + width), row * width);
    }
    return {width, height, cells, grain: run.grain, tones: run.tones};
  }

  return {choices, choice, spacing, cropWidth, cropHeight, crop, roundDots, cut};
})();
if (typeof module !== "undefined" && module.exports) module.exports = PullScreens;
