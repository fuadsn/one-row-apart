"use strict";

// Lay the actual scans over one another in millimetres, read from the back.
// CSS applies the same projective map as the measuring engine, including in the loupe.
function openBackLightTable() {
  const el = id => document.getElementById(id);
  const stage = el("duplex-stage"), guides = el("duplex-guides"), detail = el("duplex-detail");
  const corners = BackRegistration.corners;
  corners.forEach((name, i) => detail.add(new Option(name + " cross", String(i))));
  let reading, record, images, adjusted;

  function placeImage(side, box, scale) {
    const img = images[side], front = side === "front";
    const {width, height} = reading.paper;
    const flipX = front && record.turn === "long", flipY = front && record.turn === "short";
    const dx = flipX ? width : 0, dy = flipY ? height : 0;
    const move = !front && adjusted ? reading.adjustment : {x: 0, y: 0};
    const [a,b,c, d,e,f, g,h,i] = reading[side].fromScan;
    const sx = (flipX ? -width : width) * scale, sy = (flipY ? -height : height) * scale;
    const tx = (dx + move.x - box.x) * scale, ty = (dy + move.y - box.y) * scale;
    // CSS matrix3d is column-major. The last row divides by the perspective weight.
    const matrix = [sx*a + tx*g, sy*d + ty*g, 0, g, sx*b + tx*h, sy*e + ty*h, 0, h,
      0, 0, 1, 0, sx*c + tx*i, sy*f + ty*i, 0, i];
    img.style.transform = "matrix3d(" + matrix.join(",") + ")";
    img.hidden = front && !el("duplex-show-front").checked;
  }

  function draw() {
    if (!reading || !stage.clientWidth) return;
    const whole = detail.value === "sheet";
    const [x, y] = whole ? [0, 0] : reading.targets[Number(detail.value)];
    const box = whole ? {x: 0, y: 0, ...reading.paper} : {x: x - 12, y: y - 8, width: 24, height: 16};
    stage.dataset.detail = String(!whole);
    stage.style.aspectRatio = box.width + " / " + box.height;
    const cssWidth = stage.getBoundingClientRect().width, scale = cssWidth / box.width;
    for (const side of ["back", "front"]) placeImage(side, box, scale);
    const pxPerMm = scale * Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(box.width * pxPerMm), height = Math.round(box.height * pxPerMm);
    if (guides.width !== width) guides.width = width;
    if (guides.height !== height) guides.height = height;
    const ctx = guides.getContext("2d");
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(pxPerMm, 0, 0, pxPerMm, -box.x * pxPerMm, -box.y * pxPerMm);
    ctx.lineWidth = Math.max(0.13, 1.25 / scale);
    ctx.strokeStyle = "#006962";
    ctx.setLineDash(whole ? [2.1, 1.2] : [0.85, 0.55]);
    ctx.beginPath();
    for (const [first, ...rest] of reading.cuts) {
      ctx.moveTo(...first);
      rest.forEach(p => ctx.lineTo(...p));
      ctx.closePath();
    }
    const arm = PullMasters.cross.span / 2;
    for (const [u, v] of reading.targets) {
      ctx.moveTo(u - arm, v); ctx.lineTo(u + arm, v);
      ctx.moveTo(u, v - arm); ctx.lineTo(u, v + arm);
    }
    ctx.stroke();
    const move = adjusted ? reading.adjustment : {x: 0, y: 0};
    ctx.setLineDash([]);
    ctx.strokeStyle = "#af3c24";
    ctx.beginPath();
    for (const [u, v] of reading.back.crosses) {
      ctx.moveTo(u + move.x + 1.6, v + move.y);
      ctx.arc(u + move.x, v + move.y, 1.6, 0, 2 * Math.PI);
    }
    ctx.stroke();
    stage.setAttribute("aria-label", (whole ? "Whole sheet" : corners[Number(detail.value)] + " cross") +
      " seen from the back, " + (adjusted ? "after the proposed move" : "as printed"));
  }

  new ResizeObserver(draw).observe(stage);
  detail.onchange = el("duplex-show-front").onchange = draw;
  return function show(result, marks, scans, preview) {
    reading = result; record = marks; images = scans; adjusted = preview;
    if (!reading) { stage.replaceChildren(guides); return; }
    if (images.back.parentElement !== stage || images.front.parentElement !== stage) {
      stage.replaceChildren(images.back, images.front, guides);
    }
    for (const side of ["back", "front"]) {
      const img = images[side];
      img.className = "duplex-" + side;
      img.alt = "";
      img.style.clipPath = "polygon(" + record[side].paper.map(([x, y]) =>
        (100 * x / img.naturalWidth) + "% " + (100 * y / img.naturalHeight) + "%").join(",") + ")";
    }
    draw();
  };
}

