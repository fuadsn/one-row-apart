"use strict";

// Two brush strokes in millimetres from the upper-left trim of Plum Branch.
const openSignedPlum = ((plums, orangeSlice, edition, edits) => async () => {
  const job = await edition.decode({...plums, title: "Signed Plum Branch", version: 3,
    settings: {...plums.settings, recipe: orangeSlice.settings.recipe, screen: "round-fine"}, crop: {x: 95, y: 58}});
  const layer = new Uint8Array(job.width * job.height);
  const grid = {width: job.width, height: job.height, grain: 0.25};
  const strokes = [
    {brush: "paper", width: 2, points: [[99, 68], [99.5, 65.5], [100.5, 63.5], [102, 61.5], [104, 60]]},
    {brush: "first", width: 1, points: [[124, 87], [127, 85], [130.5, 81.75], [134, 78.5],
      [131, 79], [128.75, 80], [127, 82.5], [127, 85], [129.5, 85], [131.75, 83.5], [133.25, 81.5], [134, 78.5]]},
  ];
  for (const {brush, width, points} of strokes) {
    const marks = points.map(point => point.map(mm => Math.floor(mm / grid.grain)));
    for (let i = 1; i < marks.length; i++) edits.paint(layer, grid, marks[i - 1], marks[i], width, brush);
  }
  return {...job, edits: layer};
})(typeof module !== "undefined" && module.exports ? require("./plum-branch.js") : PlumBranch,
   typeof module !== "undefined" && module.exports ? require("./orange-slice.js") : OrangeSlice,
   typeof module !== "undefined" && module.exports ? require("./edition.js") : PullEdition,
   typeof module !== "undefined" && module.exports ? require("./plate-edits.js") : PullEdits);
if (typeof module !== "undefined" && module.exports) module.exports = openSignedPlum;
