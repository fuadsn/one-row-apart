"use strict";

// Oranges & Leaves on A4, scanned at 4 px/mm on the front and 6 px/mm on the back.
// Both PDFs printed 1 mm right and 1 mm down on their respective faces.
const BackRegisterSample = {
  format: "second-pull-back-registration", version: 1,
  layout: {sheet: "a4", gutter: 8, margins: {top: 10, right: 10, bottom: 10, left: 10}}, turn: "short",
  titles: ["Market Oranges", "Bay Leaves"],
  front: {name: "cut-check-front.png", width: 900, height: 1238,
    paper: [[28,28], [868,28], [868,1216], [28,1216]],
    crosses: [[124,182], [780,182], [780,1070], [124,1070]]},
  back: {name: "cut-check-back.png", width: 1340, height: 1840,
    paper: [[46,30], [1306,30], [1306,1812], [46,1812]],
    crosses: [[190,261], [1174,261], [1174,1593], [190,1593]]},
};
if (typeof module !== "undefined" && module.exports) module.exports = BackRegisterSample;
