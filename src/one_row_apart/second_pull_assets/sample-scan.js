"use strict";

// Pixel readings on the supplied face-up A4 scan, made from the two Market Oranges masters.
const SampleScan = {
  scan: "market-oranges-scan.png", width: 2520, height: 3564,
  marks: {
    ruleStart: [192, 3204], ruleEnd: [792, 3204],
    upperFirst: [276, 1098], upperSecond: [294, 1104],
    lowerFirst: [2244, 2466], lowerSecond: [2262, 2472],
  },
};
if (typeof module !== "undefined" && module.exports) module.exports = SampleScan;
