"use strict";

const fs = require("node:fs");
const edition = require("./edition.js");
const recipes = require("./ink-recipe.js");
const screens = require("./screens.js");
const plates = require("./separation.js");
const masters = require("./masters.js");
const traps = require("./trapping.js");

async function pressSheet(options) {
  const sheets = require("./press-sheet.js");
  let pair;
  if (options.saved !== undefined) {
    if (options.saved?.format === "second-pull-package") {
      if (["sheet", "gutter", "margins", "turn", "ink", "credits"].some(key => options[key] !== undefined)) {
        throw new Error("The package holds the approved PDFs. Open the press sheet to change its layout.");
      }
      const original = await require("./press-run.js").openPackage(options.saved);
      if (!options.cutTicket) return options.back ? original.masters.back : original.masters.drums;
      pair = original.sheet;
    } else {
      pair = options.saved?.format === "second-pull-run" ? (await require("./press-run.js").open(options.saved)).sheet
        : await sheets.decode(options.saved);
    }
  } else if (options.editions) {
    const fronts = await Promise.all(options.editions.map(async file => sheets.front(await edition.decode(file))));
    pair = {layout: sheets.defaults, fronts, pass: sheets.defaultPass};
  } else {
    pair = await require("./bay-leaves.js").sampleSheet();
  }
  const layout = {...pair.layout};
  for (const key of ["sheet", "gutter", "margins"]) {
    if (options[key] !== undefined) layout[key] = options[key];
  }
  const pass = {turn: options.turn ?? pair.pass.turn, ink: options.ink ?? pair.pass.ink};
  if (options.credits) {
    pair.fronts.forEach((front, i) => { front.back = {...sheets.backFor(front), credit: options.credits[i]}; });
  }
  if (options.cutTicket) {
    const cuts = require("./cut-ticket.js");
    return cuts.pdf(cuts.plan({fronts: pair.fronts, layout, pass}, options.back ? "back" : "front", options.frontTrim));
  }
  return options.back ? sheets.backPdf(pair.fronts, layout, pass) : sheets.pdf(pair.fronts, layout);
}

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
  if (mode === "press-sheet") {
    process.stdout.write(await pressSheet(source));
    return;
  }
  const options = mode ? source : {edition: source};
  const sample = mode === "proof-strip" ? require("./orange-slice.js") : require("./market-oranges.js");
  const job = options.sample === "signed-plum" ? await require("./signed-plum.js")()
    : options.sample === "harbour-flags" ? require("./harbour-flags.js").open()
    : options.sample === "bay-leaves" ? require("./bay-leaves.js").open()
    : await edition.decode(options.edition === undefined ? sample : options.edition);
  if (options.recipe !== undefined) job.settings.recipe = recipes.read(options.recipe);
  if (options.screen !== undefined) job.settings.screen = screens.choice(options.screen).id;
  if (options.crop !== undefined) job.crop = screens.crop(job, options.crop);
  const bases = plates.screenBases(job);
  if (options.trap !== undefined) {
    const aligned = plates.screensFor(job, bases)();
    job.edits = traps.plan(aligned, job.edits, options.trap).layer;
  }
  const bytes = mode === "proof-strip" ? masters.screenStrip(job) : masters.pdf(job, plates.screensFor(job, bases)());
  process.stdout.write(bytes);
}

render().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
