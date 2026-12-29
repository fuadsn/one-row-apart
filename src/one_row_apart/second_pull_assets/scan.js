"use strict";

function openScanBench({readImage, download, onMeasure}) {
  const el = id => document.getElementById(id);
  const overview = el("scan-overview");
  const thumbnail = document.createElement("canvas");
  const loupe = el("scan-loupe");
  const target = el("scan-target");
  const keys = Object.keys(PullRegistration.targets);
  const partners = {upperFirst: "upperSecond", upperSecond: "upperFirst",
    lowerFirst: "lowerSecond", lowerSecond: "lowerFirst"};
  for (const key of keys) target.add(new Option(PullRegistration.targets[key], key));
  let sheet, record, aim;
  let sample = false;
  let generation = 0;

  function message(value, error = false) {
    el("scan-message").textContent = value;
    el("scan-message").dataset.error = String(error);
  }

  function draw() {
    const zoom = Number(el("scan-zoom").value);
    const w = loupe.width / zoom;
    const h = loupe.height / zoom;
    const left = aim[0] - w / 2;
    const top = aim[1] - h / 2;
    const small = overview.getContext("2d");
    small.drawImage(thumbnail, 0, 0);
    const scaleX = overview.width / record.width;
    const scaleY = overview.height / record.height;
    small.strokeStyle = "#fff";
    small.lineWidth = 5;
    small.strokeRect(left * scaleX, top * scaleY, w * scaleX, h * scaleY);
    small.strokeStyle = "#233c3a";
    small.lineWidth = 2;
    small.strokeRect(left * scaleX, top * scaleY, w * scaleX, h * scaleY);

    const pen = loupe.getContext("2d");
    pen.fillStyle = "#deded3";
    pen.fillRect(0, 0, loupe.width, loupe.height);
    pen.imageSmoothingEnabled = false;
    pen.drawImage(sheet, left, top, w, h, 0, 0, loupe.width, loupe.height);
    pen.beginPath();
    for (const [x, y] of Object.values(record.marks)) {
      const u = (x - left) * zoom, v = (y - top) * zoom;
      pen.moveTo(u + 7, v);
      pen.arc(u, v, 7, 0, 2 * Math.PI);
    }
    // Leave the intersection clear so the printed mark is visible under the sight.
    const cx = loupe.width / 2, cy = loupe.height / 2;
    for (const sign of [-1, 1]) {
      pen.moveTo(cx + sign * 12, cy);
      pen.lineTo(cx + sign * 22, cy);
      pen.moveTo(cx, cy + sign * 12);
      pen.lineTo(cx, cy + sign * 22);
    }
    pen.lineWidth = 3;
    pen.strokeStyle = "#fff";
    pen.stroke();
    pen.lineWidth = 1;
    pen.strokeStyle = "#203330";
    pen.stroke();
  }

  function aimAtTarget() {
    const key = target.value;
    const nearby = record.marks[key] || record.marks[partners[key]] || (sample && SampleScan.marks[key]);
    if (nearby) aim = [...nearby];
    loupe.setAttribute("aria-label", "Place " + PullRegistration.targets[key]);
    draw();
  }

  function update() {
    const count = Object.keys(record.marks).length;
    let scale = "";
    let reading = null;
    let error = "";
    try {
      if (record.marks.ruleStart && record.marks.ruleEnd) {
        const {pxPerMm} = PullRegistration.calibration(record);
        scale = " · " + Number(pxPerMm.toFixed(2)) + " px/mm";
      }
      if (count === keys.length) reading = PullRegistration.measure(record);
    } catch (err) {
      error = err.message;
    }
    message(error, Boolean(error));
    for (const option of target.options) {
      option.text = PullRegistration.targets[option.value] + (record.marks[option.value] ? " ✓" : "");
    }
    el("scan-progress").textContent = count + " of 6 marks" + scale;
    el("clear-marks").disabled = !count;
    onMeasure(reading);
    return !error;
  }

  function inside(x, y) {
    return [Math.max(0, Math.min(record.width - 1, x)), Math.max(0, Math.min(record.height - 1, y))];
  }

  function mark(x, y) {
    record.marks[target.value] = inside(x, y);
    if (update()) target.value = keys.find(key => !record.marks[key]) || target.value;
    aimAtTarget();
  }

  function location(canvas, event) {
    const box = canvas.getBoundingClientRect();
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
  }
  overview.onclick = event => {
    const [x, y] = location(overview, event);
    aim = inside(x * record.width, y * record.height);
    draw();
  };
  loupe.onclick = event => {
    const [x, y] = location(loupe, event);
    const zoom = Number(el("scan-zoom").value);
    mark(aim[0] + (x - 0.5) * loupe.width / zoom, aim[1] + (y - 0.5) * loupe.height / zoom);
  };
  loupe.onkeydown = event => {
    const arrows = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    if (event.key === "Enter") mark(...aim);
    else if (arrows[event.key]) {
      const [dx, dy] = arrows[event.key];
      const step = event.shiftKey ? 20 : 1;
      aim = inside(aim[0] + dx * step, aim[1] + dy * step);
      draw();
    } else return;
    event.preventDefault();
  };
  target.onchange = aimAtTarget;
  el("scan-zoom").onchange = draw;
  el("clear-marks").onclick = () => {
    record.marks = {};
    target.value = keys[0];
    update();
    aimAtTarget();
  };
  el("save-marks").onclick = () => {
    const blob = new Blob([JSON.stringify(record, null, 2)], {type: "application/json"});
    download(blob, record.scan.replace(/\.[^.]+$/, ""), "-marks.json");
  };

  async function open(file) {
    const request = ++generation;
    message("Opening the scan…");
    try {
      let image;
      if (file) image = await readImage(file, "scan", 32, 48);
      else {
        image = new Image();
        image.src = SampleScan.scan;
        await image.decode();
        if (image.naturalWidth !== SampleScan.width || image.naturalHeight !== SampleScan.height) {
          throw new Error("The sample scan does not match its readings.");
        }
      }
      if (request !== generation) return;
      sheet = image;
      sample = !file;
      record = {scan: file ? file.name : SampleScan.scan, width: image.naturalWidth, height: image.naturalHeight,
        marks: file ? {} : {...SampleScan.marks}};
      const scale = Math.min(1, 800 / Math.max(record.width, record.height));
      overview.width = thumbnail.width = Math.max(1, Math.round(record.width * scale));
      overview.height = thumbnail.height = Math.max(1, Math.round(record.height * scale));
      const pen = thumbnail.getContext("2d");
      pen.fillStyle = "#fff";
      pen.fillRect(0, 0, thumbnail.width, thumbnail.height);
      pen.drawImage(sheet, 0, 0, thumbnail.width, thumbnail.height);
      aim = [record.width / 2, record.height / 2];
      target.value = sample ? "upperFirst" : "ruleStart";
      el("scan-name").textContent = record.scan;
      el("scan-work").hidden = false;
      update();
      aimAtTarget();
    } catch (error) {
      if (request === generation) message(error.message, true);
    }
  }
  el("open-scan").onclick = () => el("scan-file").click();
  el("scan-file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file) open(file);
  };
  el("sample-scan").onclick = () => open(null);
  return {reset() {
    generation++;
    sheet = record = aim = null;
    el("scan-work").hidden = true;
    message("");
  }};
}
