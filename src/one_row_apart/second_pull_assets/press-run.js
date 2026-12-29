"use strict";

const PullRun = ((sheets, recipes, inspection, packages) => {
  const passes = Object.freeze(["front-1", "front-2", "back"]);
  const FILE_LIMIT = 32 * 1024 * 1024;
  const REISSUE_LIMIT = FILE_LIMIT + packages.FILE_LIMIT;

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
    if (![2, 3].includes(version) || batch.pass !== "back" || batch.good !== undefined || batch.spoiled !== undefined ||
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
      if (![2, 3].includes(version)) throw new Error("An attached pull needs a version 2 or 3 press run.");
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
    return checked({...ticket, version: ticket.version === 3 ? 3 : 2, pendingPull: pull});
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
    if (ticket?.format !== "second-pull-run" || ![1, 2, 3].includes(ticket.version)) {
      throw new Error("Open a Second Pull .pullrun saved at the press.");
    }
    tally(ticket);
    serialize(ticket);
    let sheet, reference;
    if (ticket.version === 3 && ticket.reference !== undefined) {
      if (ticket.sheet !== undefined) throw new Error("A reissue takes its approved sheet from the shop package.");
      reference = await openPackage(ticket.reference);
      sheet = reference.sheet;
    } else {
      sheet = approvedSheet(await sheets.decode(ticket.sheet));
    }
    if (ticket.version === 3) sheet = packages.onStock(sheet, ticket.recipe);
    for (const {pull} of ticket.batches) {
      if (pull) {
        inspection.alignment(sheet, pull);
        await inspection.pixels(pull);
      }
    }
    if (ticket.pendingPull) await inspection.pixels(ticket.pendingPull);
    return reference ? {sheet, ticket, reference} : {sheet, ticket};
  }

  // Keep the separation source once per package. A second shop that finishes
  // and packs its own run passes on its stock, counts and scan in a flat file.
  function standalone(ticket) {
    if (ticket.version !== 3 || !ticket.reference) return ticket;
    const {reference, ...log} = ticket;
    return {...log, sheet: reference.run?.sheet};
  }

  async function pack(run, number) {
    const referenceBatch = packages.referenceBatch(run, tally(run.ticket), number);
    const ticket = standalone(run.ticket);
    serialize(ticket);
    return {format: "second-pull-package", version: 1, run: structuredClone(ticket),
      referenceBatch, masters: await packages.masters(run.sheet)};
  }

  async function openPackage(file) {
    if (file?.format !== "second-pull-package" || file.version !== 1 || !file.run?.sheet ||
        file.run.reference !== undefined || !Number.isSafeInteger(file.referenceBatch)) {
      throw new Error("Open a Second Pull shop package with a finished run and a reference batch.");
    }
    if (new Blob([JSON.stringify(file)]).size > packages.FILE_LIMIT) throw new Error("Choose a shop package of at most 33 MiB.");
    const run = await open(file.run);
    const number = packages.referenceBatch(run, tally(run.ticket), file.referenceBatch);
    return {...run, file, pull: run.ticket.batches[number - 1].pull, masters: await packages.readMasters(file.masters)};
  }

  function reissue(reference, recipe, quantity) {
    const sheet = packages.onStock(reference.sheet, recipe);
    const ticket = {format: "second-pull-run", version: 3, reference: reference.file,
      recipe: sheet.fronts[0].job.settings.recipe, quantity, batches: []};
    return {sheet, ticket: checked(ticket), reference};
  }

  function serialize(ticket) {
    const json = JSON.stringify(ticket);
    const linked = ticket.version === 3 && ticket.reference;
    if (new Blob([json]).size > (linked ? REISSUE_LIMIT : FILE_LIMIT) ||
        linked && new Blob([JSON.stringify(standalone(ticket))]).size > FILE_LIMIT) {
      throw new Error("The run exceeds 32 MiB plus its original shop package. Use a smaller production scan.");
    }
    return json;
  }

  return {passes, FILE_LIMIT, REISSUE_LIMIT, approvedSheet, passLabels, stockLine, tally, record, attach, placeCrosses, detach,
    decide, undo, create, open, serialize, pack, openPackage, reissue};
})(typeof module !== "undefined" && module.exports ? require("./press-sheet.js") : PullSheet,
   typeof module !== "undefined" && module.exports ? require("./ink-recipe.js") : PullRecipe,
   typeof module !== "undefined" && module.exports ? require("./inspection.js") : PullInspection,
   typeof module !== "undefined" && module.exports ? require("./shop-package.js") : PullPackage);
if (typeof module !== "undefined" && module.exports) module.exports = PullRun;
