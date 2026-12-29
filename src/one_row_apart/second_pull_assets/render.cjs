"use strict";

const fs = require("node:fs");
const edition = require("./edition.js");
const recipes = require("./ink-recipe.js");
const plates = require("./separation.js");
const masters = require("./masters.js");

async function render() {
  const input = fs.readFileSync(0, "utf8");
  let source;
  try {
    source = input ? JSON.parse(input) : undefined;
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("Open a readable Second Pull edition.");
    throw error;
  }
  const mode = process.argv[2];
  if (mode === "strip") {
    process.stdout.write(masters.inkStrip(source));
    return;
  }
  const card = mode === "recipe" ? source.edition : source;
  const job = await edition.decode(card === undefined ? require("./market-oranges.js") : card);
  if (mode === "recipe") job.settings.recipe = recipes.read(source.recipe);
  const run = plates.separate(job);
  process.stdout.write(masters.pdf(job, run));
}

render().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
