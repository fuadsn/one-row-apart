"use strict";

function openTrapBench({getJob, getRun, getBase, refresh, openSample, apply, canUndo, undo}) {
  const el = id => document.getElementById(id);
  const art = el("seam-art"), frame = el("seam-frame");
  const width = el("trap-width"), ink = el("trap-ink"), view = el("trap-view");
  let aim, area, draft, proposed, lastRun;

  function prepare(run) {
    if (!aim) aim = {x: run.width * run.grain / 2, y: run.height * run.grain / 2};
    if (lastRun?.grain !== run.grain) {
      width.min = width.step = String(run.grain);
      width.max = String(Math.max(run.width, run.height) * run.grain);
      width.value = String(Math.max(1, Math.round((width.valueAsNumber || 0.5) / run.grain)) * run.grain);
    }
    lastRun = run;
    area = {width: 16 / run.grain, height: 10 / run.grain};
    area.x = Math.max(0, Math.min(run.width - area.width, Math.round(aim.x / run.grain - area.width / 2)));
    area.y = Math.max(0, Math.min(run.height - area.height, Math.round(aim.y / run.grain - area.height / 2)));
    try {
      draft = PullTraps.plan(run, getJob().edits, {...aim, ink: Number(ink.value), width: width.valueAsNumber});
      proposed = PullEdits.apply(getBase(), draft.layer);
      el("trap-result").textContent = draft.seam.length * run.grain + " mm of seam · " +
        draft.count + " new " + (draft.count === 1 ? "mark" : "marks") + " on plate " + ink.value + ".";
    } catch (error) {
      draft = null;
      proposed = run;
      el("trap-result").textContent = error.message;
    }
    el("apply-trap").disabled = !draft;
    el("seam-position").textContent = "16 × 10 mm detail · aimed " + aim.x + " mm across, " + aim.y + " mm down";
    art.width = run.width;
    art.height = run.height;
    const ctx = art.getContext("2d");
    ctx.putImageData(new ImageData(SpotPlates.proof(run), run.width, run.height), 0, 0);
    if (draft) {
      ctx.beginPath();
      for (const {x, y, vertical} of draft.seam) {
        ctx.moveTo(x, y);
        ctx.lineTo(vertical ? x : x + 1, vertical ? y + 1 : y);
      }
      for (const [weight, colour] of [[1.2, "#233c3a"], [0.45, "white"]]) {
        ctx.lineWidth = weight / run.grain;
        ctx.strokeStyle = colour;
        ctx.stroke();
      }
    }
    el("seam-map").classList.toggle("portrait", run.width < run.height);
    frame.style.left = 100 * area.x / run.width + "%";
    frame.style.top = 100 * area.y / run.height + "%";
    frame.style.width = 100 * area.width / run.width + "%";
    frame.style.height = 100 * area.height / run.height + "%";
  }

  function show(reading, manualShift) {
    const run = getRun();
    if (lastRun !== run || !area) prepare(run);
    el("undo-trap").disabled = !canUndo();
    const mode = view.value;
    const shift = mode === "measured" ? reading.shift : mode === "manual" ? manualShift : {x: 0, y: 0};
    const plate = mode === "first" || mode === "second";
    el("trap-slip").textContent = plate ? "Aligned master" : "Plate 2 · " + PullRegistration.describe(shift);
    for (const [canvas, source] of [[el("trap-before"), run], [el("trap-after"), proposed]]) {
      // Sample the whole plate at each loupe pixel, including ink carried into
      // this detail by a displacement that starts outside the frame.
      const samples = 12 * run.grain;
      canvas.width = area.width * samples;
      canvas.height = area.height * samples;
      const pixels = SpotPlates.proof(source, plate ? mode : "proof", shift.x / run.grain, shift.y / run.grain, samples, area);
      canvas.getContext("2d").putImageData(new ImageData(pixels, canvas.width, canvas.height), 0, 0);
    }
  }

  function move(x, y) {
    const {width, height, grain} = getRun();
    const snap = (mm, limit) => Math.max(0, Math.min(limit, Math.round(mm / grain))) * grain;
    aim = {x: snap(x, width), y: snap(y, height)};
    area = null;
    refresh();
  }
  art.onclick = event => {
    const box = art.getBoundingClientRect(), run = getRun();
    move((event.clientX - box.left) / box.width * run.width * run.grain,
      (event.clientY - box.top) / box.height * run.height * run.grain);
  };
  art.onkeydown = event => {
    const delta = {ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
    if (!delta) return;
    const step = event.shiftKey ? 5 : getRun().grain;
    move(aim.x + step * delta[0], aim.y + step * delta[1]);
    event.preventDefault();
  };
  width.oninput = ink.onchange = () => { area = null; refresh(); };
  view.onchange = refresh;
  el("sample-trap").onclick = openSample;
  el("apply-trap").onclick = () => { if (draft) apply(draft, Number(ink.value), view.value); };
  el("undo-trap").onclick = undo;

  function setReading(reading) {
    view.querySelector('[value="measured"]').disabled = !reading;
    el("trap-reading-help").hidden = Boolean(reading);
    if (reading) view.value = "measured";
    else if (view.value === "measured") view.value = "manual";
  }
  return {
    show, setReading, usesSliders: () => view.value === "manual",
    reset() {
      aim = area = draft = proposed = lastRun = null;
      width.value = "0.5";
      ink.value = "1";
      view.value = "manual";
      setReading(null);
    },
  };
}
