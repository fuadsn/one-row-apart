"use strict";

// Use the master paths and font coordinates on either bench's canvas.
function sheetDrawingPen(ctx) {
  return {
    path(points, {width = 0.24} = {}) {
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) ctx.lineTo(...point);
      ctx.stroke();
    },
    text(x, y, label, size, face) {
      const family = face === "F4" ? '"Times New Roman", serif' : '"Courier New", monospace';
      ctx.font = (size * 25.4 / 72) + "px " + family;
      ctx.fillText(label, x, y);
    },
  };
}

function openSheetBench({getJob, getRun, readEdition, inspectFront, onLoaded, download, backCheck, cutBench}) {
  const el = id => document.getElementById(id);
  const art = el("sheet-art"), ctx = art.getContext("2d");
  const sides = Object.keys(PullSheet.defaults.margins);
  const images = new WeakMap();
  let fronts = [null, null], busy = false, backUp = false;
  const pass = () => ({turn: el("sheet-turn").value, ink: Number(el("back-ink").value)});

  function settings() {
    const margins = Object.fromEntries(sides.map(side => [side, el("margin-" + side).valueAsNumber]));
    return {sheet: el("sheet-paper").value, gutter: el("sheet-gutter").valueAsNumber, margins};
  }

  function setLayout(layout) {
    el("sheet-paper").value = layout.sheet;
    el("sheet-gutter").value = layout.gutter;
    for (const side of sides) el("margin-" + side).value = layout.margins[side];
  }

  function picture(run, view) {
    if (!images.has(run)) images.set(run, new Map());
    const views = images.get(run);
    if (!views.has(view)) {
      const surface = document.createElement("canvas");
      surface.width = run.width;
      surface.height = run.height;
      const pixels = SpotPlates.proof(run, view);
      surface.getContext("2d").putImageData(new ImageData(pixels, run.width, run.height), 0, 0);
      views.set(view, surface);
    }
    return views.get(view);
  }

  const pen = sheetDrawingPen(ctx);

  function drawFront(layout, ready, tones, view) {
    ctx.imageSmoothingEnabled = false;
    layout.slots.forEach(({x, y, width, height}, i) => {
      if (i === 0 || ready) ctx.drawImage(picture(fronts[i].run, view), x, y, width, height);
      else {
        ctx.strokeRect(x, y, width, height);
        ctx.fillStyle = "#58615b";
        ctx.textAlign = "center";
        pen.text(x + width / 2, y + height / 2, fronts[i] ? "Match the inks and stock" : "Place the second front", 12);
        ctx.textAlign = "left";
      }
    });
    ctx.setLineDash([]);
    ctx.strokeStyle = view === "proof" ? tones[3] : "black";
    PullSheet.marks(pen, layout);
    if (ready) {
      for (const pass of view === "proof" ? [1, 2] : [view === "first" ? 1 : 2]) {
        ctx.strokeStyle = ctx.fillStyle = view === "proof" ? tones[pass] : "black";
        PullSheet.ticket(pen, layout, fronts, pass);
      }
    }
    art.setAttribute("aria-label", [layout.paper.name, el("sheet-view").selectedOptions[0].textContent,
      ...fronts.map((f, i) => (i ? "bottom " : "top ") + (f?.job.title || "empty"))].join(", "));
  }

  function draw(layout, ready) {
    const {paper, printable, slots} = layout, view = el("sheet-view").value;
    const tones = fronts[0].run.tones.map(PullRecipe.hex);
    art.width = Math.round(paper.width * 4);
    art.height = Math.round(paper.height * 4);
    ctx.setTransform(art.width / paper.width, 0, 0, art.height / paper.height, 0, 0);
    ctx.fillStyle = backUp || view === "proof" ? tones[0] : "white";
    ctx.fillRect(0, 0, paper.width, paper.height);
    ctx.strokeStyle = "#82877e";
    ctx.lineWidth = 0.3;
    ctx.setLineDash([1.5, 1]);
    ctx.strokeRect(printable.x, printable.y, printable.width, printable.height);
    if (backUp) {
      const backPass = pass();
      ctx.setLineDash([]);
      ctx.strokeStyle = ctx.fillStyle = tones[backPass.ink];
      PullSheet.drawBack(pen, layout, fronts, backPass.ink);
      const pairing = slots.map(({frontIndex}, i) => {
        const front = fronts[frontIndex];
        return (i ? "Bottom" : "Top") + " back · “" + PullSheet.backFor(front).credit + "” behind " + front.job.title;
      }).join(". ");
      el("sheet-pairing").textContent = pairing + ".";
      art.setAttribute("aria-label", paper.name + ", back after a " + backPass.turn + "-edge turn. " + pairing);
    } else {
      drawFront(layout, ready, tones, view);
    }
    const mm = value => Number(value.toFixed(2));
    el("sheet-trims").textContent = "Left trim " + mm(slots[0].x) + " mm · Top edges " +
      slots.map(slot => mm(slot.y)).join(" and ") + " mm from the head · " + layout.gutter + " mm between cuts";
  }

  function faceControls() {
    el("front-view-label").hidden = el("sheet-place-actions").hidden = el("sheet-place-hint").hidden = backUp;
    el("back-ink-label").hidden = el("sheet-back-editor").hidden = el("sheet-pairing").hidden = !backUp;
    el("print-sheet").hidden = backUp;
    el("print-back").hidden = !backUp;
    el("sheet-title").textContent = backUp ? "Back proof" : "Sheet proof";
    el("turn-sheet").textContent = backUp ? "Show fronts" : "Turn sheet over";
    el("sheet-fronts-legend").textContent = backUp ? "Choose a front" : "Approved fronts";
    el("sheet-proof-hint").textContent = backUp
      ? "The corner ticks line up with the fronts. The dashed line shows where the press can print after the turn."
      : "The dashed line shows the printable area. Align the four crosses on the front passes.";
    el("sheet-print-hint").textContent = backUp
      ? "Let the fronts dry. Turn the sheet " + PullSheet.turns[pass().turn] + " and print the back at 100%. Cut after this pass."
      : "Print each PDF page single-sided at 100%. Check the 50 mm rule before running the stock.";
    if (!backUp) return;
    const front = fronts[slot()], design = front.back ?? PullBacks.forTitle(front.job.title);
    el("back-for").textContent = "Back for " + front.job.title;
    if (el("back-credit").value !== design.credit) el("back-credit").value = design.credit;
    el("back-lines").value = design.lines;
    el("back-motif").value = design.motif;
    const settings = front.job.settings;
    for (const [i, ink] of ["first", "second"].entries()) {
      el("back-ink").options[i].textContent = "Drum " + (i + 1) + " · " + (settings.recipe?.[ink + "Ink"] || settings[ink]);
    }
  }

  function show() {
    if (!fronts.some(Boolean)) {
      fronts[0] = PullSheet.front(getJob(), getRun());
      setLayout({...PullSheet.defaults, sheet: getJob().settings.sheet});
    }
    for (const [index, id] of ["sheet-top-name", "sheet-bottom-name"].entries()) {
      const job = fronts[index]?.job;
      el(id).textContent = job ? job.title + (job.height > job.width ? " · turned 90° clockwise" : "") : "Choose a card";
    }
    el("place-card").textContent = "Use " + getJob().title;
    el("inspect-front").disabled = !fronts[slot()];
    el("swap-fronts").disabled = !fronts.every(Boolean);
    const {recipe, first, second, stock} = fronts[0].job.settings;
    el("sheet-stock").textContent = recipe ? PullRecipe.title(recipe) : first + " then " + second + " on " + stock;
    faceControls();
    let layout, ready = false, backsValid = false, problem = "";
    try {
      layout = PullSheet.plan(settings());
      PullSheet.checkPair(fronts);
      ready = true;
      fronts.forEach(PullSheet.backFor);
      backsValid = true;
      if (backUp) {
        layout = PullSheet.backPlan(layout, pass().turn);
        PullSheet.checkBackFit(layout);
      }
    } catch (error) {
      problem = error.message;
      if (backUp && !layout?.turn) layout = null;
    }
    el("sheet-fit").textContent = problem || "Both 150 × 100 mm " + (backUp ? "backs" : "fronts") + " fit on " + layout.paper.name + ".";
    el("sheet-fit").dataset.error = String(Boolean(problem) && (!layout || fronts.every(Boolean)));
    el("sheet-bed").parentElement.hidden = !layout;
    if (layout) draw(layout, ready);
    for (const id of ["sheet-fronts", "sheet-layout", "sheet-back-editor", "sheet-turn", "back-ink", "open-sheet", "sample-sheet", "sample-cut"]) el(id).disabled = busy;
    el("turn-sheet").disabled = busy || (!backUp && !ready);
    el("print-sheet").disabled = busy || !ready;
    el("print-back").disabled = busy || !backUp || Boolean(problem);
    el("save-sheet").disabled = busy || !backsValid;
    el("go-run").disabled = busy || !backsValid || (backUp && Boolean(problem));
    el("check-sheet-back").disabled = el("go-run").disabled;
    el("cut-sheet").disabled = busy || !backsValid || Boolean(problem);
  }

  const slot = () => Number(document.querySelector('[name="sheet-slot"]:checked').value);
  function message(value, error = false) {
    el("sheet-message").textContent = value;
    el("sheet-message").dataset.error = String(error);
  }
  async function load(read, apply) {
    if (busy) return;
    busy = true;
    message("Opening…");
    show();
    try {
      apply(await read());
      message("");
    } catch (error) {
      message(error.message, true);
    } finally {
      busy = false;
      show();
      onLoaded?.();
    }
  }
  function replacePair(pair) {
    fronts = pair.fronts;
    setLayout(pair.layout);
    el("sheet-turn").value = pair.pass.turn;
    el("back-ink").value = String(pair.pass.ink);
  }
  function chooseFile(button, input, open) {
    el(button).onclick = () => el(input).click();
    el(input).onchange = event => {
      const file = event.target.files[0];
      event.target.value = "";
      if (file) open(file);
    };
  }
  el("sample-sheet").onclick = () => load(BayLeaves.sampleSheet, replacePair);
  el("sample-cut").onclick = () => load(BayLeaves.trimSample, pair => {
    replacePair(pair);
    backUp = false;
    if (!el("sheet-panel").hidden) cutBench.open(pair, "sheet", "front");
  });
  el("cut-sheet").onclick = () => {
    try { cutBench.open({fronts, layout: settings(), pass: pass()}, "sheet", backUp ? "back" : "front"); }
    catch (error) { message(error.message, true); }
  };
  el("check-sheet-back").onclick = () => {
    try { backCheck.open(current(), "sheet"); }
    catch (error) { message(error.message, true); }
  };
  chooseFile("open-sheet", "sheet-file", file => load(async () => {
    if (file.size > PullSheet.FILE_LIMIT) throw new Error("Choose a press sheet of at most 5 MiB.");
    let data;
    try { data = JSON.parse(await file.text()); }
    catch { throw new Error("Open a readable Second Pull .pullsheet file."); }
    return PullSheet.decode(data);
  }, replacePair));
  chooseFile("open-front", "front-file", file => {
    const target = slot();
    load(() => readEdition(file), job => { fronts[target] = PullSheet.front(job); });
  });
  el("place-card").onclick = () => {
    const prior = fronts[slot()], next = PullSheet.front(getJob(), getRun());
    if (prior?.job.pixels === next.job.pixels && prior.back) next.back = prior.back;
    fronts[slot()] = next;
    message("");
    show();
  };
  el("inspect-front").onclick = () => inspectFront(fronts[slot()].job);
  for (const radio of document.querySelectorAll('[name="sheet-slot"]')) {
    radio.onchange = () => { message(""); show(); };
  }
  el("swap-fronts").onclick = () => {
    fronts.reverse();
    message("");
    show();
  };
  el("turn-sheet").onclick = () => { backUp = !backUp; message(""); show(); };
  el("sheet-layout").oninput = el("sheet-view").onchange = el("sheet-turn").onchange = el("back-ink").onchange = () => {
    message("");
    show();
  };
  el("sheet-back-editor").oninput = () => {
    fronts[slot()].back = {credit: el("back-credit").value, lines: Number(el("back-lines").value), motif: el("back-motif").value};
    message("");
    show();
  };
  const title = () => fronts.map(({job}) => job.title).join(" and ");
  el("print-sheet").onclick = () => {
    const bytes = PullSheet.pdf(fronts, settings());
    download(new Blob([bytes], {type: "application/pdf"}), title(), "-drums.pdf");
    message("Downloaded both drum masters.");
  };
  el("print-back").onclick = () => {
    const bytes = PullSheet.backPdf(fronts, settings(), pass());
    download(new Blob([bytes], {type: "application/pdf"}), title(), "-back.pdf");
    message("Downloaded the " + pass().turn + "-edge back master for drum " + pass().ink + ".");
  };
  el("save-sheet").onclick = async () => {
    const name = title();
    try {
      const file = await PullSheet.encode(fronts, settings(), pass());
      download(new Blob([JSON.stringify(file)], {type: "application/json"}), name, ".pullsheet");
      message("Saved both fronts, their backs and the sheet turn.");
    } catch (error) {
      message(error.message, true);
    }
  };
  function current() {
    if (busy) throw new Error("Wait for the press sheet to open.");
    return PullRun.approvedSheet({fronts, layout: settings(), pass: pass()});
  }
  return {show, picture, current};
}
