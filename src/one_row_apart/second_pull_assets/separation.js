"use strict";

const SpotPlates = ((screens, edits) => {
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

  function palette({first, second, stock, recipe}) {
    if (recipe) return ["stock", "first", "second", "both"].map(key => rgb(recipe.colours[key]));
    const paper = rgb(stock);
    const a = rgb(first);
    const b = rgb(second);
    // The swatches represent ink on white. Each layer transmits a fraction of
    // the light from the sheet underneath, including where the two marks overlap.
    return [paper, paper.map((v, i) => Math.round(v * a[i] / 255)),
      paper.map((v, i) => Math.round(v * b[i] / 255)),
      paper.map((v, i) => Math.round(v * a[i] * b[i] / (255 * 255)))];
  }

  function colourDistance(sample, tone, offset = 0) {
    const r = sample[offset] - tone[0], g = sample[offset + 1] - tone[1], b = sample[offset + 2] - tone[2];
    return 3 * r * r + 5 * g * g + 2 * b * b;
  }

  function nearest(sample, tones) {
    let best = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < tones.length; i++) {
      const distance = colourDistance(sample, tones[i]);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    }
    return best;
  }

  function stipple(job, grain) {
    const step = grain * 4;
    const width = job.width / step;
    const height = job.height / step;
    const tones = palette(job.settings);
    // A measured overprint can reflect more of a channel than either single ink.
    const floor = [0, 1, 2].map(k => Math.min(...tones.map(t => t[k])));
    const ceiling = [0, 1, 2].map(k => Math.max(...tones.map(t => t[k])));
    const paper = tones[0];
    const cells = new Uint8Array(width * height);
    const counts = [0, 0, 0, 0];
    const sample = new Float64Array(3);
    // The extra cell at each end catches errors that leave the printed area.
    let row = new Float64Array((width + 2) * 3);
    let below = new Float64Array(row.length);
    for (let y = 0; y < height; y++) {
      const direction = y % 2 ? -1 : 1;
      const start = direction === 1 ? 0 : width - 1;
      for (let x = start; x >= 0 && x < width; x += direction) {
        sample.fill(0);
        let opacity = 0;
        for (let dy = 0; dy < step; dy++) {
          let p = ((y * step + dy) * job.width + x * step) * 4;
          for (let dx = 0; dx < step; dx++, p += 4) {
            const alpha = job.pixels[p + 3] / 255;
            opacity += alpha;
            for (let k = 0; k < 3; k++) sample[k] += alpha * job.pixels[p + k];
          }
        }
        if (!opacity) {
          counts[0]++;
          continue;
        }
        const area = step * step;
        const i = (x + 1) * 3;
        for (let k = 0; k < 3; k++) {
          const target = (sample[k] + (area - opacity) * paper[k]) / area;
          sample[k] = Math.min(ceiling[k], Math.max(floor[k], target + row[i + k]));
        }
        const state = nearest(sample, tones);
        cells[y * width + x] = state;
        counts[state]++;
        for (let k = 0; k < 3; k++) {
          // Serpentine Floyd-Steinberg diffusion across the four printable colours.
          const error = (sample[k] - tones[state][k]) / 16;
          row[i + direction * 3 + k] += 7 * error;
          below[i - direction * 3 + k] += 3 * error;
          below[i + k] += 5 * error;
          below[i + direction * 3 + k] += error;
        }
      }
      [row, below] = [below, row];
      below.fill(0);
    }
    return {width, height, grain, tones, cells, counts};
  }

  // Moving the proof crop only slices these masks. Keep diffusion history
  // and dot phase from the whole card, and share one fine pass across screens.
  function screenBases(job) {
    const runs = new Map();
    function stippleAt(grain) {
      if (!runs.has(grain)) runs.set(grain, stipple(job, grain));
      return runs.get(grain);
    }
    return (id = job.settings.screen ?? "stipple") => {
      const {pitch} = screens.choice(id);
      if (!pitch) return stippleAt(job.settings.grain);
      if (!runs.has(id)) runs.set(id, screens.roundDots(stippleAt(0.25), job.pixels, pitch));
      return runs.get(id);
    };
  }

  function screensFor(job, bases = screenBases(job)) {
    const runs = new Map();
    return (id = job.settings.screen ?? "stipple") => {
      if (!runs.has(id)) runs.set(id, edits.apply(bases(id), job.edits));
      return runs.get(id);
    };
  }

  function separate(job) {
    return screensFor(job)();
  }

  function trials(job, runFor = screensFor(job)) {
    const position = screens.crop(job);
    return screens.choices.map(screen => ({screen, run: screens.cut(runFor(screen.id), position)}));
  }

  function stateAt({width, height, cells}, x, y, dx = 0, dy = 0) {
    const first = cells[Math.floor(y) * width + Math.floor(x)] & 1;
    const sx = Math.floor(x - dx), sy = Math.floor(y - dy);
    const second = sx >= 0 && sx < width && sy >= 0 && sy < height ? cells[sy * width + sx] & 2 : 0;
    return first | second;
  }

  function proof(run, view = "proof", dx = 0, dy = 0, samplesPerMark = 1, area) {
    const {width, height, cells, tones} = run;
    const left = area?.x ?? 0, top = area?.y ?? 0;
    const columns = (area?.width ?? width) * samplesPerMark;
    const rows = (area?.height ?? height) * samplesPerMark;
    const pixels = new Uint8ClampedArray(columns * rows * 4);
    for (let y = 0; y < rows; y++) {
      const row = (top + Math.floor(y / samplesPerMark)) * width + left;
      const cy = top + (y + 0.5) / samplesPerMark;
      for (let x = 0; x < columns; x++) {
        const i = row + Math.floor(x / samplesPerMark);
        const p = (y * columns + x) * 4;
        if (view === "first" || view === "second") {
          const mask = view === "first" ? 1 : 2;
          pixels.fill(cells[i] & mask ? 0 : 255, p, p + 3);
        } else {
          pixels.set(tones[stateAt(run, left + (x + 0.5) / samplesPerMark, cy, dx, dy)], p);
        }
        pixels[p + 3] = 255;
      }
    }
    return pixels;
  }

  function measuredProof(run, shift, area) {
    // Sample the actual masks at 12 pixels/mm, so a press move can split a mark.
    const samples = 12 * run.grain;
    return {width: (area?.width ?? run.width) * samples, height: (area?.height ?? run.height) * samples,
      pixels: proof(run, "proof", shift.x / run.grain, shift.y / run.grain, samples, area)};
  }

  function pack(run, mask) {
    const stride = Math.ceil(run.width / 8);
    const bytes = new Uint8Array(stride * run.height).fill(255);
    for (let y = 0; y < run.height; y++) {
      for (let x = 0; x < run.width; x++) {
        if (run.cells[y * run.width + x] & mask) {
          bytes[y * stride + (x >> 3)] &= ~(0x80 >> (x % 8));
        }
      }
    }
    return bytes;
  }

  return {palette, colourDistance, separate, screenBases, screensFor, trials, stateAt, proof, measuredProof, pack};
})(typeof module !== "undefined" && module.exports ? require("./screens.js") : PullScreens,
   typeof module !== "undefined" && module.exports ? require("./plate-edits.js") : PullEdits);
if (typeof module !== "undefined" && module.exports) module.exports = SpotPlates;
