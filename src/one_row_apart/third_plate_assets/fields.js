"use strict";

// Original simulated detector readings. Only light levels and headers reach the comparator.
const PracticeSky = (() => {
  function random(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function expose(pixels, width, height, x, y, light, spread) {
    const radius = Math.ceil(4 * spread);
    for (let j = Math.max(1, Math.floor(y) - radius); j <= Math.min(height, Math.ceil(y) + radius); j++) {
      for (let i = Math.max(1, Math.floor(x) - radius); i <= Math.min(width, Math.ceil(x) + radius); i++) {
        const d2 = (i - x) ** 2 + (j - y) ** 2;
        pixels[(j - 1) * width + i - 1] += light * Math.exp(-d2 / (2 * spread ** 2));
      }
    }
  }

  function field(id) {
    const larkspur = id === "larkspur";
    if (!larkspur && id !== "saltmarsh") throw new Error("Unknown practice field.");
    const object = larkspur ? "Larkspur drift" : "Saltmarsh crossing";
    const rng = random(larkspur ? 18433 : 79197);
    const width = 320, height = 200;
    const minutes = [0, 8, 20];
    const motion = larkspur ? [[126, 91], [138, 97], [156.6, 105.5]] : [[224, 137], [214, 131], [199, 122]];
    const shifts = [[0, 0], [6, -3], [-4, 5]];
    const stars = [];
    for (let i = 0; i < 245; i++) {
      const x = 3 + rng() * (width - 6), y = 3 + rng() * (height - 6);
      if (motion.some(([mx, my]) => Math.hypot(mx - x, my - y) < 9)) continue;
      stars.push({x, y, light: 10 + 950 * rng() ** 4, spread: 0.55 + rng() * 0.75});
    }
    return minutes.map((minute, plate) => {
      const pixels = new Float32Array(width * height);
      const level = 150 + 14 * plate;
      for (let i = 0; i < pixels.length; i++) pixels[i] = level + 12 * (rng() + rng() + rng() - 1.5);
      const [dx, dy] = shifts[plate];
      for (const {x, y, light, spread} of stars) {
        expose(pixels, width, height, x + dx, y + dy, light * (0.9 + rng() * 0.2), spread);
      }
      if (larkspur || plate < 2) {
        expose(pixels, width, height, motion[plate][0] + dx, motion[plate][1] + dy, 520, 1.25);
      }
      // An isolated hot pixel is bright, but has no star-shaped footprint.
      pixels[45 * width + 246] = 1500;
      return {name: object + " " + "ABC"[plate], object, width, height, pixels,
        time: Date.UTC(2026, 11, 28, 20, minute)};
    });
  }

  return {field};
})();
if (typeof module !== "undefined" && module.exports) module.exports = PracticeSky;
