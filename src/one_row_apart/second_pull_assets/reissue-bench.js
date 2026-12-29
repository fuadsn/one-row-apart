"use strict";

function openReissueBench({load, download, readFile, saveRecipe, message}) {
  const el = id => document.getElementById(id);
  const card = el("compare-front");
  let reference, scans, recipe, localSheet, counts, quantity;

  async function prepare(next) {
    if (!next || next === reference) return next && scans;
    const rgba = await PullInspection.pixels(next.pull);
    return PullInspection.compare(next.sheet, next.pull, rgba).map(result => result.scan);
  }

  function patches(id, stock) {
    const row = el(id);
    row.replaceChildren();
    for (const [key, name] of Object.entries(PullRecipe.patches)) {
      const swatch = document.createElement("span");
      swatch.style.backgroundColor = stock.colours[key];
      swatch.title = name + " · " + stock.colours[key];
      swatch.setAttribute("role", "img");
      swatch.setAttribute("aria-label", swatch.title);
      row.append(swatch);
    }
  }

  function showCounts() {
    const i = card.selectedIndex, order = reference.ticket.quantity;
    el("original-count").textContent = order + " / " + order + " accepted";
    el("local-count").textContent = counts ? counts.cards[i].accepted + " / " + quantity + " accepted" +
      (counts.cards[i].spare ? " · " + counts.cards[i].spare + " spare" : "") : "Stock trial · order not started";
  }

  function draw() {
    const i = card.selectedIndex, {job, run} = localSheet.fronts[i];
    for (const [id, pixels, label] of [["accepted-proof", scans[i], "Accepted scan"], ["local-proof", SpotPlates.proof(run), "Local proof"]]) {
      const canvas = el(id);
      canvas.width = run.width;
      canvas.height = run.height;
      canvas.getContext("2d").putImageData(new ImageData(pixels, run.width, run.height), 0, 0);
      canvas.setAttribute("aria-label", label + " of " + job.title);
    }
    showCounts();
  }

  function use(next, aligned, localRecipe) {
    const changed = next !== reference;
    reference = next;
    scans = aligned;
    counts = null;
    if (!next) { localSheet = recipe = null; return; }
    const original = next.sheet.fronts[0].job.settings.recipe;
    recipe = localRecipe ?? original;
    localSheet = PullPackage.onStock(next.sheet, recipe);
    if (changed) {
      card.replaceChildren(...next.sheet.fronts.map(({job}, i) => new Option(job.title, String(i))));
      el("original-summary").textContent = PullRun.stockLine(next.sheet) + " · " + next.ticket.batches.length +
        " batches. Reference from batch " + next.file.referenceBatch + " · " + next.pull.name + ".";
      el("original-stock").textContent = PullRecipe.title(original);
      patches("original-patches", original);
    }
    el("local-stock").textContent = PullRecipe.title(recipe);
    patches("local-patches", recipe);
    draw();
  }

  function show(active, tally, busy) {
    el("shop-comparison").hidden = !reference;
    el("reissue-order").hidden = !reference || Boolean(active);
    el("reissue-fields").disabled = busy;
    el("open-package").disabled = el("sample-package").disabled = busy;
    if (!reference) return;
    counts = tally;
    quantity = active?.ticket.quantity;
    showCounts();
  }

  function chooseFile(button, input, accept) {
    el(button).onclick = () => el(input).click();
    el(input).onchange = event => {
      const file = event.target.files[0];
      event.target.value = "";
      if (file) accept(file);
    };
  }

  el("sample-package").onclick = () => load(async () => {
    const file = await PullRun.pack(await BayLeaves.finishedRun());
    return {reference: await PullRun.openPackage(file)};
  }, "Opened the finished Oranges & Leaves edition.", false);
  chooseFile("open-package", "package-file", file => load(async () => ({
    reference: await PullRun.openPackage(await readFile(file, PullPackage.FILE_LIMIT, "shop package")),
  }), "Opened the original masters and accepted pull.", false));

  function changeStock(read) {
    load(async () => ({reference, recipe: PullRecipe.read(await read())}), "Updated the local stock proof.", false);
  }
  chooseFile("open-local-recipe", "local-recipe-file", file =>
    changeStock(() => readFile(file, PullRecipe.FILE_LIMIT, "ink recipe")));
  el("try-blue-flax").onclick = () => changeStock(() => BayLeaves.blueFlax);
  el("use-original-stock").onclick = () => changeStock(() => reference.sheet.fronts[0].job.settings.recipe);
  el("reissue-order").onsubmit = event => {
    event.preventDefault();
    load(() => PullRun.reissue(reference, recipe, el("reissue-quantity").valueAsNumber), "Started a separate local run.", true);
  };
  card.onchange = draw;
  const title = () => reference.sheet.fronts.map(({job}) => job.title).join(" and ");
  el("original-recipe").onclick = () => saveRecipe(reference.sheet.fronts[0].job.settings.recipe);
  el("original-scan").onclick = async () => {
    const original = reference, {pull} = original;
    try {
      const pixels = await PullInspection.pixels(pull);
      const canvas = document.createElement("canvas");
      canvas.width = pull.width;
      canvas.height = pull.height;
      canvas.getContext("2d").putImageData(new ImageData(pixels, pull.width, pull.height), 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Could not export the reference scan.");
      if (reference === original) download(blob, pull.name.replace(/\.(png|jpe?g|webp)$/i, ""), "-reference.png");
    } catch (error) {
      if (reference === original) message(error.message, true);
    }
  };
  el("original-package").onclick = () => download(new Blob([JSON.stringify(reference.file)], {type: "application/json"}), title(), ".pullpack");
  el("original-run").onclick = () => download(new Blob([PullRun.serialize(reference.ticket)], {type: "application/json"}), title(), ".pullrun");
  for (const [id, key] of [["original-drums", "drums"], ["original-back", "back"]]) {
    el(id).onclick = () => download(new Blob([reference.masters[key]], {type: "application/pdf"}), title(), "-" + key + ".pdf");
  }
  return {prepare, use, show, get reference() { return reference; }};
}
