"use strict";

function openInkBench({readImage, download, saveRecipe, applyRecipe, sheet}) {
  const el = id => document.getElementById(id);
  const fields = {firstInk: el("first-ink-name"), secondInk: el("second-ink-name"), stockName: el("stock-name")};
  const keys = Object.keys(PullRecipe.patches);
  let points = {}, colours = {}, selected = keys[0];
  let example = false;
  let generation = 0;
  const lens = openScanLoupe("strip", () => Object.values(points), mark);

  function names() {
    return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value.trim()]));
  }
  function message(value, error = false) {
    el("strip-message").textContent = value;
    el("strip-message").dataset.error = String(error);
  }
  function update() {
    for (const key of keys) {
      const button = el("patch-" + key);
      button.setAttribute("aria-pressed", String(key === selected));
      button.querySelector("small").textContent = colours[key]?.toUpperCase() || "Unsampled";
      button.style.setProperty("--patch", colours[key] || "transparent");
    }
    const count = Object.keys(colours).length;
    const labels = names();
    const named = Object.values(labels).every(Boolean);
    el("strip-progress").textContent = count + " of 4 patches" + (count < 4 ? " · Sample " + PullRecipe.patches[selected].toLowerCase()
      : named ? " · " + PullRecipe.title(labels) : " · Name both passes and the stock to keep this recipe.");
    el("save-strip").disabled = el("apply-strip").disabled = count < 4 || !named;
  }
  function select(key) {
    selected = key;
    lens.sight("Sample " + PullRecipe.patches[key].toLowerCase(), points[key] || (example && SampleStrip.centres[key]));
    update();
  }
  function mark(x, y) {
    try {
      colours[selected] = PullRecipe.sample(lens.readPatch(x, y));
      points[selected] = [x, y];
      message("");
      select(keys.find(key => !points[key]) || selected);
    } catch (error) {
      message(error.message, true);
    }
  }
  for (const [key, label] of Object.entries(PullRecipe.patches)) {
    const button = document.createElement("button");
    button.type = "button";
    button.id = "patch-" + key;
    button.append(label, document.createElement("small"));
    button.onclick = () => select(key);
    el("patches").append(button);
  }
  for (const field of Object.values(fields)) field.oninput = update;

  async function open(file) {
    const request = ++generation;
    message("Opening the strip scan…");
    try {
      let image;
      if (file) image = await readImage(file, "strip scan", 32, 48);
      else {
        const {width, height, rgbaDeflate} = SampleStrip;
        const pixels = await PullEdition.unpackPixels(rgbaDeflate, width * height * 4);
        image = document.createElement("canvas");
        image.width = width;
        image.height = height;
        image.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
      }
      if (request !== generation) return;
      if (!file) {
        for (const [key, field] of Object.entries(fields)) field.value = SampleStrip[key];
      }
      example = !file;
      points = {};
      colours = {};
      el("strip-name").textContent = file ? file.name : "Madder and Indigo";
      el("strip-work").hidden = false;
      lens.load(image);
      select(keys[0]);
      message(example ? "The loupe starts at each sample patch. Take four readings to make the recipe." : "");
    } catch (error) {
      if (request === generation) message(error.message, true);
    }
  }
  el("open-strip").onclick = () => el("strip-file").click();
  el("strip-file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file) open(file);
  };
  el("sample-strip").onclick = () => open(null);
  el("take-sample").onclick = lens.markCentre;
  el("print-strip").onclick = () => {
    const bytes = PullMasters.inkStrip(sheet(), names());
    download(new Blob([bytes], {type: "application/pdf"}), "ink-strip", "-masters.pdf");
    message("Downloaded the two strip masters.");
  };
  function withRecipe(action) {
    try { action(PullRecipe.create(names(), colours)); }
    catch (error) { message(error.message, true); }
  }
  el("save-strip").onclick = () => withRecipe(recipe => {
    saveRecipe(recipe);
    message("Saved " + PullRecipe.title(recipe) + ".");
  });
  el("apply-strip").onclick = () => withRecipe(applyRecipe);
}
