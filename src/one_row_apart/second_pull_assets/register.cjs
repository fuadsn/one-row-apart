"use strict";

const fs = require("node:fs");
const {measure, preview, describe} = require("./registration.js");
const backRegister = require("./back-registration.js");

function frontReport(record) {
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
}

function backReport(record) {
  const result = backRegister.measure(record);
  console.log("Second Pull · Back registration before cutting");
  console.log(result.paper.name + " · " + record.turn + "-edge turn · as seen from the back");
  backRegister.corners.forEach((name, i) => console.log(name.padEnd(16) + describe(result.offsets[i]) +
    "   /   after the move · " + describe(result.residuals[i])));
  console.log("Measured shift  " + describe(result.shift, "0 mm"));
  console.log("Move back pass  " + describe(result.adjustment, "No move"));
}

try {
  const input = fs.readFileSync(0, "utf8");
  const back = process.argv[2] === "--back";
  const record = input ? JSON.parse(input) : back ? require("./back-register-sample.js") : require("./sample-scan.js");
  if (back || record?.format === backRegister.format) backReport(record);
  else frontReport(record);
} catch (error) {
  console.error(error instanceof SyntaxError ? "Open a JSON file saved with Save readings." : error.message);
  process.exitCode = 1;
}
