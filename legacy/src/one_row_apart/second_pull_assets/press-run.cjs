"use strict";

const fs = require("node:fs");
const runs = require("./press-run.js");
const sheets = require("./press-sheet.js");
const sample = require("./bay-leaves.js");
const inspection = require("./inspection.js");

async function pullReport({sheet, ticket}) {
  const batch = ticket.batches.findLast(batch => batch.pull);
  const pull = ticket.pendingPull || batch?.pull;
  if (!pull) return [];
  const ready = runs.tally(ticket).rows[2].ready;
  const lines = ["Inspection · " + pull.name];
  if (ticket.pendingPull) lines.push(ready ? "One sheet reserved at the back pass." : "Record both front passes before counting these cards.");
  if (!sheet.fronts[0].job.settings.recipe) lines.push("Colour reference estimated from the edition swatches.");
  const marks = pull.crosses.filter(Boolean).length;
  if (marks < 4) return [...lines, marks + " of 4 crosses marked. Finish aligning the pull at the table."];
  if (ticket.pendingPull) {
    try { inspection.alignment(sheet, pull); }
    catch (error) { return [...lines, error.message + " Adjust the crosses at the table."]; }
  }
  const cards = inspection.compare(sheet, pull, await inspection.pixels(pull));
  const labels = runs.passLabels(sheet);
  cards.forEach((card, i) => {
    const decision = ticket.pendingPull ? "awaiting decision" : batch.keep[i] ? "kept" : "rejected";
    lines.push((i ? "Bottom · " : "Top · ") + sheet.fronts[i].job.title + " · " + decision);
    for (const [j, ink] of card.inks.entries()) lines.push("  " + labels[j] + "   " + ink.missing + " missing · " + ink.extra + " extra");
    if (card.unknown) lines.push("  " + card.unknown + " unreadable marks");
  });
  return lines;
}

async function main() {
  const {source, order, batch, save, keep, sampleInspection, pack, referenceBatch, recipe} = JSON.parse(fs.readFileSync(0, "utf8"));
  if (pack) {
    const run = source === undefined ? await sample.finishedRun() : await runs.open(source);
    const file = await runs.pack(run, referenceBatch);
    const name = file.run.batches[file.referenceBatch - 1].pull.name;
    process.stdout.write(JSON.stringify({file: JSON.stringify(file),
      report: "Second Pull · Shop package\n" + runs.stockLine(run.sheet) +
        "\n" + file.run.quantity + " of each card accepted · Reference pull from batch " + file.referenceBatch + " · " + name}));
    return;
  }
  let run;
  if (source?.format === "second-pull-package") {
    const original = await runs.openPackage(source);
    if (order === undefined && (batch || keep)) throw new Error("Start a reissue with --order before recording local sheets.");
    const stock = recipe === undefined ? original.sheet.fronts[0].job.settings.recipe : recipe;
    run = order === undefined ? original : runs.reissue(original, stock, order);
  } else if (recipe !== undefined) {
    throw new Error("Use a finished shop package with --order and --recipe to start a reissue.");
  } else if (order !== undefined) {
    const sheet = source === undefined ? await sample.sampleSheet() : await sheets.decode(source);
    run = await runs.create(sheet, order);
  } else if (sampleInspection) {
    run = await sample.inspectionRun();
  } else {
    run = source === undefined ? await sample.sampleRun() : await runs.open(source);
  }
  if (batch) run.ticket = runs.record(run.ticket, batch);
  if (keep) run.ticket = runs.decide(run, keep);
  const {sheet, ticket} = run, {rows, cards, split, remaining} = runs.tally(ticket);
  const labels = runs.passLabels(sheet);
  const original = run.reference;
  const report = [original ? "Second Pull · Reissue" : "Second Pull · Press run"];
  if (original) report.push("Original · " + runs.stockLine(original.sheet),
    original.ticket.quantity + " of each accepted · " + original.pull.name);
  report.push(runs.stockLine(sheet) + " (" + sheets.turns[sheet.pass.turn] + ")", ...sheet.fronts.map(({job}, i) =>
    job.title + "   " + cards[i].accepted + " / " + ticket.quantity + " accepted" +
    (split ? " · " + cards[i].due + " still due" : "") + (cards[i].spare ? " · " + cards[i].spare + " spare" : "")));
  for (const [i, row] of rows.entries()) {
    report.push(labels[i] + "   " + row.good + " good · " + (i === 2 && split ? split + " split · " : "") +
      row.spoiled + " spoiled · " + row.ready + " ready · " + row.due + " still due");
  }
  const last = ticket.batches.at(-1);
  if (last && !last.pull) report.push("Last batch (" + last.pass + ")   " + last.good + " good · " + last.spoiled + " spoiled" +
    (last.note ? " · " + last.note : ""));
  report.push(...await pullReport(run));
  if (!remaining) report.push("Order filled.");
  const result = {report: report.join("\n")};
  if (save) result.file = runs.serialize(ticket);
  process.stdout.write(JSON.stringify(result));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
