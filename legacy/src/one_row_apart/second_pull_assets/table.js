"use strict";

(() => {
  const el = id => document.getElementById(id);
  const views = [...document.querySelectorAll("[data-view]")];
  const canvas = el("art");
  const ctx = canvas.getContext("2d");
  let job;
  let run;
  let baseFor;
  let runFor;
  let view = "proof";
  let reading = null;
  let proofMode = "manual";
  let generation = 0;
  let recipeRequest = 0;
  let loading = true;
  let probe = null;
  let shift = [0, 0];
  const scan = openScanBench({readImage, download, onMeasure(next) {
    reading = next;
    trapBench.setReading(reading);
    proofMode = "manual";
    show();
  }});
  openInkBench({readImage, download, saveRecipe, applyRecipe, sheet: () => job.settings.sheet});
  const screenBench = openScreenBench({getJob: () => job, setCrop(crop) { job = {...job, crop}; },
    openSample: () => open(() => PullEdition.decode(OrangeSlice), "screens"), apply: applyScreen, download, notice});
  const editBench = openEditBench({
    getJob: () => job, getRun: () => run, getBase: () => baseFor(job.settings.screen ?? "stipple"),
    setLayer(edits) {
      job = {...job, edits};
      notice("");
      redraw(baseFor);
    },
    openSample: () => open(openSignedPlum, "edit"),
  });
  const trapBench = openTrapBench({
    getJob: () => job, getRun: () => run, getBase: () => baseFor(job.settings.screen ?? "stipple"),
    refresh: show, openSample: () => open(HarbourFlags.open, "trap", HarbourFlags.scan),
    canUndo: editBench.canUndoTrap, undo: editBench.undoTrap,
    apply(draft, ink, mode) {
      view = mode === "first" || mode === "second" ? mode : "proof";
      proofMode = mode === "measured" ? "pull" : "manual";
      if (mode === "aligned") el("across").value = el("down").value = "0";
      editBench.commitLayer(draft.layer, "trap");
      notice("Added " + draft.count + " trap " + (draft.count === 1 ? "mark" : "marks") + " to plate " + ink + ".");
      el("art").focus({preventScroll: true});
      el("proof-panel").scrollIntoView({block: "nearest"});
    },
  });
  const backCheck = openBackRegisterBench({readImage, download, setView, notice});
  const cutBench = openCutBench({picture: run => sheetBench.picture(run, "proof"), download, setView});
  const sheetBench = openSheetBench({getJob: () => job, getRun: () => run, readEdition: edition, backCheck, cutBench,
    inspectFront: card => open(() => card), onLoaded: () => { if (view === "run") runBench.show(); }, download});
  const runBench = openRunBench({sheetBench, setView, download, readImage, saveRecipe, backCheck, cutBench});

  function notice(message, error = false) {
    el("notice").textContent = message;
    el("notice").dataset.error = String(error);
  }

  function controls() {
    const locked = loading || !job;
    el("recipe").disabled = locked;
    el("output").disabled = locked;
    el("ink-panel").inert = locked;
    el("screen-panel").inert = locked;
    el("edit-panel").inert = locked;
    el("trap-panel").inert = locked;
    el("sheet-panel").inert = el("sheet-controls").inert = locked;
    el("run-panel").inert = el("run-controls").inert = locked;
    el("duplex-panel").inert = el("duplex-controls").inert = locked;
    el("cut-panel").inert = el("cut-controls").inert = locked;
    el("registration").disabled = locked || !(view === "trap" ? trapBench.usesSliders() : view === "proof" && proofMode === "manual");
    views.forEach(button => { button.disabled = locked; });
  }

  function mm(cells) {
    const distance = cells * run.grain;
    return (distance > 0 ? "+" : "") + distance + " mm";
  }

  function drawCrosses(offsets) {
    const layer = el("proof-crosses");
    layer.hidden = !offsets;
    el("card").classList.toggle("measured", Boolean(offsets));
    if (!offsets) return;
    const {fromTrim, span, stroke} = PullMasters.cross;
    const w = run.width * run.grain, h = run.height * run.grain;
    const colours = job.settings.recipe?.colours;
    layer.classList.toggle("sampled-crosses", Boolean(colours));
    layer.replaceChildren();
    for (const [x, y, move] of [[-fromTrim, -fromTrim, offsets.upperLeft], [w + fromTrim, h + fromTrim, offsets.lowerRight]]) {
      for (const ink of ["first", "second"]) {
        const mark = document.createElement("i");
        mark.className = "ink-cross";
        mark.style.color = colours?.[ink] || job.settings[ink];
        mark.style.left = 100 * (x + (ink === "second" ? move.x : 0)) / w + "%";
        mark.style.top = 100 * (y + (ink === "second" ? move.y : 0)) / h + "%";
        mark.style.width = 100 * span / w + "%";
        mark.style.height = 100 * span / h + "%";
        mark.style.setProperty("--stroke", 100 * stroke / span + "%");
        if (colours && ink === "second") {
          // Clip the measured overlap colour to the intersection of the two crosses.
          const overlap = document.createElement("span");
          overlap.className = "ink-cross intersection";
          overlap.style.color = colours.both;
          overlap.style.left = 50 - 100 * move.x / span + "%";
          overlap.style.top = 50 - 100 * move.y / span + "%";
          mark.append(overlap);
        }
        layer.append(mark);
      }
    }
  }

  function showReading(offsets) {
    const visible = reading && (view === "scan" || view === "proof");
    el("reading").hidden = !visible;
    if (!visible) return;
    const describe = PullRegistration.describe;
    el("rule-scale").textContent = Number(reading.pxPerMm.toFixed(2)) + " px/mm";
    el("measured-shift").textContent = describe(reading.shift, "0 mm");
    el("press-move").textContent = describe(reading.adjustment, "0 mm");
    const corners = offsets || reading;
    const residual = Math.hypot(reading.upperLeft.x - reading.shift.x, reading.upperLeft.y - reading.shift.y);
    el("residual").textContent = residual >= 0.1
      ? " After this move each corner is still " + Number(residual.toFixed(1)) + " mm off centre." : "";
    el("corner-state").textContent = offsets && proofMode === "adjusted" ? "Crosses after the move" : "Crosses on the pull";
    el("upper-offset").textContent = describe(corners.upperLeft, "Centres coincide");
    el("lower-offset").textContent = describe(corners.lowerRight, "Centres coincide");
    el("preview-pull").setAttribute("aria-pressed", String(Boolean(offsets) && proofMode === "pull"));
    el("preview-move").setAttribute("aria-pressed", String(Boolean(offsets) && proofMode === "adjusted"));
    el("use-sliders").hidden = !offsets;
  }

  function show() {
    const scanning = view === "scan";
    const measuringInks = view === "inks";
    const screening = view === "screens";
    const editing = view === "edit";
    const trapping = view === "trap";
    const layingOut = view === "sheet";
    const printing = view === "run";
    const checking = view === "duplex";
    const cutting = view === "cut";
    const sheetView = layingOut || printing || checking || cutting;
    const benchOpen = scanning || measuringInks || screening || editing || trapping || sheetView;
    const offsets = view === "proof" && reading && proofMode !== "manual"
      ? PullRegistration.preview(reading, proofMode === "adjusted") : null;
    el("proof-panel").hidden = benchOpen;
    el("scan-panel").hidden = !scanning;
    el("ink-panel").hidden = !measuringInks;
    el("screen-panel").hidden = !screening;
    el("edit-panel").hidden = !editing;
    el("trap-panel").hidden = !trapping;
    el("sheet-panel").hidden = el("sheet-controls").hidden = !layingOut;
    el("run-panel").hidden = el("run-controls").hidden = !printing;
    el("duplex-panel").hidden = el("duplex-controls").hidden = !checking;
    el("cut-panel").hidden = el("cut-controls").hidden = !cutting;
    el("recipe").hidden = el("output").hidden = sheetView;
    el("title").textContent = cutting ? "At the cutter" : checking ? "Before the cut" : printing ? "Edition press run" : layingOut ? "Two-card press sheet" : job.title;
    el("dimensions").textContent = sheetView ? "Two postcards · 150 × 100 mm each" :
      (job.width / 4) + " × " + (job.height / 4) + " mm  ·  " + (job.width < job.height ? "Portrait" : "Landscape") + " postcard";
    el("registration").hidden = (trapping ? !trapBench.usesSliders() : benchOpen) || Boolean(offsets);
    const tab = cutting ? cutBench.origin : checking ? backCheck.origin : view;
    views.forEach(button => button.setAttribute("aria-pressed", String(tab === button.dataset.view)));
    controls();
    showReading(offsets);
    if (screening) screenBench.show(runFor);
    if (editing) editBench.show();
    if (layingOut) sheetBench.show();
    if (printing) runBench.show();
    const dx = Number(el("across").value);
    const dy = Number(el("down").value);
    el("across-mm").textContent = mm(dx);
    el("down-mm").textContent = mm(dy);
    el("across").setAttribute("aria-valuetext", mm(dx));
    el("down").setAttribute("aria-valuetext", mm(dy));
    if (trapping) trapBench.show(reading, {x: dx * run.grain, y: dy * run.grain});
    if (benchOpen) return;
    const original = view === "source";
    let frame = job;
    if (offsets) frame = SpotPlates.measuredProof(run, offsets.shift);
    else if (!original) frame = {width: run.width, height: run.height, pixels: SpotPlates.proof(run, view, dx, dy)};
    const {width, height, pixels} = frame;
    canvas.width = width;
    canvas.height = height;
    canvas.classList.toggle("original", original);
    const stock = PullRecipe.hex(run.tones[0]);
    canvas.style.backgroundColor = stock;
    el("proof-panel").style.setProperty("--proof-paper", stock);
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
    drawCrosses(offsets);
    const captions = {proof: dx || dy ? "Overprint with plate 2 displaced" : "Aligned overprint",
      first: "Plate 1 · black marks carry the first ink", second: "Plate 2 · black marks carry the second ink",
      source: "Original working picture"};
    const caption = offsets ? (proofMode === "adjusted" ? "After the press adjustment" : "As measured on the test pull") : captions[view];
    el("caption").textContent = caption;
    canvas.setAttribute("aria-label", job.title + " · " + caption);
    el("mesh").textContent = original ? width + " × " + height + " pixels" : run.width + " × " + run.height + " marks";
    shift = offsets ? [offsets.shift.x / run.grain, offsets.shift.y / run.grain] : [dx, dy];
    canvas.tabIndex = view === "proof" ? 0 : -1;
    if (view === "proof") canvas.setAttribute("aria-describedby", "mark-help mark-value");
    else canvas.removeAttribute("aria-describedby");
    showProbe();
  }

  function showProbe() {
    el("inspect-mark").hidden = view !== "proof";
    const sight = el("mark-sight");
    sight.hidden = view !== "proof" || !probe;
    if (sight.hidden) {
      el("mark-value").textContent = "";
      return;
    }
    // Inspect the same pixel centre the proof renderer used, even for a fractional press move.
    const px = Math.floor(probe[0] * canvas.width) + 0.5;
    const py = Math.floor(probe[1] * canvas.height) + 0.5;
    const samples = canvas.width / run.width;
    const x = px / samples, y = py / samples;
    const state = SpotPlates.stateAt(run, x, y, ...shift);
    const label = Object.values(PullRecipe.patches)[state];
    el("mark-value").textContent = label + " · " + PullRecipe.hex(run.tones[state]).toUpperCase() +
      " · mark " + (Math.floor(x) + 1) + ", " + (Math.floor(y) + 1);
    sight.style.left = 100 * px / canvas.width + "%";
    sight.style.top = 100 * py / canvas.height + "%";
  }
  function inspect(u, v) {
    const bound = (n, pixels) => Math.max(0, Math.min(n, 1 - 0.5 / pixels));
    probe = [bound(u, canvas.width), bound(v, canvas.height)];
    showProbe();
  }
  canvas.onclick = event => {
    if (view !== "proof") return;
    const box = canvas.getBoundingClientRect();
    inspect((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
  };
  canvas.onkeydown = event => {
    const moves = {Enter: [0, 0], ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    if (view !== "proof" || !moves[event.key]) return;
    const [dx, dy] = moves[event.key];
    const [u, v] = probe || [0.5, 0.5];
    inspect(u + dx / run.width, v + dy / run.height);
    event.preventDefault();
  };

  function redraw(bases = SpotPlates.screenBases(job)) {
    editBench.cancel();
    baseFor = bases;
    runFor = SpotPlates.screensFor(job, bases);
    const screen = PullScreens.choice(job.settings.screen ?? "stipple");
    run = runFor(screen.id);
    el("grain-label").textContent = screen.pitch ? "Stipple mark size" : "Mark size";
    el("card-screen").textContent = "Card screen · " + screen.name + " · " + PullScreens.spacing(screen, job.settings.grain);
    const measured = job.settings.recipe;
    const colours = measured ? measured.colours : job.settings;
    const pct = count => (100 * count / run.cells.length).toFixed(1) + "%";
    const [bare, first, second, both] = run.counts;
    for (const key of ["first", "second", "stock"]) {
      el(key).value = colours[key];
      el(key).disabled = Boolean(measured);
      el(key + "-hex").textContent = colours[key].toUpperCase();
    }
    el("first-area").textContent = pct(first + both);
    el("second-area").textContent = pct(second + both);
    el("bare-area").textContent = pct(bare) + " bare";
    el("mixed-chip").style.backgroundColor = "rgb(" + run.tones[3].join(",") + ")";
    el("mixed-area").textContent = "Both inks on " + pct(both) + " of the card";
    for (const id of ["mixed-hex", "recipe-name", "restore-swatches", "export-recipe"]) el(id).hidden = !measured;
    if (measured) {
      el("mixed-hex").textContent = colours.both.toUpperCase();
      el("recipe-name").textContent = PullRecipe.title(measured);
    }
    show();
  }

  async function open(read, initialView = "proof", samplePull) {
    const request = ++generation;
    backCheck.cancelPending();
    loading = true;
    editBench.finish();
    controls();
    notice("Opening the picture and preparing its plates…");
    try {
      const next = await read();
      if (request !== generation) return;
      editBench.reset();
      trapBench.reset();
      job = next;
      scan.reset(samplePull);
      reading = null;
      proofMode = "manual";
      view = initialView;
      probe = null;
      el("across").value = el("down").value = "0";
      for (const key of ["grain", "sheet"]) el(key).value = String(job.settings[key]);
      el("card").classList.toggle("portrait", job.width < job.height);
      redraw();
      const scanReady = !samplePull || await scan.openSample();
      if (request === generation) notice(scanReady ? "" : "The card is open. Choose Measure a pull to retry its sample scan.", !scanReady);
    } catch (error) {
      if (request === generation) notice(error.message, true);
    } finally {
      if (request === generation) {
        loading = false;
        controls();
      }
    }
  }

  async function readImage(file, kind, maxMiB, maxMegapixels) {
    if (file.size > maxMiB * 1024 * 1024) throw new Error(`Choose a ${kind} of at most ${maxMiB} MiB.`);
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const starts = (...prefix) => prefix.every((value, i) => bytes[i] === value);
    const webp = String.fromCharCode(...bytes);
    if (!starts(137, 80, 78, 71, 13, 10, 26, 10) && !starts(255, 216, 255) &&
        !(webp.startsWith("RIFF") && webp.slice(8) === "WEBP")) {
      throw new Error("Open a PNG, JPEG or WebP " + kind + ".");
    }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.decoding = "async";
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error("The browser could not read this " + kind + "."));
        image.src = url;
      });
      if (image.naturalWidth * image.naturalHeight > maxMegapixels * 1_000_000) {
        throw new Error(`Choose a ${kind} of at most ${maxMegapixels} megapixels.`);
      }
      return image;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function picture(file) {
    const image = await readImage(file, "picture", 16, 32);
    const fit = PullEdition.fit(image.naturalWidth, image.naturalHeight);
    const surface = document.createElement("canvas");
    surface.width = fit.width;
    surface.height = fit.height;
    const pen = surface.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(image, fit.x, fit.y, fit.drawWidth, fit.drawHeight);
    const pixels = pen.getImageData(0, 0, fit.width, fit.height).data;
    const title = file.name.replace(/\.[^.]+$/, "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 100);
    return PullEdition.fromPixels({title: title || "Postcard", width: fit.width, height: fit.height,
      settings: job?.settings || PullEdition.defaults}, pixels);
  }

  async function edition(file) {
    if (file.size > PullEdition.FILE_LIMIT) throw new Error("Choose an edition of at most 2 MiB.");
    let data;
    try { data = JSON.parse(await file.text()); }
    catch { throw new Error("This file does not contain a readable Second Pull edition."); }
    return PullEdition.decode(data);
  }

  function download(blob, title, suffix) {
    const link = document.createElement("a");
    const name = title.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "postcard";
    link.download = name.toLowerCase() + suffix;
    link.href = URL.createObjectURL(blob);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 3000);
  }

  function saveRecipe(recipe) {
    download(new Blob([JSON.stringify(recipe, null, 2)], {type: "application/json"}), PullRecipe.title(recipe), ".ink.json");
  }
  function applyRecipe(recipe) {
    editBench.finish();
    recipeRequest++;
    job = {...job, settings: PullEdition.settings({...job.settings, recipe})};
    if (!["screens", "edit", "trap"].includes(view)) view = "proof";
    proofMode = "manual";
    el("across").value = el("down").value = "0";
    redraw();
    notice("Separated " + job.title + " with " + PullRecipe.title(recipe) + ".");
    el({screens: "screen-panel", edit: "edit-panel", trap: "trap-panel", proof: "proof-panel"}[view]).scrollIntoView({block: "nearest"});
  }
  function applyScreen(screen) {
    job = {...job, crop: PullScreens.crop(job), settings: PullEdition.settings({...job.settings, screen})};
    view = "proof";
    proofMode = "manual";
    el("across").value = el("down").value = "0";
    redraw(baseFor);
    notice("Applied " + PullScreens.choice(screen).name + " to the whole card.");
    el("art").focus({preventScroll: true});
    el("proof-panel").scrollIntoView({block: "nearest"});
  }
  el("open-recipe").onclick = () => el("recipe-file").click();
  el("recipe-file").onchange = async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const card = generation, request = ++recipeRequest;
    try {
      if (file.size > PullRecipe.FILE_LIMIT) throw new Error("Choose an ink recipe of at most 8 KiB.");
      const recipe = PullRecipe.read(JSON.parse(await file.text()));
      if (card === generation && request === recipeRequest) applyRecipe(recipe);
    } catch (error) {
      if (card === generation && request === recipeRequest) {
        notice(error instanceof SyntaxError ? "Open a readable Second Pull ink recipe." : error.message, true);
      }
    }
  };
  el("restore-swatches").onclick = () => {
    editBench.finish();
    recipeRequest++;
    const settings = {...job.settings};
    delete settings.recipe;
    job = {...job, settings};
    redraw();
    notice("Using the ink and paper swatches for " + job.title + ".");
  };
  el("export-recipe").onclick = () => saveRecipe(job.settings.recipe);
  el("plum-branch").onclick = () => open(async () => {
    const next = await PullEdition.decode(PlumBranch);
    return {...next, settings: job?.settings || next.settings};
  });

  for (const [key, reader] of [["picture", picture], ["edition", edition]]) {
    const input = el(key + "-file");
    el("open-" + key).onclick = () => input.click();
    input.onchange = () => {
      const file = input.files[0];
      input.value = "";
      if (file) open(() => reader(file));
    };
  }

  function setView(next) {
    editBench.finish();
    if (next !== "duplex") backCheck.cancelPending();
    view = next;
    show();
  }
  views.forEach(button => button.onclick = () => setView(button.dataset.view));

  function preview(mode) {
    proofMode = mode;
    view = "proof";
    show();
    el("proof-panel").scrollIntoView({block: "nearest"});
  }
  el("preview-pull").onclick = () => preview("pull");
  el("preview-move").onclick = () => preview("adjusted");
  el("use-sliders").onclick = () => preview("manual");

  for (const key of ["first", "second", "stock", "grain", "sheet"]) {
    const control = el(key);
    const change = () => {
      const value = key === "grain" ? Number(control.value) : control.value;
      if (job.settings[key] === value) return;
      editBench.finish();
      job = {...job, settings: PullEdition.settings({...job.settings, [key]: value})};
      notice("");
      if (key === "grain") el("across").value = el("down").value = "0";
      if (key !== "sheet") redraw();
    };
    control.oninput = change;
    control.onchange = change;
  }
  el("across").oninput = el("down").oninput = show;
  el("centre").onclick = () => {
    el("across").value = el("down").value = "0";
    show();
  };
  el("print").onclick = () => {
    editBench.finish();
    const bytes = PullMasters.pdf(job, run);
    download(new Blob([bytes], {type: "application/pdf"}), job.title, "-plates.pdf");
    notice("Downloaded both aligned masters for " + job.title + ".");
  };
  el("save").onclick = async () => {
    editBench.finish();
    const saved = job;
    try {
      const payload = await PullEdition.encode(saved);
      download(new Blob([JSON.stringify(payload)], {type: "application/json"}), saved.title, ".pull");
      if (job === saved) notice(saved.edits ? "Saved the picture, print settings and edited plates for " + saved.title + "."
        : "Saved the picture and print settings for " + saved.title + ".");
    } catch (error) {
      if (job === saved) notice(error.message, true);
    }
  };

  open(() => PullEdition.decode(MarketOranges));
})();