function openBackRegisterBench({readImage, download, setView, notice}) {
  const el = id => document.getElementById(id);
  const sides = ["front", "back"], corners = BackRegistration.corners;
  const groups = ["paper", "crosses"];
  const target = el("duplex-target"), face = el("duplex-face");
  for (const kind of [" paper corner", " outer cross"]) {
    for (const corner of corners) target.add(new Option(corner + kind, String(target.options.length)));
  }
  const labels = [...target.options].map(o => o.text);
  const showLightTable = openBackLightTable();
  let record, work, images = {}, reading, adjusted = false, origin = "sheet", session = 0;
  const requests = {front: 0, back: 0};
  const scan = () => record[face.value];
  const points = value => value ? [...value.paper, ...value.crosses] : [];
  const lens = openScanLoupe("duplex", () => points(scan()).filter(Boolean), mark, true);
  const empty = () => Array(4).fill(null);
  const describe = PullRegistration.describe;

  function message(text, error = false) {
    el("duplex-message").textContent = text;
    el("duplex-message").dataset.error = String(error);
  }

  function update() {
    const layout = PullSheet.plan(record.layout);
    const reverse = PullSheet.backPlan(layout, record.turn);
    el("duplex-job").textContent = layout.paper.name + " · " + record.turn + "-edge turn (" + PullSheet.turns[record.turn] + ")";
    el("duplex-pairing").textContent = "Back, top to bottom · " + reverse.slots.map(s => record.titles[s.frontIndex]).join(" / ");
    el("leave-duplex").textContent = origin === "run" ? "Return to press run" : "Return to press sheet";
    const counts = sides.map(side => points(record[side]).filter(Boolean).length);
    el("duplex-progress").textContent = "Front " + counts[0] + " of 8 · Back " + counts[1] + " of 8";
    reading = null;
    let problem = "";
    try {
      if (counts.every(n => n === 8)) {
        reading = BackRegistration.measure(record);
      } else {
        for (const side of sides) {
          const data = record[side];
          if (!data?.paper.every(Boolean)) continue;
          const label = side === "front" ? "Front" : "Back";
          if (data.crosses.every(Boolean)) BackRegistration.readFace(data, layout.paper, label);
          else BackRegistration.paperMap(data);
        }
      }
    } catch (error) { problem = error.message; }
    message(problem, Boolean(problem));
    el("duplex-proof").hidden = el("duplex-result").hidden = !reading;
    showLightTable(reading, record, images, adjusted);
    if (!reading) return !problem;
    el("duplex-shift").textContent = describe(reading.shift);
    el("duplex-move").textContent = describe(reading.adjustment, "No move");
    el("duplex-preview").textContent = adjusted ? "Show as printed" : "Preview press move";
    el("duplex-preview").setAttribute("aria-pressed", String(adjusted));
    el("duplex-corner-title").textContent = adjusted ? "Crosses after the move" : "Crosses as printed";
    const rows = el("duplex-offsets");
    rows.replaceChildren();
    (adjusted ? reading.residuals : reading.offsets).forEach((p, i) => {
      const row = document.createElement("div"), dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = corners[i]; dd.textContent = describe(p);
      row.append(dt, dd); rows.append(row);
    });
    const worst = Math.max(...reading.residuals.map(p => Math.hypot(p.x, p.y)));
    el("duplex-residual").textContent = worst < 1e-8 ? "All four crosses meet after the move." :
      "The largest corner error after this move is " + (worst < 0.05 ? "under 0.1" : Number(worst.toFixed(1))) + " mm.";
    return true;
  }

  function aim() {
    const data = scan(), n = Number(target.value);
    let position = points(data)[n];
    if (!position && n >= 4 && data.paper.every(Boolean)) {
      try {
        const layout = PullSheet.plan(record.layout);
        const plan = face.value === "front" ? layout : PullSheet.backPlan(layout, record.turn);
        const [x, y] = BackRegistration.rectangle(PullSheet.crossFrame(plan))[n - 4];
        position = BackRegistration.project(BackRegistration.paperMap(data).toScan, [x / layout.paper.width, y / layout.paper.height]);
      } catch { /* The paper corners can be re-sighted in any order. */ }
    }
    lens.sight(labels[n], position);
  }

  function chooseFace(side) {
    face.value = side;
    const data = scan(), marked = points(data);
    for (const option of face.options) option.disabled = !images[option.value];
    el("duplex-work").hidden = !data;
    if (!data) { lens.clear(); return; }
    el("duplex-scan-name").textContent = data.name;
    lens.load(images[side]);
    marked.forEach((p, i) => { target.options[i].text = labels[i] + (p ? " ✓" : ""); });
    const next = marked.indexOf(null);
    target.selectedIndex = next < 0 ? 4 : next;
    el("clear-duplex-face").disabled = !marked.some(Boolean);
    aim();
  }

  function mark(x, y) {
    const n = target.selectedIndex, side = face.value, data = scan();
    const wasComplete = Boolean(reading);
    data[groups[Math.floor(n / 4)]][n % 4] = [x, y];
    target.options[n].text = labels[n] + " ✓";
    el("clear-duplex-face").disabled = false;
    adjusted = false;
    if (update()) {
      const next = points(data).indexOf(null);
      const other = side === "front" ? "back" : "front";
      if (next >= 0) target.selectedIndex = next;
      else if (record[other] && points(record[other]).includes(null)) { chooseFace(other); return; }
      else if (reading && !wasComplete) el("duplex-marking").open = false;
    }
    aim();
  }

  function enter() {
    adjusted = false;
    el("duplex-detail").value = "sheet";
    el("duplex-show-front").checked = true;
    setView("duplex");
    chooseFace(record.front || !record.back ? "front" : "back");
    update();
    el("duplex-marking").open = !reading;
  }

  function open(sheet, parent) {
    session++;
    origin = parent;
    const same = work && sheet.fronts.every((front, i) => front.job === work.jobs[i]) &&
      sheet.pass.turn === work.record.turn && JSON.stringify(sheet.layout) === JSON.stringify(work.record.layout);
    if (!same) {
      const jobs = sheet.fronts.map(front => front.job);
      work = {jobs, images: {}, record: {format: BackRegistration.format, version: 1,
        titles: jobs.map(job => job.title), layout: sheet.layout, turn: sheet.pass.turn, front: null, back: null}};
    }
    record = work.record;
    images = work.images;
    enter();
  }

  async function sample() {
    const check = ++session;
    try {
      const pair = await Promise.all(sides.map(async side => {
        const img = new Image(), data = BackRegisterSample[side];
        img.src = data.name;
        await img.decode();
        if (img.naturalWidth !== data.width || img.naturalHeight !== data.height) throw new Error("The sample scan dimensions do not match the readings.");
        return [side, img];
      }));
      if (check !== session) return;
      origin = "sheet";
      record = structuredClone(BackRegisterSample);
      images = Object.fromEntries(pair);
      enter();
    } catch (error) { if (check === session) notice(error.message, true); }
  }

  for (const side of sides) {
    const input = el("duplex-" + side + "-file");
    el("open-duplex-" + side).onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      const check = session, request = ++requests[side];
      message("Opening the " + side + " scan…");
      try {
        const img = await readImage(file, side + " scan", 32, 32);
        if (session !== check || requests[side] !== request) return;
        images[side] = img;
        record[side] = {name: file.name, width: img.naturalWidth, height: img.naturalHeight, paper: empty(), crosses: empty()};
        adjusted = false;
        chooseFace(side);
        update();
      } catch (error) { if (session === check && requests[side] === request) message(error.message, true); }
    };
  }
  el("clear-duplex-face").onclick = () => {
    scan().paper = empty(); scan().crosses = empty();
    adjusted = false;
    chooseFace(face.value);
    update();
  };
  target.onchange = aim;
  face.onchange = () => chooseFace(face.value);
  el("duplex-preview").onclick = () => { adjusted = !adjusted; update(); };
  el("save-duplex").onclick = () => download(new Blob([JSON.stringify(record, null, 2)],
    {type: "application/json"}), record.titles.join(" and "), "-back-readings.json");
  el("leave-duplex").onclick = () => setView(origin);
  el("sample-back-register").onclick = sample;
  return {open, cancelPending() { session++; }, get origin() { return origin; }};
}
