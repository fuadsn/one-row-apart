"use strict";

(() => {
  const drafts = ShuttleDraft;
  const loom = ShuttleLoom;
  const el = id => document.getElementById(id);
  const tabKey = "shuttleloom.bench.v1";
  const history = [];
  let project = loom.create(drafts.starter("twill"));
  let mode = "draft";
  let grid = "warp";
  let workingYarn = 0;
  let structure = false;
  let highlight = null;
  let dirty = false;

  function node(tag, text) {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    return item;
  }

  function pressed(button, selected) {
    button.setAttribute("aria-pressed", String(selected));
  }

  function button(name, id, click) {
    const item = node("button");
    item.id = id;
    item.type = "button";
    item.title = name;
    item.setAttribute("aria-label", name);
    item.addEventListener("click", click);
    return item;
  }

  function note(message = "", error = false) {
    el("notice").textContent = message;
    el("notice").classList.toggle("error", error);
  }

  function storageUnavailable() {
    el("storage-note").textContent = "Tab storage is unavailable. Save a project before reloading or closing.";
  }

  function keep(next) {
    project = next;
    dirty = true;
    try { sessionStorage.setItem(tabKey, JSON.stringify(project)); }
    catch { storageUnavailable(); }
    note();
    render();
  }

  function edit(next) {
    try {
      const draft = drafts.readDraft(next);
      if (JSON.stringify(project.draft) === JSON.stringify(draft)) {
        render();
        return;
      }
      history.push(project.draft);
      if (history.length > 40) history.shift();
      keep({...project, draft});
    } catch (error) {
      render();
      note(error.message, true);
    }
  }

  function editStep(index, changes) {
    const steps = project.draft[grid].slice();
    steps[index] = {...steps[index], ...changes};
    edit({...project.draft, [grid]: steps});
  }

  function setPeg(index, number) {
    const draft = project.draft;
    if (grid !== "tieup") {
      editStep(index, {[grid === "warp" ? "shaft" : "treadle"]: number});
      return;
    }
    const ties = draft.tieup.slice();
    const shafts = ties[index];
    ties[index] = shafts.includes(number) ? shafts.filter(s => s !== number) : [...shafts, number];
    edit({...draft, tieup: ties});
  }

  function chip(yarn) {
    const item = node("span");
    item.className = "chip";
    item.style.backgroundColor = yarn.color;
    return item;
  }

  function yarnLetter(index) {
    return "ABCD"[index];
  }

  function labelInk(color) {
    const [r, g, b] = color.slice(1).match(/../g).map(channel => parseInt(channel, 16));
    return .299 * r + .587 * g + .114 * b > 145 ? "#172923" : "#ffffff";
  }

  function buildGrid(count, unit, axis) {
    const table = el("chart");
    table.replaceChildren();
    table.dataset.grid = grid;
    table.dataset.count = count;
    table.setAttribute("aria-label", {warp: "Threading grid", tieup: "Tie-up grid", weft: "Treadling grid"}[grid]);
    const headings = table.createTHead().insertRow();
    headings.append(node("th", unit));
    for (let i = 0; i < count; i++) {
      const heading = node("th", i + 1);
      heading.scope = "col";
      headings.append(heading);
    }
    const body = table.createTBody();
    for (const number of [4, 3, 2, 1]) {
      const row = body.insertRow();
      const label = node("th", (grid === "weft" ? "T" : "S") + number);
      label.scope = "row";
      row.append(label);
      for (let i = 0; i < count; i++) {
        const peg = button(`${unit} ${i + 1}, ${axis} ${number}`, `peg-${i}-${number}`, () => setPeg(i, number));
        peg.className = "peg";
        row.insertCell().append(peg);
      }
    }
    if (grid !== "tieup") {
      const row = body.insertRow();
      row.append(node("th", "Yarn"));
      for (let i = 0; i < count; i++) {
        const swatch = button("Apply yarn", "thread-yarn-" + i, () => editStep(i, {yarn: workingYarn}));
        swatch.className = "thread-yarn";
        row.insertCell().append(swatch);
      }
    }
  }

  function chart(draft) {
    const tie = grid === "tieup";
    const weft = grid === "weft";
    const columns = draft[grid];
    const unit = tie ? "Treadle" : weft ? "Pick" : "End";
    const axis = weft ? "treadle" : "shaft";
    for (const tab of ["warp", "tieup", "weft"]) pressed(el("tab-" + tab), tab === grid);
    el("grid-help").textContent = tie ? "Connect each treadle to the shafts it raises."
      : `Choose a ${axis} for each ${unit.toLowerCase()}. Click a yarn square to apply the selected yarn.`;

    // Preserve button focus and pending clicks when a text field commits on blur.
    const {dataset} = el("chart");
    if (dataset.grid !== grid || Number(dataset.count) !== columns.length) buildGrid(columns.length, unit, axis);
    columns.forEach((step, i) => {
      for (const number of drafts.SHAFTS) {
        pressed(el(`peg-${i}-${number}`), tie ? step.includes(number) : step[axis] === number);
      }
      if (tie) return;
      const yarn = draft.yarns[step.yarn];
      const swatch = el("thread-yarn-" + i);
      swatch.title = `${unit} ${i + 1} yarn: ${yarn.name}. Apply ${draft.yarns[workingYarn].name}`;
      swatch.setAttribute("aria-label", swatch.title);
      swatch.textContent = yarnLetter(step.yarn);
      swatch.style.backgroundColor = yarn.color;
      swatch.style.color = labelInk(yarn.color);
    });

    el("length-actions").hidden = tie;
    if (tie) return;
    el("add-step").textContent = "Add " + unit.toLowerCase();
    el("remove-step").textContent = "Remove last " + unit.toLowerCase();
    el("add-step").disabled = columns.length >= drafts.MAX_STEPS;
    el("remove-step").disabled = columns.length <= 1;
  }

  function palette(draft) {
    draft.yarns.forEach((yarn, index) => {
      const id = "yarn-" + index;
      let choice = el(id);
      if (!choice) {
        choice = button("Use yarn", id, () => { workingYarn = index; render(); });
        el("palette").append(choice);
      }
      choice.title = "Use " + yarn.name;
      choice.setAttribute("aria-label", choice.title);
      pressed(choice, workingYarn === index);
      choice.replaceChildren(chip(yarn), document.createTextNode(yarnLetter(index) + " · " + yarn.name));
    });
    el("yarn-name").value = draft.yarns[workingYarn].name;
    el("yarn-color").value = draft.yarns[workingYarn].color;
  }

  function quantity(n, unit) {
    return n + " " + unit + (n === 1 ? "" : "s");
  }

  function preview(draft) {
    const cloth = drafts.drawdown(draft);
    el("dimensions").textContent = quantity(cloth.ends.length, "end") + " × " + quantity(cloth.picks.length, "pick");
    el("cloth-key").textContent = structure ? "Dark = raised warp · first pick at the bottom" : "Face up · first pick at the bottom";
    pressed(el("view-yarn"), !structure);
    pressed(el("view-structure"), structure);
    for (const direction of ["warp", "weft"]) {
      const length = cloth.floats[direction]?.length ?? 0;
      const control = el(direction + "-float");
      if (highlight === direction && !length) highlight = null;
      pressed(control, highlight === direction);
      control.disabled = !length;
      el(direction + "-length").textContent = quantity(length, direction === "warp" ? "pick" : "end");
    }
    const run = cloth.floats[highlight];
    let position = "Select a float to see where it crosses the cloth.";
    if (highlight === "warp") position = `End ${run.end + 1}, from pick ${run.pick + 1} through ${run.pick + run.length}.`;
    if (highlight === "weft") position = `Pick ${run.pick + 1}, from end ${run.end + 1} through ${run.end + run.length}.`;
    el("float-position").textContent = position;
    ShuttleCloth.paint(el("cloth"), draft, cloth, structure, highlight);
  }

  function draftView() {
    const draft = project.draft;
    el("title").value = draft.title;
    el("undo-edit").disabled = !history.length;
    el("across").value = draft.across;
    el("along").value = draft.along;
    preview(draft);
    chart(draft);
    palette(draft);
  }

  function setup(draft) {
    const {ends, heddles, yarnEnds} = loom.warpPlan(draft);
    el("thread-order").textContent = `Thread left to right. Work these ${quantity(draft.warp.length, "end")} ${quantity(draft.across, "time")} for ${quantity(ends, "end")}.`;
    el("threading").replaceChildren(...draft.warp.map(({shaft, yarn}, i) => {
      const end = node("li");
      end.style.borderTopColor = draft.yarns[yarn].color;
      end.append(node("small", "End " + (i + 1)), node("b", "Shaft " + shaft), node("span", draft.yarns[yarn].name));
      return end;
    }));
    const used = draft.yarns.flatMap((yarn, i) => yarnEnds[i] ? [`${yarn.name} ${yarnEnds[i]}`] : []);
    el("end-counts").textContent = "Ends by yarn · " + used.join(" / ");
    el("heddle-counts").textContent = "Heddles · " + heddles.map((count, i) => `S${i + 1} × ${count}`).join(" / ");
    el("ties").replaceChildren(...draft.tieup.map((shafts, i) => {
      const tr = node("tr");
      tr.append(node("td", i + 1), node("td", shafts.join(" + ") || "Untied"));
      return tr;
    }));
  }

  function loomView() {
    const piece = project.onLoom;
    const draft = piece?.draft ?? project.draft;
    const total = draft.weft.length * draft.along;
    const woven = piece?.woven ?? 0;
    const cue = piece && loom.cue(piece);
    el("loom-label").textContent = piece ? "Piece on the loom" : "Loom setup";
    el("loom-title").textContent = draft.title;
    el("clear-piece").hidden = !piece;
    el("woven").max = total;
    el("woven").value = woven;
    el("progress-text").textContent = `${woven} of ${total} picks woven`;
    el("start").hidden = !!piece;
    el("mark").hidden = !cue;
    el("undo-pick").hidden = !piece;
    el("undo-pick").disabled = !woven;
    el("cue-yarn").hidden = !cue;
    const problem = piece ? "" : drafts.shedProblem(draft);
    el("shed-problem").textContent = problem;
    el("start").disabled = !!problem;
    if (!piece) {
      el("cue-count").textContent = "Before the first pick";
      el("cue-title").textContent = "Dress the loom";
      el("cue-detail").textContent = "Thread the warp and set the treadle ties. Start weaving to fix this draft to the piece.";
    } else if (cue) {
      el("cue-count").textContent = `Pick ${cue.number} of ${cue.total} · Repeat ${cue.repeat} of ${draft.along}`;
      el("cue-title").textContent = "Treadle " + cue.treadle;
      el("cue-detail").textContent = "Raise " + (cue.shafts.length === 1 ? "shaft " : "shafts ") + cue.shafts.join(" + ");
      el("cue-swatch").style.backgroundColor = cue.yarn.color;
      el("cue-yarn-name").textContent = "Weft · " + cue.yarn.name;
    } else {
      el("cue-count").textContent = "Last pick woven";
      el("cue-title").textContent = "Piece complete";
      el("cue-detail").textContent = "Save this project to keep the finished piece, or clear the loom for the next draft.";
    }
    setup(draft);
  }

  function render() {
    const focus = document.activeElement;
    const drafting = mode === "draft";
    pressed(el("mode-draft"), drafting);
    pressed(el("mode-loom"), !drafting);
    el("draft-view").hidden = !drafting;
    el("loom-view").hidden = drafting;
    if (drafting) draftView();
    else loomView();
    if (focus?.id && !focus.isConnected) el(focus.id)?.focus({preventScroll: true});
  }

  for (const view of ["draft", "loom"]) {
    el("mode-" + view).onclick = () => { mode = view; note(); render(); };
  }
  for (const tab of ["warp", "weft", "tieup"]) {
    el("tab-" + tab).onclick = () => { grid = tab; render(); };
  }
  for (const direction of ["warp", "weft"]) {
    el(direction + "-float").onclick = () => {
      highlight = highlight === direction ? null : direction;
      preview(project.draft);
    };
  }
  for (const view of ["yarn", "structure"]) {
    el("view-" + view).onclick = () => { structure = view === "structure"; preview(project.draft); };
  }
  for (const field of ["across", "along"]) {
    el(field).onchange = () => edit({...project.draft, [field]: el(field).valueAsNumber});
  }
  for (const field of ["name", "color"]) {
    el("yarn-" + field).onchange = () => {
      const yarns = project.draft.yarns.slice();
      yarns[workingYarn] = {...yarns[workingYarn], [field]: el("yarn-" + field).value};
      edit({...project.draft, yarns});
    };
  }
  el("title").onchange = () => edit({...project.draft, title: el("title").value});
  el("starter").onchange = () => {
    if (el("starter").value) edit(drafts.starter(el("starter").value));
    el("starter").value = "";
  };
  el("add-step").onclick = () => {
    const steps = project.draft[grid];
    edit({...project.draft, [grid]: [...steps, {...steps.at(-1), yarn: workingYarn}]});
  };
  el("remove-step").onclick = () => edit({...project.draft, [grid]: project.draft[grid].slice(0, -1)});
  el("undo-edit").onclick = () => {
    if (history.length) keep({...project, draft: history.pop()});
  };
  el("start").onclick = () => { keep(loom.start(project)); el("mark").focus(); };
  el("mark").onclick = () => {
    keep(loom.move(project, 1));
    if (el("mark").hidden) el("undo-pick").focus();
  };
  el("undo-pick").onclick = () => keep(loom.move(project, -1));
  el("clear-piece").onclick = () => {
    if (window.confirm("Clear this piece and its pick count? Save the project first to keep a copy.")) {
      keep({...project, onLoom: null});
      el("start").focus();
    }
  };

  el("save").onclick = () => {
    const title = (project.onLoom?.draft ?? project.draft).title;
    const slug = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "weaving";
    const data = new Blob([JSON.stringify(project)], {type: "application/json"});
    const link = node("a");
    link.href = URL.createObjectURL(data);
    link.download = slug + ".shuttleloom";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    dirty = false;
    note("Downloaded " + link.download + ".");
  };
  el("open").onclick = () => el("project-file").click();
  el("project-file").onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    el("workbench").inert = true;
    el("save").disabled = el("open").disabled = true;
    try {
      if (file.size > loom.FILE_LIMIT) throw new Error("Choose a project of at most 64 KiB.");
      const next = loom.open(await file.text());
      if (dirty && !window.confirm("Replace the current project? Save it first to keep your edits.")) return;
      history.length = 0;
      mode = next.onLoom ? "loom" : "draft";
      highlight = null;
      keep(next);
      dirty = false;
      note("Opened " + file.name + ".");
    } catch (error) {
      note(error.message, true);
    } finally {
      el("project-file").value = "";
      el("workbench").inert = false;
      el("save").disabled = el("open").disabled = false;
    }
  };

  let stored;
  try { stored = sessionStorage.getItem(tabKey); }
  catch { storageUnavailable(); }
  if (stored) {
    try {
      project = loom.open(stored);
      mode = project.onLoom ? "loom" : "draft";
      dirty = true;
    } catch {
      note("The tab copy could not be read. Open a saved project to resume your piece.", true);
    }
  }
  render();
})();
