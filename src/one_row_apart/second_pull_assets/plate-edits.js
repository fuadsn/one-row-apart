"use strict";

const PullEdits = (() => {
  // One byte per 0.25 mm square on the working card. Zero lets the screen
  // through. The four painted values are one plus the two plate bits.
  const brushes = Object.freeze({screen: 0, paper: 1, first: 2, second: 3, both: 4});

  function validate(layer, length) {
    if (!(layer instanceof Uint8Array) || layer.length !== length || layer.some(value => value > brushes.both)) {
      throw new Error("The edition has an invalid plate edit layer.");
    }
    return layer;
  }

  // The pointer visits mark centres on the chosen screen. Fill the whole
  // footprint of each touched mark, including on coarse stipple. A capsule
  // between consecutive samples gives a continuous, round-ended stroke.
  function paint(layer, grid, from, to, diameter, brush, area = {x: 0, y: 0, width: grid.width, height: grid.height}) {
    const value = brushes[brush];
    if (!Object.hasOwn(brushes, brush) || !Number.isFinite(diameter) || diameter <= 0) {
      throw new Error("Choose a plate brush and a positive diameter in millimetres.");
    }
    const radius = diameter / (2 * grid.grain);
    const step = grid.grain * 4, stride = grid.width * step;
    const [ax, ay] = from, [bx, by] = to;
    const dx = bx - ax, dy = by - ay, length2 = dx * dx + dy * dy;
    const left = Math.max(area.x, Math.ceil(Math.min(ax, bx) - radius));
    const right = Math.min(area.x + area.width - 1, Math.floor(Math.max(ax, bx) + radius));
    const top = Math.max(area.y, Math.ceil(Math.min(ay, by) - radius));
    const bottom = Math.min(area.y + area.height - 1, Math.floor(Math.max(ay, by) + radius));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const t = length2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length2)) : 0;
        if ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 > radius * radius) continue;
        const start = y * step * stride + x * step;
        for (let row = 0; row < step; row++) {
          const pos = start + row * stride;
          layer.fill(value, pos, pos + step);
        }
      }
    }
  }

  function apply(base, layer) {
    if (!layer) return base;
    const {width, height, grain} = base;
    const cells = base.cells.slice(), counts = base.counts.slice();
    const step = grain * 4, stride = width * step;
    // When the grain changes, read the edit at the centre of each new mark.
    const centre = Math.floor(step / 2);
    for (let y = 0; y < height; y++) {
      let p = (y * step + centre) * stride + centre;
      for (let x = 0; x < width; x++, p += step) {
        const value = layer[p];
        if (!value) continue;
        const i = y * width + x;
        counts[cells[i]]--;
        cells[i] = value - 1;
        counts[cells[i]]++;
      }
    }
    return {...base, cells, counts};
  }

  return {brushes, validate, paint, apply};
})();
if (typeof module !== "undefined" && module.exports) module.exports = PullEdits;
