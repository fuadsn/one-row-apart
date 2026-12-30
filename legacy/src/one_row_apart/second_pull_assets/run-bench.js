"use strict";

function openRunBench({sheetBench, setView, download, readImage, saveRecipe, backCheck, cutBench}) {
  const el = id => document.getElementById(id);
  const pass = el("run-pass");
  let active = null, repeatRun = null, dirty = false, busy = false;
  let visibleBatches = 10;
  const inspection = openInspectionBench({readImage, change, attach});
  const shop = openReissueBench({load, download, readFile, saveRecipe, message});

  async function readFile(file, limit, kind) {
    if (file.size > limit) {
      const maximum = limit < 1024 * 1024 ? limit / 1024 + " KiB" : limit / (1024 * 1024) + " MiB";
      throw new Error("The " + kind + " file must be " + maximum + " or smaller.");
    }
    try { return JSON.parse(await file.text()); }
    catch { throw new Error("Open a readable Second Pull " + kind + " file."); }
  }

  function message(text, error = false) {
    el("run-message").textContent = text;
    el("run-message").dataset.error = String(error);
  }

  function showCards(sheet, counts) {
    el("run-stock").textContent = PullRun.stockLine(sheet);
    const figures = el("run-cards").children;
    sheet.fronts.forEach(({job, run}, i) => {
      const figure = figures[i], canvas = figure.querySelector("canvas");
      canvas.width = 240;
      canvas.height = 160;
      canvas.getContext("2d").drawImage(sheetBench.picture(run, "proof"), 0, 0, 240, 160);
      figure.querySelector("strong").textContent = job.title;
      const card = counts?.cards[i];
      figure.querySelector("span").textContent = card ? card.accepted + " / " + active.ticket.quantity + " accepted" +
        (card.spare ? " · " + card.spare + " spare" : "") + (counts.split && card.due ? " · " + card.due + " still due" : "") :
        (i ? "Bottom front" : "Top front");
    });
  }

  function sheets(n) { return n + (n === 1 ? " sheet" : " sheets"); }

  function available(row) {
    return row.pass === "back" && active.ticket.pendingPull ? Math.max(0, row.ready - 1) : row.ready;
  }

  function showCounts({rows, remaining, split}) {
    const {sheet} = active, labels = PullRun.passLabels(sheet);
    const previous = pass.value;
    pass.replaceChildren();
    el("run-rows").replaceChildren();
    el("split-heading").hidden = !split;
    rows.forEach((row, index) => {
      const option = new Option(labels[index], row.pass);
      option.disabled = available(row) === 0;
      pass.add(option);
      const tr = el("run-rows").insertRow();
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = labels[index];
      tr.append(th);
      tr.insertCell().textContent = String(row.good);
      if (split) tr.insertCell().textContent = index === 2 ? String(split) : "—";
      for (const key of ["spoiled", "ready", "due"]) tr.insertCell().textContent = String(row[key]);
    });
    const next = rows.find(row => row.pass === previous && available(row)) || rows.find(available);
    if (next) pass.value = next.pass;
    el("run-ready").textContent = next ? sheets(available(next)) + " ready for this pass." : "";
    el("run-next").textContent = !remaining ? "Order filled. Both card stacks are ready to trim."
      : !next ? "Record both cards on the reserved inspection sheet."
      : rows[0].ready ? "Feed " + sheets(rows[0].ready) + " of fresh stock through both fronts and the back."
      : rows[1].ready ? "Feed " + sheets(rows[1].ready) + " from the first front stack through drum 2."
      : "Turn " + sheets(available(rows[2])) + " " + PullSheet.turns[sheet.pass.turn] + " for the back pass.";
    el("run-entry").hidden = !next;
    showLog(labels);
  }

  function showLog(labels) {
    const {batches} = active.ticket;
    const list = el("run-log");
    list.replaceChildren();
    const recent = batches.slice(-visibleBatches).reverse();
    list.start = batches.length;
    for (const batch of recent) {
      const item = document.createElement("li");
      item.textContent = batch.pull ? batch.pull.name + " · " + batch.keep.map((kept, i) =>
        active.sheet.fronts[i].job.title + (kept ? " kept" : " rejected")).join(" · ") :
        labels[PullRun.passes.indexOf(batch.pass)] + " · " + batch.good + " good · " + batch.spoiled + " spoiled";
      if (batch.note) {
        const note = document.createElement("span");
        note.textContent = batch.note;
        item.append(note);
      }
      list.append(item);
    }
    el("earlier-batches").hidden = recent.length === batches.length;
    el("run-log-count").textContent = recent.length < batches.length
      ? "(latest " + recent.length + " of " + batches.length + ")" : "(" + recent.length + ")";
    el("undo-batch").disabled = busy || !recent.length;
  }

  function show() {
    let sheet = active?.sheet || repeatRun?.sheet;
    if (!sheet && !shop.reference) {
      try { sheet = sheetBench.current(); }
      catch (error) { el("run-stock").textContent = error.message + " Or open the sample shift handoff."; }
    }
    const counts = active && PullRun.tally(active.ticket);
    if (sheet && !shop.reference) showCards(sheet, counts);
    el("run-cards").hidden = !sheet || Boolean(shop.reference);
    el("run-stock").hidden = Boolean(shop.reference);
    el("run-title").textContent = shop.reference ? (active ? "Reissue run" : "Second shop") : "Run ticket";
    el("run-counts").hidden = el("run-handoff").hidden = !active;
    el("run-order").hidden = el("setup-run-sheet").hidden = Boolean(active || shop.reference);
    el("run-entry").hidden = !active;
    if (active) {
      showCounts(counts);
      showPacking(counts);
    }
    el("start-run").disabled = busy || !sheet;
    el("run-entry-fields").disabled = busy;
    el("check-run-back").disabled = busy || !active;
    el("cut-run").disabled = busy || !active;
    for (const id of ["sample-run", "sample-inspection", "open-run", "new-run", "setup-run-sheet", "save-run"]) el(id).disabled = busy;
    inspection.show(active, counts, busy);
    shop.show(active, counts, busy);
  }

  function showPacking(counts) {
    const select = el("pack-reference"), previous = Number(select.value);
    const choices = PullPackage.acceptedBatches(active.ticket);
    select.replaceChildren(...choices.map(n => new Option("Batch " + n + " · " + active.ticket.batches[n - 1].pull.name, String(n))));
    if (choices.length) select.value = String(choices.includes(previous) ? previous : choices.at(-1));
    const hasRecipe = Boolean(active.sheet.fronts[0].job.settings.recipe);
    el("pack-reference-label").hidden = !choices.length;
    el("pack-run").disabled = busy || Boolean(counts.remaining) || !choices.length || !hasRecipe;
    el("pack-help").textContent = !hasRecipe ? "Use a measured recipe on both fronts when preparing a sheet for another shop."
      : !choices.length ? "Inspect one sheet and keep both cards to save it as the reference. A counted batch can be reopened with Undo last batch."
      : counts.remaining ? "Finish the order to pack the masters, reference pull and batch log."
      : "Send the .pullpack file to the receiving printer.";
  }

  function change(ticket, feedback = "") {
    active.ticket = ticket;
    dirty = true;
    clearEntry();
    show();
    message(feedback);
  }

  async function attach(read) {
    if (busy || !active) return;
    busy = true;
    show();
    inspection.message("Attaching the production scan…");
    try {
      change(PullRun.attach(active.ticket, await read()), "Attached one uncounted sheet.");
    } catch (error) {
      inspection.message(error.message, true);
    } finally {
      busy = false;
      show();
    }
  }

  function clearEntry() {
    el("run-good").value = "";
    el("run-spoiled").value = "0";
    el("run-note").value = "";
  }
  function canReplace() {
    return !dirty || window.confirm("Replace the unsaved run? Choose Cancel to save it for the next shift first.");
  }
  async function load(read, success, changed) {
    if (busy) return;
    busy = true;
    show();
    message("Preparing the run…");
    try {
      const next = await read();
      const scans = await shop.prepare(next.reference);
      if (!canReplace()) { message("Kept the current run."); return; }
      active = next.ticket ? next : null;
      shop.use(next.reference, scans, next.ticket?.recipe ?? next.recipe);
      repeatRun = null;
      visibleBatches = 10;
      dirty = changed;
      pass.replaceChildren();
      el("pack-reference").replaceChildren();
      clearEntry();
      message(success);
    } catch (error) {
      message(error.message, true);
    } finally {
      busy = false;
      show();
    }
  }

  function newOrder(run) {
    if (busy || !canReplace()) return;
    repeatRun = run;
    if (!run?.reference) shop.use(null);
    el("pack-reference").replaceChildren();
    active = null;
    dirty = false;
    clearEntry();
    message("");
    setView("run");
  }
  el("go-run").onclick = () => newOrder(null);
  el("check-run-back").onclick = () => backCheck.open(active.sheet, "run");
  el("cut-run").onclick = () => cutBench.open(active.sheet, "run", "front");
  el("new-run").onclick = () => newOrder(active);
  el("setup-run-sheet").onclick = () => { repeatRun = null; setView("sheet"); };
  el("run-order").onsubmit = event => {
    event.preventDefault();
    const quantity = el("run-quantity").valueAsNumber;
    load(() => repeatRun ? PullRun.open({...PullRun.detach(repeatRun.ticket), quantity, batches: []})
      : PullRun.create(sheetBench.current(), quantity), "Order started.", true);
  };
  el("sample-run").onclick = () => load(BayLeaves.sampleRun, "Opened the Oranges & Leaves shift handoff.", false);
  el("sample-inspection").onclick = () => load(BayLeaves.inspectionRun, "The last sheet of twenty is ready for inspection.", false);
  el("open-run").onclick = () => el("run-file").click();
  el("run-file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    load(async () => PullRun.open(await readFile(file, PullRun.REISSUE_LIMIT, "press run")), "Resumed the saved run.", false);
  };
  pass.onchange = () => {
    clearEntry();
    const row = PullRun.tally(active.ticket).rows[pass.selectedIndex];
    el("run-ready").textContent = sheets(available(row)) + " ready for this pass.";
    message("");
  };
  el("run-entry").onsubmit = event => {
    event.preventDefault();
    const batch = {pass: pass.value, good: el("run-good").valueAsNumber, spoiled: el("run-spoiled").valueAsNumber};
    const note = el("run-note").value.trim();
    if (note) batch.note = note;
    try {
      change(PullRun.record(active.ticket, batch), "Recorded " + batch.good + " good and " + batch.spoiled + " spoiled on " + batch.pass + ".");
    } catch (error) {
      message(error.message, true);
    }
  };
  el("undo-batch").onclick = () => {
    try { change(PullRun.undo(active.ticket), "Removed the last batch and restored its sheets to the ready stack."); }
    catch (error) { message(error.message, true); }
  };
  el("earlier-batches").onclick = () => { visibleBatches += 10; showLog(PullRun.passLabels(active.sheet)); };
  const title = () => active.sheet.fronts.map(front => front.job.title).join(" and ");
  const runTitle = () => active.reference ? title() + " " + active.ticket.recipe.stockName + " reissue" : title();
  el("save-run").onclick = () => {
    try {
      download(new Blob([PullRun.serialize(active.ticket)], {type: "application/json"}), runTitle(), ".pullrun");
      dirty = false;
      message(active.reference ? "Saved the local count and the original shop package." : "Saved the sheet and batch log for the next shift.");
    } catch (error) {
      message(error.message, true);
    }
  };
  el("pack-run").onclick = async () => {
    if (busy || !active) return;
    const number = Number(el("pack-reference").value);
    busy = true;
    show();
    try {
      const file = await PullRun.pack(active, number);
      download(new Blob([JSON.stringify(file)], {type: "application/json"}), runTitle(), ".pullpack");
      if (!active.reference) dirty = false;
      message("Packed the approved PDFs, measured stock, finished run and reference pull.");
    } catch (error) {
      message(error.message, true);
    } finally {
      busy = false;
      show();
    }
  };
  for (const [id, back] of [["run-drums", false], ["run-back", true]]) {
    el(id).onclick = () => {
      const {fronts, layout, pass} = active.sheet;
      const bytes = back ? PullSheet.backPdf(fronts, layout, pass) : PullSheet.pdf(fronts, layout);
      download(new Blob([bytes], {type: "application/pdf"}), runTitle(), back ? "-back.pdf" : "-drums.pdf");
    };
  }
  return {show};
}
