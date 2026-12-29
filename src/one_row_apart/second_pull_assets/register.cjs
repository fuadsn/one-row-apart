"use strict";

const fs = require("node:fs");
const {measure, preview, describe} = require("./registration.js");

try {
  const input = fs.readFileSync(0, "utf8");
  const record = input ? JSON.parse(input) : require("./sample-scan.js");
  const reading = measure(record);
  const after = preview(reading, true);
  console.log("Second Pull · Registration from the printed face");
  console.log("50 mm rule      " + Number(reading.pxPerMm.toFixed(2)) + " px/mm");
  console.log("Upper left      " + describe(reading.upperLeft));
  console.log("Lower right     " + describe(reading.lowerRight));
  console.log("Measured shift  " + describe(reading.shift, "0 mm"));
  console.log("Move plate 2    " + describe(reading.adjustment, "0 mm"));
  console.log("After the move");
  console.log("  Upper left    " + describe(after.upperLeft));
  console.log("  Lower right   " + describe(after.lowerRight));
} catch (error) {
  console.error(error instanceof SyntaxError ? "Open a JSON file saved with Save readings." : error.message);
  process.exitCode = 1;
}
