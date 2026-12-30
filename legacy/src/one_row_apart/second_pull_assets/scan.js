"use strict";

function openScanBench({readImage, download, onMeasure}) {
  const el = id => document.getElementById(id);
  const target = el("scan-target");
  const keys = Object.keys(PullRegistration.targets);
  const partners = {upperFirst: "upperSecond", upperSecond: "upperFirst",
    lowerFirst: "lowerSecond", lowerSecond: "lowerFirst"};
  for (const key of keys) target.add(new Option(PullRegistration.targets[key], key));
  let record;
  const lens = openScanLoupe("scan", () => Object.values(record.marks), mark);
  let sample = false;
  let example = SampleScan;
  let generation = 0;

  function message(value, error = false) {
    el("scan-message").textContent = value;
    el("scan-message").dataset.error = String(error);
  }

  function aimAtTarget() {
    const key = target.value;
    const nearby = record.marks[key] || record.marks[partners[key]] || (sample && example.marks[key]);
    lens.sight("Place " + PullRegistration.targets[key], nearby);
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

  function mark(x, y) {
    record.marks[target.value] = [x, y];
    if (update()) target.value = keys.find(key => !record.marks[key]) || target.value;
    aimAtTarget();
  }

  target.onchange = aimAtTarget;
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
    const preset = example;
    message("Opening the scan…");
    try {
      let image;
      if (file) image = await readImage(file, "scan", 32, 48);
      else {
        image = new Image();
        image.src = preset.scan;
        await image.decode();
        if (image.naturalWidth !== preset.width || image.naturalHeight !== preset.height) {
          throw new Error("The sample scan does not match its readings.");
        }
      }
      if (request !== generation) return;
      sample = !file;
      record = {scan: file ? file.name : preset.scan, width: image.naturalWidth, height: image.naturalHeight,
        marks: file ? {} : {...preset.marks}};
      lens.load(image);
      target.value = sample ? "upperFirst" : "ruleStart";
      el("scan-name").textContent = record.scan;
      el("scan-work").hidden = false;
      update();
      aimAtTarget();
      return true;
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
  return {openSample: () => open(null), reset(nextExample = SampleScan) {
    generation++;
    example = nextExample;
    lens.clear();
    record = null;
    el("scan-work").hidden = true;
    message("");
  }};
}
