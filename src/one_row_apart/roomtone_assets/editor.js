"use strict";

(() => {
  const audio = RoomtoneAudio;
  const edit = RoomtoneProject;
  const el = id => document.getElementById(id);
  let piece = roomtoneDemo();
  let saved = piece;
  let cursor;
  let history = [];
  let mixBytes = null;
  let playbackUrl = null;
  let busy = false;
  let painted = {};

  function time(frames) {
    const ms = Math.round(frames * 1000 / audio.RATE);
    return Math.floor(ms / 60000) + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0")
      + "." + String(ms % 1000).padStart(3, "0");
  }

  function seconds(frames) {
    return Number.isFinite(frames) ? Number((frames / audio.RATE).toFixed(5)).toString() : "";
  }

  function note(message = "", error = false) {
    el("notice").textContent = message;
    el("notice").classList.toggle("error", error);
  }

  function node(tag, text, className) {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    if (className) item.className = className;
    return item;
  }

  function pick(cut, source = -1) {
    const clip = piece.cuts[cut];
    if (clip) source = clip.source;
    cursor = {cut, source, start: clip?.start ?? 0, end: clip?.end ?? piece.sources[source]?.pcm.length ?? 0};
  }

  function chooseButton(name, selected, action) {
    const button = node("button");
    button.type = "button";
    button.setAttribute("aria-label", name);
    button.setAttribute("aria-pressed", String(selected));
    button.addEventListener("click", action);
    return button;
  }

  function renderSequence(plan) {
    el("duration").textContent = time(plan.frames);
    el("cut-count").textContent = piece.cuts.length + (piece.cuts.length === 1 ? " cut" : " cuts");
    el("play").disabled = el("export").disabled = !plan.frames;
    el("empty-sequence").hidden = !!plan.frames;
    el("cuts").replaceChildren(...piece.cuts.map((cut, index) => {
      const {at, length} = plan.clips[index];
      const name = piece.sources[cut.source].name;
      const button = chooseButton("Cut " + (index + 1) + ", " + name, index === cursor.cut, () => {
        pick(index);
        render();
        el("clip-" + index).focus();
      });
      button.id = "clip-" + index;
      button.className = "clip";
      button.append(node("span", String(index + 1).padStart(2, "0") + " · " + time(at), "cut-time"), node("span", name));
      const item = node("li");
      item.style.flexGrow = String(length / plan.frames);
      item.append(button);
      return item;
    }));
    el("fade").value = piece.fadeMs;
    el("bed").replaceChildren(new Option("No sound bed", ""),
      ...piece.sources.map((source, i) => new Option(source.name, String(i))));
    el("bed").value = piece.bed ?? "";
    el("level").value = piece.bedLevel;
    el("level").disabled = piece.bed === null;
  }

  function renderBin() {
    el("empty-bin").hidden = !!piece.sources.length;
    el("sources").replaceChildren(...piece.sources.map((source, index) => {
      const button = chooseButton("Source " + (index + 1) + ", " + source.name,
        index === cursor.source && cursor.cut < 0, () => {
          pick(-1, index);
          render();
          el("source-" + index).focus();
        });
      button.className = "source";
      button.id = "source-" + index;
      button.append(node("span", source.name), node("span", time(source.pcm.length), "time"));
      const item = node("li");
      item.append(button);
      return item;
    }));
  }

  function drawWaveform() {
    const canvas = el("waveform");
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const pcm = piece.sources[cursor.source]?.pcm;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    if (!width || !height) return;
    if (painted.pcm === pcm && painted.width === width && painted.height === height && painted.scale === scale) return;
    painted = {pcm, width, height, scale};
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#42564d";
    ctx.fillRect(0, height / 2, width, 1);
    if (!pcm) return;
    const amplitude = height * 0.47 / 32768;
    ctx.fillStyle = "#c4e6b0";
    for (let x = 0; x < width; x++) {
      const start = Math.floor(x * pcm.length / width);
      const end = Math.max(start + 1, Math.floor((x + 1) * pcm.length / width));
      let low = 0, high = 0;
      for (let i = start; i < end; i++) {
        low = Math.min(low, pcm[i]);
        high = Math.max(high, pcm[i]);
      }
      ctx.fillRect(x, height / 2 - high * amplitude, 1, Math.max(1, (high - low) * amplitude));
    }
  }

  function showSelection() {
    const frames = piece.sources[cursor.source]?.pcm.length ?? 0;
    const valid = cursor.start >= 0 && cursor.end <= frames && cursor.start < cursor.end;
    el("selection").hidden = !valid;
    el("trim-error").hidden = !frames || valid;
    el("apply").disabled = el("audition").disabled = !valid;
    if (valid) {
      el("selection").style.left = (100 * cursor.start / frames) + "%";
      el("selection").style.width = (100 * (cursor.end - cursor.start) / frames) + "%";
    }
    el("out").setCustomValidity(frames && !valid ? "Choose an out point after the in point and within the tape." : "");
  }

  function showTimes() {
    el("in").value = seconds(cursor.start);
    el("out").value = seconds(cursor.end);
    showSelection();
  }

  function render() {
    document.title = piece.title + " · Roomtone";
    el("title").value = piece.title;
    el("save-state").textContent = piece === saved ? "Save project to take this edit with you." : "Unsaved edits";
    el("undo").disabled = history.length === 0;
    renderSequence(edit.sequence(piece));
    renderBin();
    const source = piece.sources[cursor.source];
    el("edit-mode").textContent = cursor.cut < 0 ? "Source tape" : "Editing cut " + (cursor.cut + 1);
    el("editor-title").textContent = source?.name ?? "Select a recording";
    el("source-length").textContent = source ? time(source.pcm.length) : "";
    el("trim").disabled = !source;
    el("in").max = el("out").max = seconds(source?.pcm.length ?? 0);
    el("apply").textContent = cursor.cut < 0 ? "Add cut" : "Update cut";
    el("cut-tools").hidden = cursor.cut < 0;
    el("earlier").disabled = cursor.cut <= 0;
    el("later").disabled = cursor.cut >= piece.cuts.length - 1;
    showTimes();
    drawWaveform();
  }

  function stopPlayback() {
    if (playbackUrl) {
      el("player").pause();
      el("player").removeAttribute("src");
      el("player").load();
      URL.revokeObjectURL(playbackUrl);
      playbackUrl = null;
    }
    el("listening").hidden = true;
  }

  function change(changes, next, message) {
    try {
      const revision = edit.revise(piece, changes);
      history.push({piece, cursor: {...cursor}});
      if (history.length > 24) history.shift();
      stopPlayback();
      mixBytes = null;
      piece = revision;
      if (next) pick(next.cut ?? -1, next.source);
      render();
      note(message);
    } catch (error) {
      render();
      note(error.message, true);
    }
  }

  el("undo").onclick = () => {
    const last = history.pop();
    if (!last) return;
    stopPlayback();
    mixBytes = null;
    piece = last.piece;
    cursor = last.cursor;
    render();
    note("Undid the last edit.");
  };
  el("title").onchange = () => change({title: el("title").value.trim()});
  el("fade").onchange = () => change({fadeMs: el("fade").valueAsNumber});
  el("bed").onchange = () => change({bed: el("bed").value === "" ? null : Number(el("bed").value)});
  el("level").onchange = () => change({bedLevel: el("level").valueAsNumber});
  el("in").oninput = el("out").oninput = () => {
    cursor.start = Math.round(el("in").valueAsNumber * audio.RATE);
    cursor.end = Math.round(el("out").valueAsNumber * audio.RATE);
    showSelection();
  };

  const canvas = el("waveform");
  let drag = null;
  function frameAt(event) {
    const rect = canvas.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    return Math.round(piece.sources[cursor.source].pcm.length * fraction);
  }
  canvas.onpointerdown = event => {
    if (cursor.source < 0 || !event.isPrimary || event.button !== 0) return;
    drag = frameAt(event);
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = event => {
    if (drag === null || !canvas.hasPointerCapture(event.pointerId)) return;
    const frame = frameAt(event);
    if (frame === drag) return;
    cursor.start = Math.min(drag, frame);
    cursor.end = Math.max(drag, frame);
    showTimes();
  };
  canvas.onpointerup = canvas.onlostpointercapture = () => { drag = null; };
  window.addEventListener("resize", drawWaveform);

  el("trim-form").onsubmit = event => {
    event.preventDefault();
    const cuts = [...piece.cuts];
    const at = cursor.cut < 0 ? cuts.length : cursor.cut;
    cuts[at] = {source: cursor.source, start: cursor.start, end: cursor.end};
    change({cuts}, {cut: at}, cursor.cut < 0 ? "Added cut " + (at + 1) + "." : "Updated cut " + (at + 1) + ".");
  };
  function move(distance) {
    const cuts = [...piece.cuts];
    const from = cursor.cut, to = from + distance;
    if (from < 0 || to < 0 || to >= cuts.length) return;
    [cuts[from], cuts[to]] = [cuts[to], cuts[from]];
    change({cuts}, {cut: to}, "Moved cut to position " + (to + 1) + ".");
  }
  el("earlier").onclick = () => move(-1);
  el("later").onclick = () => move(1);
  el("remove").onclick = () => {
    const cuts = piece.cuts.filter((_, i) => i !== cursor.cut);
    change({cuts}, {cut: Math.min(cursor.cut, cuts.length - 1), source: cursor.source}, "Removed cut. The source tape is in the bin.");
  };

  function master() {
    if (!mixBytes) mixBytes = audio.wave(edit.mix(piece));
    return mixBytes;
  }

  function listen(bytes, label) {
    stopPlayback();
    const url = URL.createObjectURL(new Blob([bytes], {type: "audio/wav"}));
    playbackUrl = url;
    el("player").src = url;
    el("player").setAttribute("aria-label", label);
    el("playing").textContent = label;
    el("listening").hidden = false;
    el("player").play().catch(() => {
      if (playbackUrl === url) note("Use the audio controls to start playback.");
    });
  }
  el("play").onclick = () => listen(master(), "Program mix · " + piece.title);
  el("audition").onclick = () => {
    const tape = piece.sources[cursor.source];
    listen(audio.wave(tape.pcm.subarray(cursor.start, cursor.end)), "Selection · " + tape.name);
  };

  function download(bytes, type, extension) {
    const url = URL.createObjectURL(new Blob([bytes], {type}));
    const a = node("a");
    a.href = url;
    const stem = piece.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase();
    a.download = (stem || "roomtone") + extension;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  el("export").onclick = () => {
    download(master(), "audio/wav", ".wav");
    note("Prepared the " + time(edit.sequence(piece).frames) + " WAV master.");
  };
  el("save").onclick = () => {
    download(edit.pack(piece), "application/octet-stream", ".roomtone");
    saved = piece;
    render();
    note("Prepared the project file with every source recording.");
  };

  function replace(next) {
    if (piece !== saved && !window.confirm("Discard unsaved edits to " + piece.title + "?")) return false;
    stopPlayback();
    mixBytes = null;
    piece = saved = next;
    history = [];
    pick(piece.cuts.length ? 0 : -1, piece.sources.length ? 0 : -1);
    render();
    return true;
  }
  el("new").onclick = () => {
    if (replace(edit.empty())) {
      note("Import WAV recordings to start your piece.");
      el("title").select();
    }
  };
  window.addEventListener("beforeunload", event => {
    if (piece !== saved) { event.preventDefault(); event.returnValue = ""; }
  });

  function filePicker(button, input, read) {
    const field = el(input);
    el(button).onclick = () => field.click();
    field.onchange = async () => {
      const files = Array.from(field.files);
      field.value = "";
      if (!files.length || busy) return;
      busy = true;
      el("files").inert = el("bench").inert = true;
      try {
        await read(files);
      } catch (error) {
        note(error.message, true);
      } finally {
        busy = false;
        el("files").inert = el("bench").inert = false;
      }
    };
  }
  filePicker("open", "project-file", async ([file]) => {
    if (file.size > edit.MAX_FILE) throw new Error("This file is too large for a Roomtone project.");
    const next = edit.unpack(new Uint8Array(await file.arrayBuffer()));
    if (replace(next)) note("Opened " + piece.title + " with its source tapes.");
  });
  filePicker("import", "tapes", async files => {
    const sources = [...piece.sources];
    if (sources.length + files.length > 64) throw new Error("The tape bin holds up to 64 recordings.");
    let remaining = audio.MAX_TAPE - sources.reduce((n, tape) => n + tape.pcm.length, 0);
    for (const file of files) {
      if (file.size > 128 * 1024 * 1024) throw new Error("Choose WAV files of 128 MiB or less.");
      note("Reading " + file.name + "…");
      try {
        const pcm = audio.readWave(new Uint8Array(await file.arrayBuffer()), remaining);
        const name = file.name.replace(/\.wave?$/i, "").trim().slice(0, 160) || "Recording";
        sources.push({name, pcm});
        remaining -= pcm.length;
      } catch (error) {
        throw new Error(file.name + " · " + error.message);
      }
    }
    change({sources}, {source: piece.sources.length}, "Imported " + files.length + (files.length === 1 ? " recording." : " recordings."));
  });

  pick(0);
  render();
})();
