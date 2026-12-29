"use strict";

const fs = require("node:fs");
const runs = require("./press-run.js");
const sheets = require("./press-sheet.js");
const sample = require("./bay-leaves.js");

async function main() {
  const {source, order, batch, save} = JSON.parse(fs.readFileSync(0, "utf8"));
  let run;
  if (order !== undefined) {
    const sheet = source === undefined ? await sample.sampleSheet() : await sheets.decode(source);
    run = await runs.create(sheet, order);
  } else {
    run = source === undefined ? await sample.sampleRun() : await runs.open(source);
  }
  if (batch) run.ticket = runs.record(run.ticket, batch);
  const {sheet, ticket} = run, {rows, accepted, remaining} = runs.tally(ticket);
  const labels = runs.passLabels(sheet);
  const report = ["Second Pull · Press run", runs.stockLine(sheet) + " (" + sheets.turns[sheet.pass.turn] + ")", ...sheet.fronts.map(({job}) =>
    job.title + "   " + accepted + " / " + ticket.quantity + " accepted")];
  for (const [i, row] of rows.entries()) {
    report.push(labels[i] + "   " + row.good + " good · " + row.spoiled + " spoiled · " + row.ready + " ready · " + row.due + " still due");
  }
  const last = ticket.batches.at(-1);
  if (last) report.push("Last batch (" + last.pass + ")   " + last.good + " good · " + last.spoiled + " spoiled" +
    (last.note ? " · " + last.note : ""));
  if (!remaining) report.push("Order filled.");
  const result = {report: report.join("\n")};
  if (save) result.file = runs.serialize(ticket);
  process.stdout.write(JSON.stringify(result));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
