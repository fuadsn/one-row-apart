"use strict";

const PullRun = ((sheets, recipes, inspection) => {
  const passes = Object.freeze(["front-1", "front-2", "back"]);
  const FILE_LIMIT = 32 * 1024 * 1024;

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

  function inspectedCounts(batch, version) {
    if (version !== 2 || batch.pass !== "back" || batch.good !== undefined || batch.spoiled !== undefined ||
        !Array.isArray(batch.keep) || batch.keep.length !== 2 || !batch.keep.every(value => typeof value === "boolean")) {
      throw new Error("Choose keep or reject for each card on one finished sheet.");
    }
    inspection.check(batch.pull);
    if (batch.pull.crosses.includes(null)) throw new Error("Mark all four crosses before counting the cards.");
    const [top, bottom] = batch.keep;
    return {good: Number(top && bottom), spoiled: Number(!top && !bottom), split: Number(top !== bottom)};
  }

  function tally({quantity, batches, version, pendingPull}) {
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Order a positive whole number of each card.");
    if (!Array.isArray(batches)) throw new Error("The run needs a batch log.");
    const rows = passes.map(pass => ({pass, ready: 0, good: 0, spoiled: 0, due: 0}));
    rows[0].ready = quantity;
    const kept = [0, 0];
    let split = 0;
    for (const batch of batches) {
      const index = passes.indexOf(batch?.pass);
      if (index < 0) throw new Error("Choose front-1, front-2 or back for the batch.");
      const inspected = batch.pull !== undefined || batch.keep !== undefined;
      const counts = inspected ? inspectedCounts(batch, version) : {good: batch.good, spoiled: batch.spoiled, split: 0};
      const {good, spoiled, split: partial} = counts;
      const {note} = batch, row = rows[index];
      const total = good + spoiled + partial;
      if (![good, spoiled].every(n => Number.isSafeInteger(n) && n >= 0) || total === 0) {
        throw new Error("Count at least one sheet. Good and spoiled must be whole numbers of zero or more.");
      }
      if (total > row.ready) {
        const available = row.ready === 1 ? "1 sheet is" : row.ready + " sheets are";
        throw new Error("Only " + available + " ready for " + batch.pass + ". Check the batch counts.");
      }
      if (note !== undefined && (typeof note !== "string" || note.length > 160 || /[\x00-\x1f\x7f]/.test(note))) {
        throw new Error("Keep the shift note to one line of up to 160 characters.");
      }
      row.good += good;
      row.spoiled += spoiled;
      split += partial;
      if (!Number.isSafeInteger(row.good + row.spoiled + (index === 2 ? split : 0))) throw new Error("The pass count is too large to tally exactly.");
      row.ready -= total;
      if (index + 1 < rows.length) rows[index + 1].ready += good;
      else {
        for (let i = 0; i < kept.length; i++) kept[i] += inspected ? Number(batch.keep[i]) : good;
      }
      // Each sheet already in flight can supply one of either card. Order
      // fresh stock for the shorter stack, including after complementary rejects.
      rows[0].ready = quantity - Math.min(quantity, ...kept) - rows[1].ready - rows[2].ready;
    }
    if (pendingPull !== undefined) {
      if (version !== 2) throw new Error("An attached pull needs a version 2 press run.");
      if (Math.min(...kept) >= quantity) throw new Error("The order is filled. Start a new order to attach another pull.");
      inspection.check(pendingPull);
    }
    let due = 0;
    for (const row of rows) {
      due += row.ready;
      row.due = due;
    }
    const cards = kept.map(n => ({accepted: Math.min(quantity, n), due: Math.max(0, quantity - n), spare: Math.max(0, n - quantity)}));
    return {rows, cards, split, accepted: Math.min(...cards.map(card => card.accepted)), remaining: due};
  }

  function checked(next) {
    tally(next);
    // Every batch accepted at the table must still fit in a portable handoff.
    serialize(next);
    return next;
  }

  function record(ticket, batch) {
    if (batch?.pull !== undefined || batch?.keep !== undefined) throw new Error("Count inspected cards from the attached pull.");
    if (ticket.pendingPull && batch?.pass === "back" && batch.good + batch.spoiled >= tally(ticket).rows[2].ready) {
      throw new Error("Reserve one sheet at the back pass for the attached pull.");
    }
    return checked({...ticket, batches: [...ticket.batches, batch]});
  }

  function attach(ticket, pull) {
    if (ticket.pendingPull) throw new Error("Finish the attached pull or remove it before attaching another sheet.");
    inspection.check(pull);
    return checked({...ticket, version: 2, pendingPull: pull});
  }

  function placeCrosses(ticket, crosses) {
    if (!ticket.pendingPull) throw new Error("Attach a production pull first.");
    return checked({...ticket, pendingPull: {...ticket.pendingPull, crosses}});
  }

  function detach(ticket) {
    const {pendingPull, ...rest} = ticket;
    return rest;
  }

  function decide({sheet, ticket}, keep) {
    const pull = ticket.pendingPull;
    if (!pull) throw new Error("Attach a production pull before counting its cards.");
    if (!tally(ticket).rows[2].ready) throw new Error("Record both front passes before counting this sheet at the back pass.");
    inspection.alignment(sheet, pull);
    return checked({...detach(ticket), batches: [...ticket.batches, {pass: "back", pull, keep}]});
  }

  function undo(ticket) {
    const last = ticket.batches.at(-1);
    if (!last) throw new Error("The batch log is empty.");
    const next = {...ticket, batches: ticket.batches.slice(0, -1)};
    if (last.pull) {
      if (ticket.pendingPull) throw new Error("Finish or remove the attached pull before reopening the previous one.");
      next.pendingPull = last.pull;
    }
    return checked(next);
  }

  async function create(pair, quantity) {
    const log = {quantity, batches: []};
    tally(log);
    const sheet = approvedSheet(pair);
    const encoded = await sheets.encode(sheet.fronts, sheet.layout, sheet.pass);
    return {sheet, ticket: {format: "second-pull-run", version: 1, sheet: encoded, ...log}};
  }

  async function open(ticket) {
    if (ticket?.format !== "second-pull-run" || ![1, 2].includes(ticket.version)) {
      throw new Error("Open a Second Pull .pullrun saved at the press.");
    }
    tally(ticket);
    const sheet = approvedSheet(await sheets.decode(ticket.sheet));
    for (const {pull} of ticket.batches) {
      if (pull) {
        inspection.alignment(sheet, pull);
        await inspection.pixels(pull);
      }
    }
    if (ticket.pendingPull) await inspection.pixels(ticket.pendingPull);
    return {sheet, ticket};
  }

  function serialize(ticket) {
    const json = JSON.stringify(ticket);
    if (new Blob([json]).size > FILE_LIMIT) throw new Error("The run file exceeds 32 MiB. Use a smaller production scan.");
    return json;
  }

  return {passes, FILE_LIMIT, approvedSheet, passLabels, stockLine, tally, record, attach, placeCrosses, detach,
    decide, undo, create, open, serialize};
})(typeof module !== "undefined" && module.exports ? require("./press-sheet.js") : PullSheet,
   typeof module !== "undefined" && module.exports ? require("./ink-recipe.js") : PullRecipe,
   typeof module !== "undefined" && module.exports ? require("./inspection.js") : PullInspection);
if (typeof module !== "undefined" && module.exports) module.exports = PullRun;
