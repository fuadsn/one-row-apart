"use strict";

const PullInspection = ((sheets, masters, edition, plates) => {
  const MAX_PIXELS = 4_000_000, DATA_LIMIT = 22 * 1024 * 1024;
  const corners = ["Upper left", "Upper right", "Lower right", "Lower left"];
  const colours = {missing: [202, 58, 32], extra: [0, 103, 132], mixed: [110, 59, 139], unread: [224, 162, 43]};
  const unread = 4; // Outside the four distinguishable paper and ink states.

  function check(pull) {
    if (!pull || typeof pull.name !== "string" || !pull.name.trim() || pull.name.length > 160 ||
        /[\x00-\x1f\x7f]/.test(pull.name)) throw new Error("Give the production scan a readable file name.");
    const {width, height, rgbaDeflate, crosses} = pull;
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 8192) || width * height > MAX_PIXELS ||
        typeof rgbaDeflate !== "string" || !rgbaDeflate.length || rgbaDeflate.length > DATA_LIMIT) {
      throw new Error("The run needs a readable production scan of at most 4 megapixels.");
    }
    if (!Array.isArray(crosses) || crosses.length !== 4 || !crosses.every(point => point === null ||
        Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
        point[0] >= 0 && point[0] < width && point[1] >= 0 && point[1] < height)) {
      throw new Error("Place the four registration cross centres inside the scan.");
    }
  }

  function pixels(pull) {
    check(pull);
    return edition.unpackPixels(pull.rgbaDeflate, pull.width * pull.height * 4, "production scan", DATA_LIMIT);
  }

  function alignment(sheet, pull) {
    check(pull);
    const points = pull.crosses;
    if (points.includes(null)) throw new Error("Mark all four outer crosses on the front face.");
    const {slots} = sheets.plan(sheet.layout), [top, bottom] = slots, inset = masters.cross.fromTrim;
    const frame = {x: top.x - inset, y: top.y - inset, width: top.width + 2 * inset,
      height: bottom.y + bottom.height - top.y + 2 * inset};
    const grain = Math.min(...sheet.fronts.map(front => front.run.grain));
    for (let i = 0; i < 4; i++) {
      const [x, y] = points[i], [nx, ny] = points[(i + 1) % 4], [px, py] = points[(i + 3) % 4];
      const area = (nx - x) * (py - y) - (ny - y) * (px - x);
      if (area <= 0) throw new Error("Follow the crosses clockwise from the upper left of the printed front.");
      // Project the local scan scale perpendicular to each edge. A collapsed
      // quadrilateral or a thumbnail cannot resolve the smallest approved mark.
      const across = i % 2 ? frame.height : frame.width, down = i % 2 ? frame.width : frame.height;
      const scale = Math.min(area / Math.hypot(px - x, py - y) / across, area / Math.hypot(nx - x, ny - y) / down);
      if (scale * grain < 0.99) throw new Error("Check the cross positions or use a larger scan to resolve the printed marks.");
    }
    return {slots, frame};
  }

  function compare(sheet, pull, rgba) {
    const {slots, frame} = alignment(sheet, pull);
    if (rgba.length !== pull.width * pull.height * 4) throw new Error("The production scan is incomplete.");
    const tones = sheet.fronts[0].run.tones;
    // Allow variation up to halfway to the nearest other dried patch.
    // Indistinguishable patches and colours between the bands need a human reading.
    const bands = tones.map((tone, i) => Math.min(...tones.filter((_, j) => j !== i)
      .map(other => plates.colourDistance(tone, other))) / 4);
    const [tl, tr, br, bl] = pull.crosses;
    return sheet.fronts.map(({run}, index) => {
      const slot = slots[index], {width, height, cells} = run;
      const scan = new Uint8ClampedArray(cells.length * 4), observed = new Uint8Array(cells.length);
      const inks = [{missing: 0, extra: 0}, {missing: 0, extra: 0}];
      let unknown = 0, different = 0;
      for (let y = 0; y < height; y++) {
        // Interpolate the left and right cross positions at this master row,
        // then sample the scan at the centre of each actual printed mark.
        const v = (slot.y + (y + 0.5) * slot.height / height - frame.y) / frame.height;
        const left = [tl[0] + v * (bl[0] - tl[0]), tl[1] + v * (bl[1] - tl[1])];
        const right = [tr[0] + v * (br[0] - tr[0]), tr[1] + v * (br[1] - tr[1])];
        for (let x = 0; x < width; x++) {
          const u = (slot.x + (x + 0.5) * slot.width / width - frame.x) / frame.width;
          const sx = Math.floor(left[0] + u * (right[0] - left[0]));
          const sy = Math.floor(left[1] + u * (right[1] - left[1]));
          const p = (sy * pull.width + sx) * 4, i = y * width + x;
          for (let k = 0; k < 4; k++) scan[i * 4 + k] = rgba[p + k];
          let state = unread;
          if (rgba[p + 3] === 255) {
            for (let s = 0; s < tones.length; s++) {
              if (plates.colourDistance(rgba, tones[s], p) < bands[s]) { state = s; break; }
            }
          }
          observed[i] = state;
          if (state === unread) { unknown++; continue; }
          if (state === cells[i]) continue;
          different++;
          for (let ink = 0; ink < 2; ink++) {
            const bit = 1 << ink;
            if ((cells[i] ^ state) & bit) inks[ink][cells[i] & bit ? "missing" : "extra"]++;
          }
        }
      }
      return {run, scan, observed, inks, unknown, different};
    });
  }

  function overlay({run, observed, scan}, mask = 3) {
    const rgba = new Uint8ClampedArray(scan.length);
    for (let i = 0; i < observed.length; i++) {
      const p = i * 4, state = observed[i], expected = run.cells[i];
      const missing = expected & ~state & mask, extra = state & ~expected & mask;
      const tint = state === unread ? colours.unread : missing && extra ? colours.mixed :
        missing ? colours.missing : extra ? colours.extra : null;
      if (tint) rgba.set(tint, p);
      else {
        const grey = 125 + 0.48 * (scan[p] * 0.3 + scan[p + 1] * 0.6 + scan[p + 2] * 0.1);
        rgba.fill(grey, p, p + 3);
      }
      rgba[p + 3] = 255;
    }
    return rgba;
  }

  return {MAX_PIXELS, corners, colours, check, pixels, alignment, compare, overlay};
})(typeof module !== "undefined" && module.exports ? require("./press-sheet.js") : PullSheet,
   typeof module !== "undefined" && module.exports ? require("./masters.js") : PullMasters,
   typeof module !== "undefined" && module.exports ? require("./edition.js") : PullEdition,
   typeof module !== "undefined" && module.exports ? require("./separation.js") : SpotPlates);
if (typeof module !== "undefined" && module.exports) module.exports = PullInspection;
