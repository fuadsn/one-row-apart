"use strict";

const PullRun = ((sheets, recipes) => {
  const passes = Object.freeze(["front-1", "front-2", "back"]);
  const FILE_LIMIT = 6 * 1024 * 1024;

  function approvedSheet({fronts, layout, pass}) {
    sheets.checkPair(fronts);
    const reverse = sheets.backPass(pass);
    sheets.checkBackFit(sheets.backPlan(sheets.plan(layout), reverse.turn));
    // Keep the chosen positions and backs even if the artist edits the layout
    // at the table. The approved front pictures and masks are immutable.
    return {fronts: fronts.map(front => ({...front, back: sheets.backFor(front)})),
      layout: {...layout, margins: {...layout.margins}}, pass: reverse};
  }

  function passLabels({fronts, pass}) {
    const settings = fronts[0].job.settings;
    const inks = ["first", "second"].map(key => settings.recipe?.[key + "Ink"] || settings[key]);
    return ["Front 1 · " + inks[0], "Front 2 · " + inks[1], "Back · Drum " + pass.ink + " · " + inks[pass.ink - 1]];
  }

  function stockLine({fronts, layout, pass}) {
    const settings = fronts[0].job.settings;
    const inks = settings.recipe ? recipes.title(settings.recipe) : settings.first + " then " + settings.second + " on " + settings.stock;
    return sheets.plan(layout).paper.name + " · " + inks + " · " + pass.turn + "-edge turn";
  }

  function tally({quantity, batches}) {
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Order a positive whole number of each card.");
    if (!Array.isArray(batches)) throw new Error("The run needs a batch log.");
    const rows = passes.map(pass => ({pass, ready: 0, good: 0, spoiled: 0, due: 0}));
    rows[0].ready = quantity;
    for (const batch of batches) {
      const index = passes.indexOf(batch?.pass);
      if (index < 0) throw new Error("Choose front-1, front-2 or back for the batch.");
      const {good, spoiled, note} = batch, row = rows[index];
      if (![good, spoiled].every(n => Number.isSafeInteger(n) && n >= 0) || good + spoiled === 0) {
        throw new Error("Count at least one sheet. Good and spoiled must be whole numbers of zero or more.");
      }
      if (good + spoiled > row.ready) {
        const available = row.ready === 1 ? "1 sheet is" : row.ready + " sheets are";
        throw new Error("Only " + available + " ready for " + batch.pass + ". Check the batch counts.");
      }
      if (note !== undefined && (typeof note !== "string" || note.length > 160 || /[\x00-\x1f\x7f]/.test(note))) {
        throw new Error("Keep the shift note to one line of up to 160 characters.");
      }
      row.good += good;
      row.spoiled += spoiled;
      if (!Number.isSafeInteger(row.good + row.spoiled)) throw new Error("The pass count is too large to tally exactly.");
      row.ready -= good + spoiled;
      if (index + 1 < rows.length) rows[index + 1].ready += good;
      // A spoiled physical sheet takes both cards out of the stack. Its
      // replacement always starts on blank stock, even after a back-pass loss.
      rows[0].ready += spoiled;
    }
    let due = 0;
    for (const row of rows) {
      due += row.ready;
      row.due = due;
    }
    return {rows, accepted: rows[2].good, remaining: due};
  }

  function record(ticket, batch) {
    const next = {...ticket, batches: [...ticket.batches, batch]};
    tally(next);
    // Every batch accepted at the table must still fit in a portable handoff.
    serialize(next);
    return next;
  }

  async function create(pair, quantity) {
    const log = {quantity, batches: []};
    tally(log);
    const sheet = approvedSheet(pair);
    const encoded = await sheets.encode(sheet.fronts, sheet.layout, sheet.pass);
    return {sheet, ticket: {format: "second-pull-run", version: 1, sheet: encoded, ...log}};
  }

  async function open(ticket) {
    if (ticket?.format !== "second-pull-run" || ticket.version !== 1) {
      throw new Error("Open a Second Pull .pullrun saved at the press.");
    }
    tally(ticket);
    return {sheet: approvedSheet(await sheets.decode(ticket.sheet)), ticket};
  }

  function serialize(ticket) {
    const json = JSON.stringify(ticket);
    if (new Blob([json]).size > FILE_LIMIT) throw new Error("The run file exceeds 6 MiB.");
    return json;
  }

  return {passes, FILE_LIMIT, approvedSheet, passLabels, stockLine, tally, record, create, open, serialize};
})(typeof module !== "undefined" && module.exports ? require("./press-sheet.js") : PullSheet,
   typeof module !== "undefined" && module.exports ? require("./ink-recipe.js") : PullRecipe);
if (typeof module !== "undefined" && module.exports) module.exports = PullRun;
