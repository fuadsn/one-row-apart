"use strict";

const fs = require("node:fs");
const edition = require("./edition.js");
const plates = require("./separation.js");
const masters = require("./masters.js");

async function render() {
  const input = fs.readFileSync(0, "utf8");
  let source;
  try {
    source = input ? JSON.parse(input) : require("./market-oranges.js");
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("Open a readable Second Pull edition.");
    throw error;
  }
  const job = await edition.decode(source);
  const run = plates.separate(job);
  process.stdout.write(masters.pdf(job, run));
}

render().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
