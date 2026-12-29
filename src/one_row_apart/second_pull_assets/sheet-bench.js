"use strict";

function openSheetBench({getJob, getRun, readEdition, inspectFront, download}) {
  const el = id => document.getElementById(id);
  const art = el("sheet-art"), ctx = art.getContext("2d");
  const sides = Object.keys(PullSheet.defaults.margins);
  const images = new WeakMap();
  let fronts = [null, null], busy = false;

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

  // Use the PDF's path and text coordinates on the scaled canvas as well.
  const pen = {
    path(points, {width = 0.24} = {}) {
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) ctx.lineTo(...point);
      ctx.stroke();
    },
    text(x, y, label, size) {
      ctx.font = (size * 25.4 / 72) + "px monospace";
      ctx.fillText(label, x, y);
    },
  };

  function draw(layout, ready) {
    const {paper, printable, slots} = layout, view = el("sheet-view").value;
    const tones = fronts[0].run.tones.map(PullRecipe.hex);
    art.width = Math.round(paper.width * 4);
    art.height = Math.round(paper.height * 4);
    ctx.setTransform(art.width / paper.width, 0, 0, art.height / paper.height, 0, 0);
    ctx.fillStyle = view === "proof" ? tones[0] : "white";
    ctx.fillRect(0, 0, paper.width, paper.height);
    ctx.strokeStyle = "#82877e";
    ctx.lineWidth = 0.3;
    ctx.setLineDash([1.5, 1]);
    ctx.strokeRect(printable.x, printable.y, printable.width, printable.height);
    ctx.imageSmoothingEnabled = false;
    slots.forEach(({x, y, width, height}, i) => {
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
    const mm = value => Number(value.toFixed(2));
    el("sheet-trims").textContent = "Left trim " + mm(slots[0].x) + " mm · Top edges " +
      slots.map(slot => mm(slot.y)).join(" and ") + " mm from the head · " + layout.gutter + " mm between cuts";
    art.setAttribute("aria-label", [paper.name, el("sheet-view").selectedOptions[0].textContent,
      ...fronts.map((f, i) => (i ? "bottom " : "top ") + (f?.job.title || "empty"))].join(", "));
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
    let layout, ready = false;
    try {
      layout = PullSheet.plan(settings());
      PullSheet.checkPair(fronts);
      ready = true;
    } catch (error) {
      el("sheet-fit").textContent = error.message;
    }
    if (ready) el("sheet-fit").textContent = "Both 150 × 100 mm fronts fit on " + layout.paper.name + ".";
    el("sheet-fit").dataset.error = String(!layout || (!ready && fronts.every(Boolean)));
    el("sheet-bed").parentElement.hidden = !layout;
    if (layout) draw(layout, ready);
    for (const id of ["sheet-fronts", "sheet-layout", "open-sheet", "sample-sheet"]) el(id).disabled = busy;
    el("print-sheet").disabled = el("save-sheet").disabled = busy || !ready;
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
    }
  }
  function replacePair(pair) {
    fronts = pair.fronts;
    setLayout(pair.layout);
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
    fronts[slot()] = PullSheet.front(getJob(), getRun());
    message("");
    show();
  };
  el("inspect-front").onclick = () => inspectFront(fronts[slot()].job);
  for (const radio of document.querySelectorAll('[name="sheet-slot"]')) {
    radio.onchange = () => { el("inspect-front").disabled = !fronts[slot()]; };
  }
  el("swap-fronts").onclick = () => {
    fronts.reverse();
    message("");
    show();
  };
  el("sheet-layout").oninput = el("sheet-view").onchange = () => { message(""); show(); };
  const title = () => fronts.map(({job}) => job.title).join(" and ");
  el("print-sheet").onclick = () => {
    const bytes = PullSheet.pdf(fronts, settings());
    download(new Blob([bytes], {type: "application/pdf"}), title(), "-drums.pdf");
    message("Downloaded both drum masters.");
  };
  el("save-sheet").onclick = async () => {
    const name = title();
    try {
      const file = await PullSheet.encode(fronts, settings());
      download(new Blob([JSON.stringify(file)], {type: "application/json"}), name, ".pullsheet");
      message("Saved both approved fronts and their sheet layout.");
    } catch (error) {
      message(error.message, true);
    }
  };
  return {show};
}
