"use strict";

const Terrain = (() => {
  const BASE = 12; // The lowest sample still needs a web of card beneath its slots.
  const DEFAULTS = Object.freeze({pitch: 24, stock: 2, relief: 48, paper: "a4"});
  const FORMAT = "slot-atlas";
  const fmt = value => String(Number(value.toFixed(2)));

  function within(value, min, max, label) {
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(`${label} must be between ${min} and ${max}.`);
    }
    return value;
  }

  function read(raw) {
    if (raw?.format !== FORMAT || raw.version !== 1) throw new Error("Choose a version 1 Slot Atlas design.");
    if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.trim().length > 100) {
      throw new Error("Give the terrain a name of 1 to 100 characters.");
    }
    const grid = raw.heights;
    if (!Array.isArray(grid) || grid.length < 3 || grid.length > 12 ||
        !Array.isArray(grid[0]) || grid[0].length < 3 || grid[0].length > 12) {
      throw new Error("Use 3 to 12 rows and 3 to 12 columns of elevations.");
    }
    const heights = grid.map((row, i) => {
      if (!Array.isArray(row) || row.length !== grid[0].length) {
        throw new Error(`Row ${i + 1} needs ${grid[0].length} elevations.`);
      }
      return row.map((value, j) => within(value, -12000, 12000, `Elevation at R${i + 1}/C${j + 1} (m)`));
    });
    if (!["a4", "letter"].includes(raw.paper)) throw new Error("Choose A4 or US Letter paper.");
    return {format: FORMAT, version: 1, name: raw.name.trim(), heights,
      pitch: within(raw.pitch, 12, 36, "Grid pitch (mm)"), stock: within(raw.stock, 0.5, 5, "Slot width (mm)"),
      relief: within(raw.relief, 0, 80, "Relief (mm)"), paper: raw.paper};
  }

  function kestrel() {
    return read({format: FORMAT, version: 1, name: "Kestrel Saddle", ...DEFAULTS, heights: [
      [110, 165, 210, 190, 220, 165, 105],
      [140, 275, 385, 270, 350, 260, 130],
      [160, 345, 500, 300, 450, 320, 140],
      [120, 240, 335, 225, 330, 215, 115],
      [100, 145, 185, 155, 175, 130, 100],
    ]});
  }

  function fromCSV(text, name) {
    const lines = text.trim().split(/\r\n|[\r\n]/);
    const heights = lines.map((line, r) => line.split(",").map((cell, c) => {
      const value = cell.trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
        throw new Error(`Enter a numeric elevation at R${r + 1}/C${c + 1}.`);
      }
      return Number(value);
    }));
    return read({format: FORMAT, version: 1, name, ...DEFAULTS, heights});
  }

  function open(text, filename) {
    const name = filename.replace(/\.[^.]+$/, "").trim().slice(0, 100) || "Field survey";
    return filename.toLowerCase().endsWith(".json") ? read(JSON.parse(text.trim())) : fromCSV(text, name);
  }

  // Extend the outermost measured heights half a cell to give the end slots a margin.
  function heightAt(values, pitch, distance) {
    const position = Math.max(0, Math.min(values.length - 1, distance / pitch - 0.5));
    const left = Math.floor(position);
    return values[left] + (values[Math.ceil(position)] - values[left]) * (position - left);
  }

  function rib(axis, index, values, pitch, stock) {
    const length = values.length * pitch;
    const at = x => heightAt(values, pitch, x);
    const slots = values.map((height, i) => {
      const center = (i + 0.5) * pitch;
      return {center, left: center - stock / 2, right: center + stock / 2, seam: height / 2};
    });
    const crest = [[0, values[0]]];
    const base = [[0, 0]];
    for (const slot of slots) {
      if (axis === "R") {
        crest.push([slot.left, at(slot.left)], [slot.left, slot.seam],
                   [slot.right, slot.seam], [slot.right, at(slot.right)]);
      } else {
        crest.push([slot.center, at(slot.center)]);
        base.push([slot.left, 0], [slot.left, slot.seam], [slot.right, slot.seam], [slot.right, 0]);
      }
    }
    crest.push([length, values.at(-1)]);
    base.push([length, 0]);
    return {axis, id: `${axis}${index + 1}`, offset: (index + 0.5) * pitch, length, values, slots,
      height: Math.max(...values), outline: crest.concat(base.reverse())};
  }

  function build(input) {
    const design = read(input);
    const {heights, pitch, relief, stock} = design;
    const low = Math.min(...heights.flat());
    const high = Math.max(...heights.flat());
    const levels = heights.map(row => row.map(value =>
      BASE + (high === low ? 0 : relief * (value - low) / (high - low))));
    const rows = levels.map((values, i) => rib("R", i, values, pitch, stock));
    const columns = levels[0].map((_, j) => rib("C", j, levels.map(row => row[j]), pitch, stock));
    return {design, low, high, levels, rows, columns, width: columns.length * pitch, depth: rows.length * pitch,
      height: Math.max(...levels.flat()), joints: rows.length * columns.length};
  }

  return {BASE, DEFAULTS, fmt, read, kestrel, fromCSV, open, build, heightAt};
})();
if (typeof module !== "undefined" && module.exports) module.exports = Terrain;
