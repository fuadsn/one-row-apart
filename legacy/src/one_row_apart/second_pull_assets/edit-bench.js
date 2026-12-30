"use strict";

function openEditBench({getJob, getRun, getBase, setLayer, openSample}) {
  const el = id => document.getElementById(id);
  const canvas = el("edit-art"), ctx = canvas.getContext("2d"), tip = el("brush-tip");
  const width = el("brush-width"), view = el("edit-view"), workArea = el("edit-area");
  const brushes = [...document.querySelectorAll('input[name="brush"]')];
  const undo = [], redo = [];
  let stroke = null, aim = null, frame = 0;

  function area() {
    const grid = getRun();
    if (workArea.value === "card") return {x: 0, y: 0, width: grid.width, height: grid.height};
    const {x, y} = PullScreens.crop(getJob());
    return {x: x / grid.grain, y: y / grid.grain,
      width: PullScreens.cropWidth / grid.grain, height: PullScreens.cropHeight / grid.grain};
  }

  function diameter() {
    return width.value === "mark" ? getRun().grain : Number(width.value);
  }

  function position(point) {
    aim = point;
    const box = area(), grain = getRun().grain;
    tip.hidden = !point || point[0] < box.x || point[0] >= box.x + box.width ||
      point[1] < box.y || point[1] >= box.y + box.height;
    if (tip.hidden) {
      el("edit-position").textContent = "";
      return;
    }
    const [x, y] = point;
    tip.style.left = 100 * (x + 0.5 - box.x) / box.width + "%";
    tip.style.top = 100 * (y + 0.5 - box.y) / box.height + "%";
    tip.style.width = 100 * diameter() / (box.width * grain) + "%";
    tip.style.height = 100 * diameter() / (box.height * grain) + "%";
    el("edit-position").textContent = (x + 0.5) * grain + " mm from left · " + (y + 0.5) * grain + " mm from top";
  }

  function draw() {
    // Reuse the screened base throughout the gesture, including for the
    // restore brush. Separating the photograph again would interrupt a stroke.
    let run = stroke ? PullEdits.apply(getBase(), stroke.layer) : getRun();
    if (workArea.value === "crop") run = PullScreens.cut(run, PullScreens.crop(getJob()));
    if (canvas.width !== run.width || canvas.height !== run.height) {
      canvas.width = run.width;
      canvas.height = run.height;
    }
    el("edit-card").classList.toggle("portrait", run.height > run.width);
    ctx.putImageData(new ImageData(SpotPlates.proof(run, view.value), run.width, run.height), 0, 0);
  }

  function show() {
    const tones = getRun().tones;
    for (const input of brushes) {
      const state = PullEdits.brushes[input.value] - 1;
      if (state >= 0) input.parentElement.style.setProperty("--brush-colour", PullRecipe.hex(tones[state]));
    }
    el("undo-stroke").disabled = !undo.length;
    el("redo-stroke").disabled = !redo.length;
    el("undo-stroke").textContent = "Undo " + (undo.at(-1)?.tool || "stroke");
    el("redo-stroke").textContent = "Redo " + (redo.at(-1)?.tool || "stroke");
    canvas.setAttribute("aria-label", "Paint on " + view.selectedOptions[0].textContent.toLowerCase());
    draw();
    position(aim);
  }

  function pointAt(event) {
    const rect = canvas.getBoundingClientRect(), box = area();
    return [box.x + Math.floor((event.clientX - rect.left) * box.width / rect.width),
      box.y + Math.floor((event.clientY - rect.top) * box.height / rect.height)];
  }

  function paintTo(point) {
    PullEdits.paint(stroke.layer, getRun(), stroke.last, point, stroke.width, stroke.brush, stroke.area);
    stroke.last = point;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
  }

  function start(point, pointer) {
    const job = getJob();
    stroke = {pointer, last: point, area: area(), width: diameter(), brush: brushes.find(input => input.checked).value,
      layer: job.edits ? job.edits.slice() : new Uint8Array(job.width * job.height)};
    position(point);
    paintTo(point);
  }

  function cancel() {
    if (!stroke) return;
    const {pointer} = stroke;
    stroke = null;
    cancelAnimationFrame(frame);
    frame = 0;
    if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  }

  function commitLayer(layer, tool) {
    undo.push({layer: getJob().edits, tool});
    if (undo.length > 32) undo.shift();
    redo.length = 0;
    setLayer(layer);
  }

  function finish() {
    if (!stroke) return;
    const {layer} = stroke, before = getJob().edits;
    cancel();
    if (layer.some((value, i) => value !== (before?.[i] ?? 0))) {
      commitLayer(layer.some(Boolean) ? layer : undefined, "stroke");
    } else draw();
  }

  function restore(from, to) {
    if (!from.length) return;
    cancel();
    const {tool, layer} = from.pop();
    to.push({layer: getJob().edits, tool});
    setLayer(layer);
  }

  canvas.onpointerdown = event => {
    if (event.button !== 0 || stroke) return;
    event.preventDefault();
    canvas.focus({preventScroll: true});
    canvas.setPointerCapture(event.pointerId);
    start(pointAt(event), event.pointerId);
  };
  canvas.onpointermove = event => {
    if (stroke && event.pointerId !== stroke.pointer) return;
    const point = pointAt(event);
    if (stroke) {
      const samples = event.getCoalescedEvents?.() || [];
      for (const sample of samples) paintTo(pointAt(sample));
      paintTo(point);
    }
    position(point);
  };
  canvas.onpointerup = event => {
    if (!stroke || event.pointerId !== stroke.pointer) return;
    paintTo(pointAt(event));
    finish();
  };
  canvas.onlostpointercapture = canvas.onpointercancel = event => {
    if (stroke && event.pointerId === stroke.pointer) { cancel(); draw(); }
  };
  canvas.onpointerleave = () => position(null);

  function middle() {
    const box = area();
    return [box.x + Math.floor(box.width / 2), box.y + Math.floor(box.height / 2)];
  }
  canvas.onfocus = () => position(middle());
  canvas.onblur = () => position(null);
  canvas.onkeydown = event => {
    if (event.key === "Escape" && stroke) { cancel(); draw(); return; }
    if (stroke) return;
    const point = tip.hidden ? middle() : aim;
    const delta = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
    if (delta) {
      const box = area(), step = event.shiftKey ? 5 : 1;
      position([Math.max(box.x, Math.min(box.x + box.width - 1, point[0] + step * delta[0])),
        Math.max(box.y, Math.min(box.y + box.height - 1, point[1] + step * delta[1]))]);
    } else if (event.key === "Enter" || event.key === " ") {
      start(point, null);
      finish();
    } else return;
    event.preventDefault();
  };

  for (const control of [width, view, workArea]) {
    control.onchange = () => { cancel(); position(null); show(); };
  }
  el("undo-stroke").onclick = () => restore(undo, redo);
  el("redo-stroke").onclick = () => restore(redo, undo);
  el("sample-edits").onclick = openSample;

  return {
    show, cancel, finish, commitLayer,
    canUndoTrap: () => undo.at(-1)?.tool === "trap",
    undoTrap() { if (undo.at(-1)?.tool === "trap") restore(undo, redo); },
    reset() {
      cancel();
      undo.length = redo.length = 0;
      aim = null;
      view.value = "proof";
      workArea.value = "card";
    },
  };
}
