"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const store = "slot-atlas.design.v1";
  let design = Terrain.kestrel();
  try {
    const last = localStorage.getItem(store);
    if (last) design = Terrain.read(JSON.parse(last));
  } catch { /* A file tab can run with storage unavailable. */ }

  let model = Terrain.build(design);
  let row = Math.floor(model.rows.length / 2);
  let column = Math.floor(model.columns.length / 2);
  let lifted = false;
  let settingsError = "";
  const history = [];

  function draw() {
    Relief.draw($("model"), model, row, column, lifted);
    $("joined").setAttribute("aria-pressed", String(!lifted));
    $("lifted").setAttribute("aria-pressed", String(lifted));
    $("model-description").textContent = lifted ? "Columns lifted clear" : "All ribs seated";
  }

  function syncSettings() {
    for (const key of ["pitch", "stock", "relief", "paper"]) $(key).value = design[key];
    settingsError = "";
  }

  function cutStatus() {
    let message = settingsError;
    let summary = "";
    if (!message) {
      try {
        const {paper, sheets} = Patterns.layout(model);
        summary = `${1 + sheets.length} pages · ${paper.name} landscape · actual size`;
      } catch (error) {
        message = error.message;
      }
    }
    $("kit-summary").textContent = summary;
    $("kit-error").textContent = message;
    $("download").disabled = Boolean(message);
    $("save").disabled = Boolean(settingsError);
  }

  function select(r, c, focus = false) {
    const old = $("grid").querySelector('[aria-pressed="true"]');
    if (old) {
      old.setAttribute("aria-pressed", "false");
      old.tabIndex = -1;
    }
    row = r;
    column = c;
    const cell = $(`cell-${r}-${c}`);
    cell.setAttribute("aria-pressed", "true");
    cell.tabIndex = 0;
    if (focus) cell.focus();
    $("address").textContent = `R${r + 1} / C${c + 1}`;
    $("elevation").value = design.heights[r][c];
    $("crest").textContent = Terrain.fmt(model.levels[r][c]) + " mm";
    $("seam").textContent = Terrain.fmt(model.rows[r].slots[c].seam) + " mm";
    draw();
  }

  function grid() {
    const table = $("grid");
    table.replaceChildren();
    const head = table.createTHead().insertRow();
    const corner = document.createElement("td");
    head.append(corner);
    const header = (tr, label, scope) => {
      const th = document.createElement("th");
      th.scope = scope;
      th.textContent = label;
      tr.append(th);
    };
    model.columns.forEach(piece => header(head, piece.id, "col"));
    const body = table.createTBody();
    design.heights.forEach((heights, r) => {
      const tr = body.insertRow();
      header(tr, model.rows[r].id, "row");
      heights.forEach((height, c) => {
        const button = document.createElement("button");
        button.id = `cell-${r}-${c}`;
        button.className = "cell";
        button.type = "button";
        button.dataset.row = r;
        button.dataset.column = c;
        button.tabIndex = -1;
        button.textContent = height;
        button.setAttribute("aria-label", `R${r + 1} / C${c + 1}, ${height} metres`);
        button.setAttribute("aria-pressed", "false");
        const t = model.low === model.high ? 0 : (height - model.low) / (model.high - model.low);
        button.style.backgroundColor = `hsl(${74 + 54 * t} 23% ${93 - 29 * t}%)`;
        tr.insertCell().append(button);
      });
    });
  }

  function render() {
    $("name").textContent = design.name;
    $("survey-summary").textContent = `${model.rows.length + model.columns.length} ribs · ${model.joints} joints · ${model.low} to ${model.high} m`;
    $("footprint").textContent = `${Terrain.fmt(model.width)} × ${Terrain.fmt(model.depth)} mm footprint`;
    $("undo").disabled = !history.length;
    grid();
    select(row, column);
    cutStatus();
  }

  function replace(next, {center = false, sync = true, remember = true} = {}) {
    const fresh = Terrain.build(next);
    if (remember) {
      history.push(design);
      if (history.length > 30) history.shift();
    }
    design = fresh.design;
    model = fresh;
    row = center ? Math.floor(model.rows.length / 2) : Math.min(row, model.rows.length - 1);
    column = center ? Math.floor(model.columns.length / 2) : Math.min(column, model.columns.length - 1);
    if (sync) syncSettings();
    try { localStorage.setItem(store, JSON.stringify(design)); } catch { /* Save design also works offline. */ }
    render();
  }

  $("grid").addEventListener("click", event => {
    const cell = event.target.closest(".cell");
    if (cell) select(Number(cell.dataset.row), Number(cell.dataset.column));
  });
  $("grid").addEventListener("keydown", event => {
    const moves = {ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0]};
    const move = moves[event.key];
    if (!move || !event.target.closest(".cell")) return;
    event.preventDefault();
    select(Math.min(model.rows.length - 1, Math.max(0, row + move[0])),
           Math.min(model.columns.length - 1, Math.max(0, column + move[1])), true);
  });
  $("edit").addEventListener("submit", event => {
    event.preventDefault();
    const height = $("elevation").valueAsNumber;
    if (design.heights[row][column] === height) return;
    const heights = design.heights.map(line => line.slice());
    heights[row][column] = height;
    replace({...design, heights}, {sync: false});
    $("notice").textContent = `Updated R${row + 1} and C${column + 1} at their crossing.`;
  });
  $("settings").addEventListener("submit", event => event.preventDefault());
  $("settings").addEventListener("input", () => {
    const next = {...design, paper: $("paper").value};
    for (const key of ["pitch", "stock", "relief"]) next[key] = $(key).valueAsNumber;
    try {
      settingsError = "";
      if (["pitch", "stock", "relief", "paper"].some(key => next[key] !== design[key])) {
        replace(next, {sync: false});
      } else {
        cutStatus();
      }
      $("notice").textContent = "";
    } catch (error) {
      settingsError = error.message;
      cutStatus();
    }
  });
  for (const id of ["lifted", "joined"]) {
    $(id).addEventListener("click", () => {
      lifted = id === "lifted";
      draw();
    });
  }
  $("undo").addEventListener("click", () => {
    if (history.length) replace(history.pop(), {remember: false});
    $("notice").textContent = "Restored the previous design.";
  });
  $("sample").addEventListener("click", () => {
    replace(Terrain.kestrel(), {center: true});
    $("notice").textContent = "Loaded Kestrel Saddle.";
  });

  function download(blob, suffix) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const stem = design.name.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase();
    link.download = (stem || "terrain") + suffix;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  $("download").addEventListener("click", () => {
    download(new Blob([Patterns.pdf(model)], {type: "application/pdf"}), "-cut-kit.pdf");
    $("notice").textContent = "Cut kit ready. Print at 100% and check the 50 mm line.";
  });
  $("save").addEventListener("click", () => {
    download(new Blob([JSON.stringify(design, null, 2) + "\n"], {type: "application/json"}), ".atlas.json");
    $("notice").textContent = "Saved the elevations and cutting dimensions.";
  });
  $("open").addEventListener("click", () => $("file").click());
  $("file").addEventListener("change", async () => {
    const file = $("file").files[0];
    if (!file) return;
    $("open").disabled = true;
    try {
      if (file.size > 65536) throw new Error("Choose a survey or design of 64 KiB or smaller.");
      const next = Terrain.open(await file.text(), file.name);
      replace(next, {center: true});
      $("notice").textContent = `Opened ${design.name}.`;
    } catch (error) {
      $("notice").textContent = "Could not open terrain. " + error.message;
    } finally {
      $("file").value = "";
      $("open").disabled = false;
    }
  });

  syncSettings();
  render();
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(draw).observe($("model"));
  else window.addEventListener("resize", draw);
})();
