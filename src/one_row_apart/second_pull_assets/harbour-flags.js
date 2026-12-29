"use strict";

// Two signal flags cut in flat colour. The swallowtail's two fields meet
// 75 mm from the left trim, from 18 to 60 mm down the card.
const HarbourFlags = ((edition, plates) => {
  // The untrimmed A4 sample combines both printed masters at 8 pixels/mm.
  const scan = {scan: "harbour-flags-scan.png", width: 1680, height: 2376, marks: {
    ruleStart: [128, 2136], ruleEnd: [528, 2136], upperFirst: [184, 732], upperSecond: [188, 732],
    lowerFirst: [1496, 1644], lowerSecond: [1500, 1644],
  }};
  function inkAt(x, y) {
    if (y >= 18 && y < 60 && x >= 28 && x < 109 + 19 * Math.abs(y - 39) / 21) {
      const dx = Math.abs(x - 51), dy = Math.abs(y - 39);
      if (dx / 14 + dy / 3 < 1 || dx / 3 + dy / 14 < 1 || dx + dy < 7 && Math.abs(dx - dy) < 1.5) return 0;
      return x < 75 ? 1 : 2;
    }
    if (y >= 66 && y < 79 && x >= 28 && x < 76 - 7 * Math.abs(y - 72.5)) return x < 41 ? 2 : 1;
    if (x >= 21 && x < 23 && y >= 12 && y < 83) return 3;
    if (Math.hypot(x - 22, y - 11) < 2) return 1;
    if (x >= 23 && x < 28 && [19, 58, 68, 76].some(top => y >= top && y < top + 1)) return 3;
    const tide = y - 1.5 * Math.cos((x - 18) * Math.PI / 10);
    if (x >= 17 && x < 132 && tide >= 86 && tide < 87.5) return 2;
    if (x >= 78 && x < 112 && tide >= 91 && tide < 92) return 2;
    return 0;
  }
  function open() {
    const width = 600, height = 400, settings = edition.defaults;
    const inks = plates.palette(settings).map(rgb => [...rgb, 255]);
    const pixels = new Uint8ClampedArray(width * height * 4);
    // Cut on the medium grid so the two solid fields print cleanly to their ends.
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const colour = inks[inkAt((x + 1) / 4, (y + 1) / 4)];
        const p = (y * width + x) * 4;
        pixels.set(colour, p);
        pixels.set(colour, p + 4);
        pixels.set(colour, p + width * 4);
        pixels.set(colour, p + width * 4 + 4);
      }
    }
    return edition.fromPixels({title: "Harbour Flags", width, height, settings}, pixels);
  }
  return {open, scan};
})(typeof module !== "undefined" && module.exports ? require("./edition.js") : PullEdition,
   typeof module !== "undefined" && module.exports ? require("./separation.js") : SpotPlates);
if (typeof module !== "undefined" && module.exports) module.exports = HarbourFlags;
