"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const {format} = Crosscount;
  const storageKey = "one-row-apart.crosscount.v1";
  const history = [];
  let score = Crosscount.sideDoor(), count = 0, selected = 0;
  let passes = [], passIndex = 0, playing = false, animation = 0, drag = null;
  let revision = 0, readId = 0;

  function tell(message) { $("notice").textContent = message; }

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) score = Crosscount.read(JSON.parse(saved));
  } catch {
    tell("Opened Side Door. Use Open score to bring in a saved piece.");
  }

  const end = () => score.formations.at(-1).count;
  const currentForm = () => score.formations.find(form => form.count === count);

  function draw() {
    CrosscountFloor.draw($("floor"), score, count, selected, passes[passIndex], drag?.preview);
  }

  function button(label, handler) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.addEventListener("click", handler);
    return element;
  }

  function pause() {
    cancelAnimationFrame(animation);
    playing = false;
    $("play").textContent = "Run phrase";
  }

  function syncFormName() {
    const at = $("form-count").valueAsNumber;
    const existing = score.formations.find(form => form.count === at);
    $("form-name").value = existing?.name ?? (Number.isInteger(at) ? `Mark ${at}` : "");
    $("form-submit").textContent = existing ? "Save name" : "Add formation";
    $("remove").disabled = !existing || at === 0 || playing;
  }

  function renderPosition() {
    const [from, to] = Crosscount.legAt(score, count);
    const position = Crosscount.positionsAt(score, count)[selected];
    $("leg").textContent = from === to ? from.name : `${from.name} → ${to.name}`;
    $("count").textContent = format(count, playing ? 1 : 2);
    $("cursor").value = count;
    $("cursor").setAttribute("aria-valuetext", `Count ${format(count)}`);
    $("mark-count").textContent = `Count ${format(count)}`;
    $("mark-x").value = playing ? format(position[0]) : position[0];
    $("mark-y").value = playing ? format(position[1]) : position[1];
    $("floor-description").textContent = !playing && from.count === count
      ? `Drag ${score.cast[selected]} or tap the grid to set their mark. Each square is one metre.`
      : `${score.cast[selected]} is ${format(position[0])} m from left and ${format(position[1])} m from front. Add or select a formation to place a mark.`;
    draw();
  }

  function renderMoment() {
    const editable = !playing && Boolean(currentForm());
    for (const id of ["place", "mark-x", "mark-y"]) $(id).disabled = !editable;
    for (const id of ["form-count", "form-name", "form-submit"]) $(id).disabled = playing;
    $("form-count").value = Math.round(count);
    syncFormName();
    $("card").textContent = `Get ${score.cast[selected]}'s call card`;
    for (const child of $("cast").children) child.setAttribute("aria-pressed", Number(child.dataset.dancer) === selected);
    for (const child of $("forms").children) child.setAttribute("aria-pressed", !playing && Number(child.dataset.count) === count);
    renderPosition();
  }

  function seek(value) {
    pause();
    drag = null;
    count = Math.max(0, Math.min(end(), value));
    renderMoment();
  }

  function renderPass() {
    const list = $("passes");
    list.replaceChildren();
    if (!passes.length) {
      const clear = document.createElement("p");
      clear.className = "clear";
      clear.textContent = score.cast.length === 1 ? "Solo track · no pairs to check."
        : `All paths meet the ${format(score.spacing)} m target.`;
      list.append(clear);
      return;
    }
    const pass = passes[passIndex];
    const pair = `${score.cast[pass.a]} and ${score.cast[pass.b]}`;
    const issue = button("", () => {
      selected = pass.a;
      seek(pass.count);
    });
    issue.className = "issue";
    issue.setAttribute("aria-label", `Inspect ${pair} at count ${format(pass.count)}`);
    const text = document.createElement("span");
    text.textContent = pair;
    const data = document.createElement("span");
    data.className = "issue-data";
    data.textContent = `Count ${format(pass.count)} · ${format(pass.distance)} m apart`;
    text.append(data);
    const arrow = document.createElement("span");
    arrow.textContent = "↗";
    arrow.setAttribute("aria-hidden", "true");
    issue.append(text, arrow);
    const interval = document.createElement("p");
    interval.className = "hint";
    interval.textContent = `Inside the target from count ${format(pass.start)} to ${format(pass.end)}.`;
    list.append(issue, interval);
    if (passes.length > 1) {
      const nav = document.createElement("div");
      nav.className = "pass-nav";
      const switchPass = step => {
        passIndex += step;
        renderPass();
        draw();
      };
      const back = button("Previous pass", () => switchPass(-1));
      back.disabled = passIndex === 0;
      const next = button("Next pass", () => switchPass(1));
      next.disabled = passIndex === passes.length - 1;
      const index = document.createElement("span");
      index.textContent = `${passIndex + 1} / ${passes.length}`;
      nav.append(back, index, next);
      list.append(nav);
    }
  }

  function renderScore() {
    $("title").textContent = score.title;
    $("summary").textContent = `${score.cast.length} ${score.cast.length === 1 ? "dancer" : "dancers"} · ${end()} counts · ${score.width} × ${score.depth} m floor`;
    $("tempo-readout").textContent = `${score.tempo} counts/min`;
    $("cursor").max = end();
    $("cursor").disabled = $("play").disabled = !end();
    $("mark-x").max = score.width;
    $("mark-y").max = score.depth;
    $("target").textContent = `${format(score.spacing)} m target`;
    $("piece-name").value = score.title;
    $("tempo").value = score.tempo;
    $("spacing").value = score.spacing;
    $("undo").disabled = !history.length;
    $("forms").replaceChildren(...score.formations.map(form => {
      const chip = button(form.name, () => seek(form.count));
      chip.className = "form-chip";
      chip.dataset.count = form.count;
      chip.setAttribute("aria-label", `Count ${form.count} · ${form.name}`);
      const stamp = document.createElement("span");
      stamp.textContent = String(form.count).padStart(2, "0");
      chip.prepend(stamp);
      return chip;
    }));
    $("cast").replaceChildren(...score.cast.map((who, i) => {
      const chip = button(who, () => {
        selected = i;
        renderMoment();
      });
      chip.dataset.dancer = i;
      const dot = document.createElement("span");
      dot.className = "swatch";
      dot.style.backgroundColor = CrosscountFloor.colors[i % CrosscountFloor.colors.length];
      dot.textContent = i + 1;
      dot.setAttribute("aria-hidden", "true");
      chip.prepend(dot);
      return chip;
    }));
    passes = CrosscountSpacing.passes(score);
    passIndex = 0;
    renderPass();
    renderMoment();
  }

  function use(next, at, dancer, message) {
    pause();
    drag = null;
    score = next;
    count = Math.min(at, end());
    selected = dancer;
    revision++;
    renderScore();
    try {
      localStorage.setItem(storageKey, JSON.stringify(score));
      tell(message);
    } catch {
      tell(message + " Use Save score to keep a copy on this device.");
    }
  }

  function edit(next, at, dancer, message) {
    history.push({score, count, selected});
    if (history.length > 32) history.shift();
    use(next, at, dancer, message);
  }

  $("undo").onclick = () => {
    const last = history.pop();
    if (last) use(last.score, last.count, last.selected, "Undid the last edit.");
  };

  $("play").onclick = () => {
    if (playing) {
      pause();
      renderMoment();
      return;
    }
    drag = null;
    if (count >= end()) count = 0;
    const started = performance.now(), first = count;
    playing = true;
    $("play").textContent = "Pause phrase";
    renderMoment();
    function advance(now) {
      count = Math.min(end(), first + Math.max(0, now - started) * score.tempo / 60000);
      if (count === end()) {
        pause();
        renderMoment();
      } else {
        renderPosition();
        animation = requestAnimationFrame(advance);
      }
    }
    animation = requestAnimationFrame(advance);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && playing) seek(count);
  });
  $("cursor").oninput = event => seek(event.target.valueAsNumber);
  $("form-count").oninput = syncFormName;

  function handle(id, action) {
    $(id).addEventListener("submit", event => {
      event.preventDefault();
      try { action(); } catch (error) { tell(error.message); }
    });
  }

  handle("formation-form", () => {
    const at = $("form-count").valueAsNumber;
    const next = Crosscount.setFormation(score, at, $("form-name").value);
    edit(next, at, selected, `Set the formation at count ${at}.`);
  });
  $("remove").onclick = () => {
    const at = $("form-count").valueAsNumber;
    edit(Crosscount.removeFormation(score, at), count, selected, `Removed the formation at count ${at}.`);
  };
  function place(x, y) {
    edit(Crosscount.place(score, count, selected, x, y), count, selected,
      `Placed ${score.cast[selected]} at ${format(x)} m from left and ${format(y)} m from front on count ${count}.`);
  }
  handle("mark-form", () => place($("mark-x").valueAsNumber, $("mark-y").valueAsNumber));
  handle("settings", () => {
    const next = Crosscount.read({...score, title: $("piece-name").value, tempo: $("tempo").valueAsNumber,
      spacing: $("spacing").valueAsNumber});
    edit(next, count, selected, "Updated the rehearsal settings.");
  });

  const canvas = $("floor");
  function pointer(event) {
    const rect = canvas.getBoundingClientRect();
    return {px: event.clientX - rect.left, py: event.clientY - rect.top,
      view: CrosscountFloor.frame(rect.width, rect.height, score)};
  }
  canvas.onpointerdown = event => {
    if (event.button !== 0 || drag || playing) return;
    const {px, py, view} = pointer(event);
    const who = CrosscountFloor.hit(view, Crosscount.positionsAt(score, count), px, py, selected);
    if (who !== -1) {
      selected = who;
      renderMoment();
    } else if (px < view.left || px > view.right || py < view.top || py > view.bottom) return;
    if (!currentForm()) return;
    drag = {id: event.pointerId, px, py, who};
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const {px, py, view} = pointer(event);
    if (Math.hypot(px - drag.px, py - drag.py) < 3 && !drag.preview) return;
    drag.preview = CrosscountFloor.coordinates(view, px, py, score);
    draw();
  };
  canvas.onpointerup = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const {px, py, view} = pointer(event);
    const moved = drag.who === -1 || Boolean(drag.preview) || Math.hypot(px - drag.px, py - drag.py) >= 3;
    drag = null;
    if (moved) place(...CrosscountFloor.coordinates(view, px, py, score));
    else draw();
  };
  canvas.onlostpointercapture = canvas.onpointercancel = () => { drag = null; draw(); };
  new ResizeObserver(draw).observe(canvas);

  function filename(name) {
    return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "dance";
  }
  function download(contents, type, name) {
    const url = URL.createObjectURL(new Blob([contents], {type}));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $("save").onclick = () => download(JSON.stringify(score, null, 2), "application/json", filename(score.title) + ".crosscount.json");
  $("card").onclick = () => {
    const name = filename(score.title) + "-" + filename(score.cast[selected]) + ".html";
    download(CrosscountCalls.card(score, selected), "text/html;charset=utf-8", name);
    tell(`Prepared ${score.cast[selected]}'s offline call card.`);
  };
  $("open").onclick = () => $("file").click();
  $("file").onchange = async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const id = ++readId, before = revision;
    try {
      if (file.size > 2_000_000) throw new Error("Choose a score smaller than 2 MB.");
      const next = Crosscount.read(JSON.parse(await file.text()));
      if (id !== readId) return;
      if (revision !== before) throw new Error("The floor changed while opening the file. Choose the file again to load it.");
      edit(next, 0, 0, `Opened ${next.title}.`);
    } catch (error) {
      if (id === readId) tell(`Could not open this score. ${error.message}`);
    }
  };

  const dialog = $("new-dialog");
  $("new").onclick = () => {
    seek(count);
    $("new-form").reset();
    $("new-error").textContent = "";
    dialog.showModal();
  };
  $("cancel").onclick = () => dialog.close();
  $("new-form").onsubmit = event => {
    event.preventDefault();
    const fields = event.target.elements;
    try {
      const next = Crosscount.create({title: fields.namedItem("title").value,
        width: fields.namedItem("width").valueAsNumber, depth: fields.namedItem("depth").valueAsNumber,
        cast: fields.namedItem("cast").value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)});
      edit(next, 0, 0, `Places for ${next.title}.`);
      dialog.close();
    } catch (error) { $("new-error").textContent = error.message; }
  };
  $("sample").onclick = () => {
    edit(Crosscount.sideDoor(), 0, 0, "Opened the Side Door quartet.");
    dialog.close();
  };

  renderScore();
})();
