"use strict";

function openScreenBench({getJob, setCrop, openSample, apply, download, notice}) {
  const el = id => document.getElementById(id);
  const art = el("crop-art"), box = el("crop-box");
  const {cropWidth, cropHeight} = PullScreens;
  const samples = PullScreens.choices.map(screen => {
    const label = el("trial-template").content.firstElementChild.cloneNode(true);
    const radio = label.querySelector("input");
    radio.value = screen.id;
    label.querySelector("strong").textContent = screen.letter + " · " + screen.name;
    el("screen-trials").append(label);
    return {radio, canvas: label.querySelector("canvas"), detail: label.querySelector("small")};
  });
  let runFor, trials;

  function draw(canvas, pixels, width, height) {
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
  }

  function showCrop() {
    const job = getJob();
    const {x, y} = PullScreens.crop(job);
    const w = job.width / 4, h = job.height / 4;
    box.style.left = 100 * x / w + "%";
    box.style.top = 100 * y / h + "%";
    box.style.width = 100 * cropWidth / w + "%";
    box.style.height = 100 * cropHeight / h + "%";
    el("crop-position").textContent = x + " mm from left · " + y + " mm from top";
    trials = SpotPlates.trials(job, runFor);
    trials.forEach(({run}, i) => draw(samples[i].canvas, SpotPlates.proof(run), run.width, run.height));
  }

  function move(x, y) {
    const job = getJob();
    const left = Math.max(0, Math.min(job.width / 4 - cropWidth, Math.round(x)));
    const top = Math.max(0, Math.min(job.height / 4 - cropHeight, Math.round(y)));
    setCrop({x: left, y: top});
    showCrop();
  }

  art.onclick = event => {
    const job = getJob(), rect = art.getBoundingClientRect();
    move((event.clientX - rect.left) / rect.width * job.width / 4 - cropWidth / 2,
      (event.clientY - rect.top) / rect.height * job.height / 4 - cropHeight / 2);
  };
  art.onkeydown = event => {
    const direction = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
    if (!direction) return;
    const {x, y} = PullScreens.crop(getJob());
    const step = event.shiftKey ? 5 : 1;
    move(x + direction[0] * step, y + direction[1] * step);
    event.preventDefault();
  };
  el("sample-crop").onclick = openSample;
  el("apply-screen").onclick = () => apply(samples.find(({radio}) => radio.checked).radio.value);
  el("print-trials").onclick = () => {
    const job = getJob();
    const bytes = PullMasters.screenStrip(job, trials);
    download(new Blob([bytes], {type: "application/pdf"}), job.title, "-proof-strip.pdf");
    notice("Downloaded the three trials for " + job.title + " on two registered masters.");
  };

  return {show(nextRunFor) {
    if (runFor !== nextRunFor) {
      runFor = nextRunFor;
      const job = getJob();
      const {recipe, screen = "stipple", grain, stock} = job.settings;
      draw(art, job.pixels, job.width, job.height);
      art.style.backgroundColor = recipe?.colours.stock || stock;
      el("crop-map").classList.toggle("portrait", job.height > job.width);
      el("screen-recipe").textContent = recipe ? PullRecipe.title(recipe)
        : "Using swatch estimates. Open a recipe under Ink & stock to use measured colours.";
      samples.forEach(({radio, detail}, i) => {
        radio.checked = radio.value === screen;
        detail.textContent = PullScreens.spacing(PullScreens.choices[i], grain);
      });
    }
    showCrop();
  }};
}
