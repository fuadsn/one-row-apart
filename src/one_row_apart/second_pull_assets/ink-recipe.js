"use strict";

const PullRecipe = (() => {
  // The order is also the plate bit pattern: neither, first, second, both.
  const patches = {stock: "Bare paper", first: "First ink", second: "Second ink", both: "Both inks"};
  const FILE_LIMIT = 8 * 1024;

  function names(value) {
    const result = {};
    for (const [key, label] of [["firstInk", "first pass ink"], ["secondInk", "second pass ink"], ["stockName", "paper stock"]]) {
      const name = value?.[key];
      if (typeof name !== "string" || !name.trim() || name.length > 48 || /[\x00-\x1f\x7f]/.test(name)) {
        throw new Error("Name the " + label + " in 1 to 48 printable characters.");
      }
      result[key] = name.trim();
    }
    return result;
  }

  function create(labels, samples) {
    const colours = {};
    for (const [key, label] of Object.entries(patches)) {
      const colour = samples?.[key];
      if (typeof colour !== "string" || !/^#[0-9a-f]{6}$/i.test(colour)) {
        throw new Error("Sample the " + label.toLowerCase() + " patch for the recipe.");
      }
      colours[key] = colour.toLowerCase();
    }
    return {format: "second-pull-recipe", version: 1, ...names(labels), colours};
  }

  function read(value) {
    if (value?.format !== "second-pull-recipe" || value.version !== 1) {
      throw new Error("Open a version 1 Second Pull ink recipe.");
    }
    return create(value, value.colours);
  }

  function title({firstInk, secondInk, stockName}) {
    return firstInk + " then " + secondInk + " on " + stockName;
  }

  function hex(rgb) {
    return "#" + Array.from(rgb, v => v.toString(16).padStart(2, "0")).join("");
  }

  function sample(rgba) {
    // Median per channel keeps a stray dust speck from changing the reading.
    const channels = [[], [], []];
    for (let p = 0; p < rgba.length; p += 4) {
      if (rgba[p + 3] !== 255) continue;
      for (let i = 0; i < 3; i++) channels[i].push(rgba[p + i]);
    }
    if (!channels[0].length) throw new Error("Choose an opaque part of the scanned patch.");
    return hex(channels.map(values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]));
  }

  return {patches, FILE_LIMIT, create, read, title, hex, sample};
})();
if (typeof module !== "undefined" && module.exports) module.exports = PullRecipe;
