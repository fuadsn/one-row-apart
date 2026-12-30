"use strict";

function openInspectionBench({readImage, attach, change}) {
  const el = id => document.getElementById(id);
  const history = el("inspection-select"), target = el("production-target"), view = el("inspection-view");
  let run, locked, pull, keep, pending, raster, results, revision = 0;
  const lens = openScanLoupe("production", () => pull.crosses.filter(Boolean), mark, true);
  PullInspection.corners.forEach((label, i) => target.add(new Option(label, String(i))));
  for (const item of el("inspection-key").children) {
    item.style.setProperty("--tint", PullRecipe.hex(PullInspection.colours[item.dataset.tint]));
  }

  function message(text, error = false) {
    el("inspection-message").textContent = text;
    el("inspection-message").dataset.error = String(error);
  }

  async function read(file) {
    const image = await readImage(file, "production scan", 32, 48);
    const w = image.naturalWidth, h = image.naturalHeight;
    const scale = Math.min(1, Math.sqrt(PullInspection.MAX_PIXELS / (w * h)), 8192 / Math.max(w, h));
    const surface = document.createElement("canvas");
    surface.width = Math.max(1, Math.floor(w * scale));
    surface.height = Math.max(1, Math.floor(h * scale));
    const ctx = surface.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, surface.width, surface.height);
    const rgba = ctx.getImageData(0, 0, surface.width, surface.height).data;
    const name = file.name.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 160) || "Production pull";
    return {name, width: surface.width, height: surface.height, rgbaDeflate: await PullEdition.compress(rgba),
      crosses: [null, null, null, null]};
  }

  function mark(x, y) {
    if (locked || !pull || pull !== run.ticket.pendingPull || !raster) return;
    const crosses = pull.crosses.slice();
    crosses[Number(target.value)] = [x, y];
    const next = crosses.indexOf(null);
    if (next >= 0) target.value = String(next);
    try { change(PullRun.placeCrosses(run.ticket, crosses)); }
    catch (error) { message(error.message, true); }
  }

  function aim() {
    const i = Number(target.value);
    lens.sight(PullInspection.corners[i] + " registration cross", pull.crosses[i]);
  }

  function draw() {
    if (!results) return;
    const overlay = ["1", "2", "3"].includes(view.value);
    el("inspection-key").hidden = !overlay;
    el("inspection-key").querySelector('[data-tint="mixed"]').hidden = view.value !== "3";
    results.forEach((card, i) => {
      const canvas = el("inspection-cards").children[i].querySelector("canvas");
      const rgba = overlay ? PullInspection.overlay(card, Number(view.value)) :
        view.value === "scan" ? card.scan : SpotPlates.proof(card.run);
      canvas.width = card.run.width;
      canvas.height = card.run.height;
      canvas.getContext("2d").putImageData(new ImageData(rgba, canvas.width, canvas.height), 0, 0);
      canvas.setAttribute("aria-label", run.sheet.fronts[i].job.title + " · " + view.selectedOptions[0].text);
    });
  }

  function showResults() {
    const list = el("inspection-cards"), settings = run.sheet.fronts[0].job.settings;
    const names = ["first", "second"].map((key, i) => "Ink " + (i + 1) + " · " + (settings.recipe?.[key + "Ink"] || settings[key]));
    names.forEach((name, i) => { view.options[i + 1].text = name; });
    el("inspection-basis").textContent = settings.recipe ? "Measured on " + settings.recipe.stockName : "Estimated from the edition swatches";
    list.replaceChildren();
    for (const [i, card] of results.entries()) {
      const box = document.createElement("div"), title = run.sheet.fronts[i].job.title;
      const heading = document.createElement("h4"), canvas = document.createElement("canvas");
      heading.textContent = (i ? "Bottom · " : "Top · ") + title;
      canvas.setAttribute("role", "img");
      const summary = document.createElement("strong");
      summary.textContent = card.different || card.unknown
        ? card.different.toLocaleString() + " marks differ" + (card.unknown ? " · " + card.unknown.toLocaleString() + " unreadable" : "")
        : "All marks match";
      box.append(heading, canvas, summary);
      for (const [j, ink] of card.inks.entries()) {
        const line = document.createElement("p");
        line.textContent = names[j] + " · " + ink.missing.toLocaleString() + " missing · " + ink.extra.toLocaleString() + " extra";
        box.append(line);
      }
      if (keep) {
        const decision = document.createElement("b");
        decision.textContent = keep[i] ? "Kept" : "Rejected";
        box.append(decision);
      } else {
        const select = document.createElement("select");
        select.required = true;
        select.setAttribute("aria-label", "Decision for " + (i ? "bottom" : "top") + " card, " + title);
        select.add(new Option("Choose…", ""));
        select.add(new Option("Keep card", "keep"));
        select.add(new Option("Reject card", "reject"));
        box.append(select);
      }
      list.append(box);
    }
    el("count-cards").hidden = Boolean(keep);
    el("inspection-results").hidden = false;
    draw();
  }

  async function display(nextPull, nextKeep) {
    const request = ++revision;
    const sameScan = raster && pull?.rgbaDeflate === nextPull?.rgbaDeflate &&
      pull.width === nextPull.width && pull.height === nextPull.height;
    const wasIncomplete = pull?.crosses.includes(null);
    pull = nextPull;
    keep = nextKeep;
    results = null;
    el("inspection-results").hidden = true;
    el("inspection-work").hidden = !pull;
    message("");
    if (!sameScan) { raster = null; lens.clear(); }
    if (!pull) return;
    el("inspection-name").textContent = pull.name + " · " + pull.width + " × " + pull.height + " px";
    const placed = pull.crosses.filter(Boolean).length;
    el("production-progress").textContent = placed + " of 4 crosses marked";
    el("remove-pull").hidden = Boolean(keep);
    el("inspection-register").querySelector("summary").textContent = keep ? "View registration crosses" : "Align registration crosses";
    el("production-target-label").textContent = keep ? "Saved cross" : "Cross to mark";
    el("production-guidance").textContent = keep ? "The circles mark the saved cross centres. Choose a corner to see it in the loupe." :
      "Mark the four outer crosses on the printed front. If the inks are split, use ink 1. Tap the sheet to aim, then tap the cross centre in the loupe. Or move the loupe with the arrow keys and press Enter.";
    if (!sameScan || wasIncomplete || keep) el("inspection-register").open = placed < 4;
    if (!sameScan) target.value = String(Math.max(0, pull.crosses.indexOf(null)));
    for (const [i, option] of Array.from(target.options).entries()) {
      option.text = PullInspection.corners[i] + (pull.crosses[i] ? " ✓" : "");
    }
    try {
      if (!sameScan) {
        message("Reading the production scan…");
        const rgba = await PullInspection.pixels(pull);
        if (request !== revision) return;
        const surface = document.createElement("canvas");
        surface.width = pull.width;
        surface.height = pull.height;
        surface.getContext("2d").putImageData(new ImageData(rgba, pull.width, pull.height), 0, 0);
        raster = rgba;
        lens.load(surface);
        message("");
      }
      aim();
      if (placed === 4) {
        results = PullInspection.compare(run.sheet, pull, raster);
        showResults();
      }
    } catch (error) {
      if (request === revision) {
        el("inspection-register").open = true;
        message(error.message, true);
      }
    }
  }

  function select() {
    const batch = history.value && history.value !== "pending" ? run.ticket.batches[Number(history.value)] : null;
    const next = batch?.pull || pending || null, verdict = batch?.keep || null;
    if (next !== pull || verdict !== keep) display(next, verdict);
  }

  function show(active, tally, busy) {
    const changedRun = active !== run, oldPending = pending;
    run = active;
    locked = busy;
    pending = active?.ticket.pendingPull;
    el("inspection-panel").hidden = !active;
    if (!active) { display(null, null); return; }
    const ready = tally.rows[2].ready;
    el("attach-pull").disabled = busy || Boolean(pending) || !tally.remaining;
    el("count-cards").disabled = busy || !ready;
    el("inspection-help").textContent = pending
      ? ready ? "One sheet is reserved. Check the front and record a decision for each card."
        : "Check the front now. Record both front passes before counting the cards on the finished sheet."
      : tally.remaining ? "Attach a scan of the untrimmed front. Count this sheet here when it leaves the back pass." : "";
    const previous = history.value;
    history.replaceChildren();
    if (pending) history.add(new Option("Awaiting decisions · " + pending.name, "pending"));
    for (let i = active.ticket.batches.length - 1; i >= 0; i--) {
      const batch = active.ticket.batches[i];
      if (batch.pull) history.add(new Option("Batch " + (i + 1) + " · " + batch.pull.name, String(i)));
    }
    if (!changedRun && !(pending && !oldPending) && [...history.options].some(option => option.value === previous)) history.value = previous;
    el("inspection-history").hidden = history.options.length < 2;
    if (changedRun) { display(null, null); view.value = "3"; }
    select();
    el("inspection-work").inert = history.disabled = busy;
  }

  el("attach-pull").onclick = () => el("production-file").click();
  el("production-file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file) attach(() => read(file));
  };
  el("remove-pull").onclick = () => change(PullRun.detach(run.ticket), "Removed the uncounted pull.");
  el("inspection-verdict").onsubmit = event => {
    event.preventDefault();
    if (locked || !results || !pending || pull !== pending) return;
    const choices = Array.from(el("inspection-cards").querySelectorAll("select"), select => select.value);
    if (!choices.every(value => value === "keep" || value === "reject")) return;
    try {
      const next = PullRun.decide(run, choices.map(value => value === "keep"));
      const summary = choices.map((choice, i) => (choice === "keep" ? "Kept " : "Rejected ") + run.sheet.fronts[i].job.title);
      change(next, summary.join(". ") + ".");
    } catch (error) { message(error.message, true); }
  };
  target.onchange = aim;
  history.onchange = select;
  view.onchange = draw;
  return {show, message};
}
