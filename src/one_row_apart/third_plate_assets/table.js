"use strict";

(() => {
  const byId = id => document.getElementById(id);
  const letters = "ABC";
  const buttons = ["plate-a", "plate-b", "plate-c"].map(byId);
  const eye = new Eyepiece(byId("sky"));
  const fields = new Map();
  let study, fieldId, active = 0, pair = false, alignStars = true, timer = null, loadNumber = 0;
  const coords = p => p ? p.x.toFixed(1) + ", " + p.y.toFixed(1) : "—";
  const signed = n => (n < 0 ? "−" : "+") + Math.abs(n).toFixed(1);

  function write(id, text) {
    if (byId(id).textContent !== text) byId(id).textContent = text;
  }
  function message(id, text) {
    write(id, text);
    byId(id).hidden = !text;
  }
  function stopBlink() {
    clearInterval(timer);
    timer = null;
  }

  const verdicts = {recovered: "Light recovered on C", empty: "Empty at the prediction",
    outside: "Beyond the detector", unaligned: "C could not be aligned",
    "field-star": "A field star at the mark", crowded: "Several lights at the mark",
    "no-candidate": "No candidate recorded"};

  function showResult(result) {
    const at = "(" + coords(result.predicted) + ")";
    const descriptions = {
      empty: "No isolated source lies within 3 px of " + at + " on the third exposure.",
      outside: "The predicted position " + at + " falls outside the third exposure.",
      unaligned: "The field stars give no reliable translation for C. The eyepiece shows its raw pixels.",
      "no-candidate": "You called no moving light on A and B. Inspect C alongside the earlier exposures.",
      crowded: "More than one source lies within 3 px of " + at + ". This measurement is inconclusive.",
      "field-star": "The light at " + coords(result.observed) + " also appears at that position on A and B.",
      recovered: "Measured at " + coords(result.observed) + ", " + result.error?.toFixed(2) + " px from the prediction.",
    };
    write("verdict", verdicts[result.status]);
    write("finding", descriptions[result.status]);
  }

  function render() {
    const view = study.views[active], frame = view.frame;
    const aligned = alignStars && Boolean(view.drift);
    const predicted = study.prediction(), result = study.result;
    const time = new Date(frame.time).toISOString();
    write("view-name", pair ? "Colour pair · A + B" : "Plate " + letters[active]);
    write("view-time", pair ? "Amber A · Blue B" : time.slice(11, 19) + " UTC");
    write("dimensions", frame.width + " × " + frame.height + " px");
    write("grid", aligned ? "Plate A grid" : "Raw detector grid");
    write("cover", result ? "Revealed" : "Covered");
    buttons.forEach((button, i) => {
      button.setAttribute("aria-pressed", String(!pair && i === active));
      button.disabled = i === 2 && !result;
    });
    byId("blink").setAttribute("aria-pressed", String(timer !== null));
    write("blink-label", timer === null ? "Blink A / B" : "Pause blink");
    document.querySelector(".blink-icon").textContent = timer === null ? "▷" : "Ⅱ";
    byId("pair").setAttribute("aria-pressed", String(pair));
    byId("aligned").checked = aligned;
    byId("aligned").disabled = pair || !view.drift;
    const reference = study.views[active === 2 ? 2 : 1];
    const drift = reference.drift;
    write("registration", drift ?
      (active === 2 ? "C" : "B") + " shift (" + signed(drift.x) + ", " + signed(drift.y) + ") px · " +
      drift.count + " guide stars · RMS " + drift.rms.toFixed(2) + " px" : "Registration unavailable on plate C.");
    write("mark-a", coords(study.marks[0]));
    write("mark-b", coords(study.marks[1]));
    write("prediction", coords(predicted));
    message("rate", predicted ? "Motion " + Math.hypot(predicted.vx, predicted.vy).toFixed(2) + " px/min on the A grid" : "");
    let guide = "Blink between A and B or open the colour pair. Click the light that jumps to mark it.";
    if (pair) guide = "Earlier light is amber, later light is blue. Click the " +
      (active === 0 ? "amber light to mark A." : "blue light to mark B.");
    else if (study.marks.some(Boolean)) guide = "Click the same moving light on plate " + letters[active] + ".";
    if (predicted) guide = "Your two marks set a constant-speed prediction. Open C to test it against the image.";
    if (result) guide = "Your observation is locked. Compare the exposures or begin another measurement.";
    write("guide", guide);
    write("mark-button", "Mark " + letters[active]);
    byId("coordinate-form").hidden = Boolean(result);
    byId("reveal").disabled = !predicted;
    byId("reveal").hidden = Boolean(result);
    byId("pass").hidden = Boolean(result) || study.marks.some(Boolean);
    byId("result").hidden = !result;
    if (result) showResult(result);
    byId("reset").hidden = !result && !study.marks.some(Boolean);
    write("reset", result ? "Start another measurement" : "Clear marks");
    eye.draw(study, active, aligned, pair);
  }

  function showField(id, observation) {
    stopBlink();
    fieldId = id;
    study = observation;
    pair = false;
    active = study.result ? 2 : (study.marks[0] && !study.marks[1] ? 1 : 0);
    alignStars = true;
    byId("field").value = id;
    byId("coordinate-form").reset();
    byId("coordinates").open = false;
    byId("practice-note").open = false;
    byId("practice-note").hidden = id === "local";
    const first = study.frames[0];
    const date = new Date(first.time).toISOString().slice(0, 10);
    write("origin", (id === "local" ? "Local FITS exposures" : "Simulated observing field") + " · " + date);
    write("title", first.object || first.name);
    study.frames.forEach((f, i) => {
      const minutes = (f.time - first.time) / 60000;
      const elapsed = new Intl.NumberFormat("en", {maximumSignificantDigits: 4}).format(minutes);
      write("time-" + letters[i].toLowerCase(), "+" + elapsed + " min");
      buttons[i].title = f.name + " · " + new Date(f.time).toISOString();
    });
    write("hint", id === "larkspur" ?
      "Look just below and left of centre. In the colour pair, the light travels up and right. For a coordinate-guided turn, try (126, 91) on A and (138, 97) on B." :
      "Look above and right of centre. The blue light has shifted down and left. For a coordinate-guided turn, try (224, 137) on A and (214, 131) on B.");
    message("notice", "");
    message("import-note", "");
    render();
  }

  function chooseField(id) {
    if (!fields.has(id)) fields.set(id, new BlinkLab.Observation(PracticeSky.field(id)));
    showField(id, fields.get(id));
  }

  function mark(point) {
    if (study.result) return;
    stopBlink();
    try {
      const source = study.mark(active, point);
      const marked = letters[active];
      if (!study.marks[1 - active]) active = 1 - active;
      byId("coordinate-form").reset();
      message("notice", "Marked " + marked + " at " + coords(source) + ".");
    } catch (error) {
      message("notice", error.message);
    }
    render();
  }

  buttons.forEach((button, i) => button.addEventListener("click", () => {
    stopBlink();
    active = i;
    pair = false;
    message("notice", "");
    render();
  }));
  byId("blink").addEventListener("click", () => {
    if (timer !== null) stopBlink();
    else {
      pair = false;
      if (active === 2) active = 0;
      byId("coordinates").open = false;
      timer = setInterval(() => { active = 1 - active; render(); }, 800);
    }
    render();
  });
  byId("pair").addEventListener("click", () => {
    stopBlink();
    pair = !pair;
    if (pair) {
      alignStars = true;
      active = study.marks[0] && !study.marks[1] ? 1 : 0;
    }
    render();
  });
  byId("aligned").addEventListener("change", e => {
    alignStars = e.target.checked;
    render();
  });
  byId("sky").addEventListener("click", e => {
    const rect = e.currentTarget.getBoundingClientRect();
    mark(eye.pointAt(e.clientX - rect.left, e.clientY - rect.top));
  });
  byId("coordinates").addEventListener("toggle", () => {
    if (byId("coordinates").open && timer !== null) { stopBlink(); render(); }
  });
  byId("coordinate-form").addEventListener("submit", e => {
    e.preventDefault();
    mark({x: byId("x").valueAsNumber, y: byId("y").valueAsNumber});
  });
  function openThird(noCandidate) {
    stopBlink();
    study.reveal({noCandidate});
    active = 2;
    pair = false;
    alignStars = true;
    message("notice", "");
    render();
  }
  byId("reveal").addEventListener("click", () => openThird(false));
  byId("pass").addEventListener("click", () => openThird(true));
  byId("reset").addEventListener("click", () => {
    study.reset();
    showField(fieldId, study);
  });

  byId("field").addEventListener("change", e => {
    loadNumber++;
    chooseField(e.target.value);
  });
  byId("load").addEventListener("click", () => byId("files").click());
  byId("files").addEventListener("change", async e => {
    const files = Array.from(e.target.files);
    e.target.value = "";
    if (!files.length) return;
    const request = ++loadNumber;
    try {
      if (files.length !== 3) throw new Error("Choose exactly three FITS images together.");
      message("import-note", "Reading three exposures…");
      const frames = await Promise.all(files.map(async file => {
        try {
          if (file.size > PlateFITS.MAX_BYTES) throw new Error("Each FITS file can be up to 16 MiB.");
          return PlateFITS.read(await file.arrayBuffer(), file.name);
        } catch (error) {
          throw new Error(file.name + " · " + error.message);
        }
      }));
      if (request !== loadNumber) return;
      const next = new BlinkLab.Observation(frames);
      if (!fields.has("local")) byId("field").add(new Option("Local FITS triplet", "local"));
      fields.set("local", next);
      showField("local", next);
    } catch (error) {
      if (request === loadNumber) message("import-note", error.message);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && timer !== null) { stopBlink(); render(); }
  });
  chooseField("larkspur");
  new ResizeObserver(() => render()).observe(byId("sky"));
})();
