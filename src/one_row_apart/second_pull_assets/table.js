"use strict";

(() => {
  const el = id => document.getElementById(id);
  const views = [...document.querySelectorAll("[data-view]")];
  const canvas = el("art");
  const ctx = canvas.getContext("2d");
  let job;
  let run;
  let view = "proof";
  let generation = 0;
  let loading = true;

  function notice(message, error = false) {
    el("notice").textContent = message;
    el("notice").dataset.error = String(error);
  }

  function controls() {
    const locked = loading || !job;
    el("recipe").disabled = locked;
    el("output").disabled = locked;
    el("registration").disabled = locked || view !== "proof";
    views.forEach(button => { button.disabled = locked; });
  }

  function mm(cells) {
    const distance = cells * run.grain;
    return (distance > 0 ? "+" : "") + distance + " mm";
  }

  function show() {
    const dx = Number(el("across").value);
    const dy = Number(el("down").value);
    const original = view === "source";
    const width = original ? job.width : run.width;
    const height = original ? job.height : run.height;
    const pixels = original ? job.pixels : SpotPlates.proof(run, view, dx, dy);
    canvas.width = width;
    canvas.height = height;
    canvas.classList.toggle("original", original);
    canvas.style.backgroundColor = job.settings.stock;
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
    const captions = {proof: dx || dy ? "Overprint with plate 2 displaced" : "Aligned overprint",
      first: "Plate 1 · black marks carry the first ink", second: "Plate 2 · black marks carry the second ink",
      source: "Original working picture"};
    el("caption").textContent = captions[view];
    canvas.setAttribute("aria-label", job.title + " · " + captions[view]);
    el("mesh").textContent = width + " × " + height + (original ? " pixels" : " marks");
    el("across-mm").textContent = mm(dx);
    el("down-mm").textContent = mm(dy);
    el("across").setAttribute("aria-valuetext", mm(dx));
    el("down").setAttribute("aria-valuetext", mm(dy));
    views.forEach(button => button.setAttribute("aria-pressed", String(view === button.dataset.view)));
    controls();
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

  async function picture(file) {
    if (file.size > 16 * 1024 * 1024) throw new Error("Choose a picture of at most 16 MiB.");
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const starts = (...prefix) => prefix.every((value, i) => bytes[i] === value);
    const webp = String.fromCharCode(...bytes);
    if (!starts(137, 80, 78, 71, 13, 10, 26, 10) && !starts(255, 216, 255) &&
        !(webp.startsWith("RIFF") && webp.slice(8) === "WEBP")) {
      throw new Error("Open a PNG, JPEG or WebP picture.");
    }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.decoding = "async";
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error("The browser could not read this picture."));
        image.src = url;
      });
      if (image.naturalWidth * image.naturalHeight > 32_000_000) {
        throw new Error("Choose a picture of at most 32 megapixels.");
      }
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
    } finally {
      URL.revokeObjectURL(url);
    }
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
