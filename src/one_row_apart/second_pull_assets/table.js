"use strict";

(() => {
  const el = id => document.getElementById(id);
  const views = [...document.querySelectorAll("[data-view]")];
  const canvas = el("art");
  const ctx = canvas.getContext("2d");
  let job;
  let run;
  let view = "proof";
  let reading = null;
  let proofMode = "manual";
  let generation = 0;
  let loading = true;
  const scan = openScanBench({readImage, download, onMeasure(next) {
    reading = next;
    proofMode = "manual";
    show();
  }});

  function notice(message, error = false) {
    el("notice").textContent = message;
    el("notice").dataset.error = String(error);
  }

  function controls() {
    const locked = loading || !job;
    el("recipe").disabled = locked;
    el("output").disabled = locked;
    el("registration").disabled = locked || view !== "proof" || proofMode !== "manual";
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
    layer.replaceChildren();
    for (const [x, y, move] of [[-fromTrim, -fromTrim, offsets.upperLeft], [w + fromTrim, h + fromTrim, offsets.lowerRight]]) {
      for (const ink of ["first", "second"]) {
        const mark = document.createElement("i");
        mark.className = "ink-cross";
        mark.style.color = job.settings[ink];
        mark.style.left = 100 * (x + (ink === "second" ? move.x : 0)) / w + "%";
        mark.style.top = 100 * (y + (ink === "second" ? move.y : 0)) / h + "%";
        mark.style.width = 100 * span / w + "%";
        mark.style.height = 100 * span / h + "%";
        mark.style.setProperty("--stroke", 100 * stroke / span + "%");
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
    const offsets = view === "proof" && reading && proofMode !== "manual"
      ? PullRegistration.preview(reading, proofMode === "adjusted") : null;
    el("proof-panel").hidden = scanning;
    el("scan-panel").hidden = !scanning;
    el("registration").hidden = scanning || Boolean(offsets);
    views.forEach(button => button.setAttribute("aria-pressed", String(view === button.dataset.view)));
    controls();
    showReading(offsets);
    if (scanning) return;
    const dx = Number(el("across").value);
    const dy = Number(el("down").value);
    const original = view === "source";
    let frame = job;
    if (offsets) frame = SpotPlates.measuredProof(run, offsets.shift);
    else if (!original) frame = {width: run.width, height: run.height, pixels: SpotPlates.proof(run, view, dx, dy)};
    const {width, height, pixels} = frame;
    canvas.width = width;
    canvas.height = height;
    canvas.classList.toggle("original", original);
    canvas.style.backgroundColor = job.settings.stock;
    el("proof-panel").style.setProperty("--proof-paper", job.settings.stock);
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
    drawCrosses(offsets);
    const captions = {proof: dx || dy ? "Overprint with plate 2 displaced" : "Aligned overprint",
      first: "Plate 1 · black marks carry the first ink", second: "Plate 2 · black marks carry the second ink",
      source: "Original working picture"};
    const caption = offsets ? (proofMode === "adjusted" ? "After the press adjustment" : "As measured on the test pull") : captions[view];
    el("caption").textContent = caption;
    canvas.setAttribute("aria-label", job.title + " · " + caption);
    el("mesh").textContent = original ? width + " × " + height + " pixels" : run.width + " × " + run.height + " marks";
    el("across-mm").textContent = mm(dx);
    el("down-mm").textContent = mm(dy);
    el("across").setAttribute("aria-valuetext", mm(dx));
    el("down").setAttribute("aria-valuetext", mm(dy));
  }

  function redraw() {
    run = SpotPlates.separate(job);
    const pct = count => (100 * count / run.cells.length).toFixed(1) + "%";
    const [bare, first, second, both] = run.counts;
    for (const key of ["first", "second", "stock"]) {
      el(key + "-hex").textContent = job.settings[key].toUpperCase();
    }
    el("first-area").textContent = pct(first + both);
    el("second-area").textContent = pct(second + both);
    el("bare-area").textContent = pct(bare) + " bare";
    el("mixed-chip").style.backgroundColor = "rgb(" + run.tones[3].join(",") + ")";
    el("mixed-area").textContent = "Both inks on " + pct(both) + " of the card";
    show();
  }

  async function open(read) {
    const request = ++generation;
    loading = true;
    controls();
    notice("Opening the picture and preparing its plates…");
    try {
      const next = await read();
      if (request !== generation) return;
      job = next;
      scan.reset();
      reading = null;
      proofMode = "manual";
      view = "proof";
      el("across").value = el("down").value = "0";
      for (const [key, value] of Object.entries(job.settings)) el(key).value = String(value);
      el("title").textContent = job.title;
      const portrait = job.width < job.height;
      el("card").classList.toggle("portrait", portrait);
      el("dimensions").textContent = (job.width / 4) + " × " + (job.height / 4) + " mm  ·  " +
        (portrait ? "Portrait" : "Landscape") + " postcard";
      redraw();
      notice("");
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

  for (const [key, reader] of [["picture", picture], ["edition", edition]]) {
    const input = el(key + "-file");
    el("open-" + key).onclick = () => input.click();
    input.onchange = () => {
      const file = input.files[0];
      input.value = "";
      if (file) open(() => reader(file));
    };
  }

  views.forEach(button => button.onclick = () => {
    view = button.dataset.view;
    show();
  });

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
    const bytes = PullMasters.pdf(job, run);
    download(new Blob([bytes], {type: "application/pdf"}), job.title, "-plates.pdf");
    notice("Downloaded both aligned masters for " + job.title + ".");
  };
  el("save").onclick = async () => {
    const saved = job;
    try {
      const payload = await PullEdition.encode(saved);
      download(new Blob([JSON.stringify(payload)], {type: "application/json"}), saved.title, ".pull");
      if (job === saved) notice("Saved the picture and print settings for " + saved.title + ".");
    } catch (error) {
      if (job === saved) notice(error.message, true);
    }
  };

  open(() => PullEdition.decode(MarketOranges));
})();
