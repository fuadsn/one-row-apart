"use strict";

function sideName(side) {
  return side === "a" ? "baseline" : "proposed";
}

function currentDecision(item) {
  if (!item.evidence?.different) return null;
  return item.records.findLast((record) => {
    const saved = record.snapshot;
    return record.kind === "decision" && saved.a === item.a && saved.b === item.b &&
      saved.schema === item.schema && JSON.stringify(saved.cells) === JSON.stringify(item.cells) &&
      JSON.stringify(saved.evidence) === JSON.stringify(item.evidence);
  });
}

function recordTally(records) {
  const decisions = records.filter((r) => r.kind === "decision").length;
  const open = records.filter((r) => r.kind === "question" && !r.answer).length;
  const answered = records.length - decisions - open;
  return [decisions && plural(decisions, "decision"), open && plural(open, "open question"),
    answered && (answered + " answered")].filter(Boolean).join(" · ");
}

function renderHandoff() {
  const tally = recordTally(workspace.items.flatMap((item) => item.records || []));
  byId("handoff-summary").hidden = !workspace.handoff?.to && !workspace.handoff?.note && !tally;
  byId("room-tally").textContent = tally;
  byId("handoff-to").textContent = workspace.handoff?.to ? "Next reviewer · " + workspace.handoff.to : "";
  byId("handoff-note").textContent = workspace.handoff?.note || "";
}

function snapshotOf(item) {
  const snapshot = draft(item);
  if (item.evidence) snapshot.evidence = item.evidence;
  if (item.miss) snapshot.miss = item.miss;
  if (item.phase === "error") snapshot.error = item.feedback;
  return snapshot;
}

function downloadURL(url, name) {
  const link = element("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

function downloadFile(blob, name) {
  const url = URL.createObjectURL(blob);
  downloadURL(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function showError(id, error) {
  byId(id).textContent = error.message;
  byId(id).hidden = false;
}

// Commit a download or UI change only while the originating dialog is still open.
function dialogSubmit(formId, errorId, prepare, onIdle) {
  const form = byId(formId);
  const dialog = form.closest("dialog");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const buttons = form.querySelectorAll('button[type="submit"]');
    if (buttons[0].disabled || form.getAttribute("aria-busy") === "true") return;
    form.setAttribute("aria-busy", "true");
    buttons.forEach((node) => { node.disabled = true; });
    byId(errorId).hidden = true;
    let cancelled = false;
    const cancel = () => { cancelled = true; };
    dialog.addEventListener("close", cancel, {once: true});
    try {
      const commit = await prepare(event);
      if (!cancelled && dialog.open) {
        commit();
        dialog.close();
      }
    } catch (error) {
      if (!cancelled && dialog.open) showError(errorId, error);
    } finally {
      dialog.removeEventListener("close", cancel);
      form.removeAttribute("aria-busy");
      buttons.forEach((node) => { node.disabled = false; });
      onIdle?.();
    }
  });
}

for (const node of document.querySelectorAll("[data-close]")) {
  node.addEventListener("click", () => node.closest("dialog").close());
}

function recordLabel(record) {
  if (record.kind === "decision") return "Approved · " + sideName(record.accepted);
  return record.answer ? "Answered question" : "Open question";
}

function renderRecords() {
  const list = byId("record-list");
  list.replaceChildren();
  byId("review-records").hidden = active.records.length === 0;
  for (const record of active.records) {
    const entry = element("li");
    const copy = element("div");
    copy.append(element("strong", recordLabel(record)));
    const note = record.kind === "decision" ? record.note : record.text;
    if (note) copy.append(element("p", note));
    if (record.answer) copy.append(element("p", "Answer · " + record.answer));
    entry.append(copy, button("View evidence", () => inspectRecord(record)));
    list.append(entry);
  }
}

function refreshRecords() {
  renderRecords();
  updateListItem(active);
  renderHandoff();
}

async function testArchive(item, record) {
  const response = await post("export", {...draft(record.snapshot), evidence: record.snapshot.evidence, title: item.title,
    accepted: record.accepted, note: record.note, query_path: record.query_path});
  return response.blob();
}

byId("approve").addEventListener("click", () => {
  const form = byId("export-form");
  const current = currentDecision(active);
  const previous = current || active.records.findLast((record) => record.kind === "decision");
  form.reset();
  if (current) form.elements.accepted.value = current.accepted;
  byId("decision-note").value = previous?.note || "";
  byId("query-path").value = previous?.query_path ?? active.path ?? "";
  byId("export-error").hidden = true;
  byId("approval").showModal();
});

dialogSubmit("export-form", "export-error", async (event) => {
  const item = active;
  const version = item.version;
  const data = {kind: "decision", accepted: new FormData(event.target).get("accepted"),
    note: byId("decision-note").value, query_path: byId("query-path").value, snapshot: snapshotOf(item)};
  const record = await (await post("record", data)).json();
  const archive = event.submitter?.id === "download" ? await testArchive(item, record) : null;
  return () => {
    if (item !== active || item.version !== version) throw new Error("The comparison changed. Review the current result.");
    const previous = currentDecision(item);
    if (!previous || ["accepted", "query_path", "note"].some((key) => previous[key] !== record[key])) {
      item.records.push(record);
    }
    refreshRecords();
    if (archive) downloadFile(archive, "sql-contract.zip");
  };
});

let questionSnapshot;
byId("ask-question").addEventListener("click", () => {
  questionSnapshot = structuredClone(snapshotOf(active));
  byId("question-form").reset();
  byId("question-error").hidden = true;
  byId("question-dialog").showModal();
});
dialogSubmit("question-form", "question-error", async () => {
  const record = await (await post("record", {kind: "question", text: byId("question-text").value.trim(),
    answer: "", snapshot: questionSnapshot})).json();
  return () => {
    active.records.push(record);
    refreshRecords();
  };
});

function recordedFixture(cells, grid = byId("record-fixture")) {
  grid.replaceChildren();
  if (!Object.keys(cells).length) grid.append(element("p", "Empty fixture."));
  for (const [table, rows] of Object.entries(cells)) {
    grid.append(element("strong", table + " · " + plural(rows.length, "row")));
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    if (!columns.length) {
      if (rows.length) grid.append(element("p", "All cells use their column defaults."));
      continue;
    }
    const data = element("table");
    data.setAttribute("aria-label", table + " recorded fixture");
    const header = data.createTHead().insertRow();
    for (const column of columns) header.append(element("th", column));
    const body = data.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      for (const column of columns) {
        tr.append(element("td", Object.hasOwn(row, column) && row[column] !== "" ? row[column] : "default"));
      }
    }
    const scroll = element("div", undefined, "table-scroll");
    scroll.append(data);
    grid.append(scroll);
  }
}

let inspected;
function inspectRecord(record) {
  inspected = record;
  const proof = record.snapshot;
  byId("record-title").textContent = recordLabel(record);
  byId("record-description").textContent = [record.note || record.text, record.query_path,
    record.answer && "Answer · " + record.answer].filter(Boolean).join("\n");
  recordedFixture(proof.cells);
  const results = byId("record-outputs");
  results.replaceChildren();
  if (proof.evidence) {
    results.append(outputTable("a", proof.evidence.a, "all"), outputTable("b", proof.evidence.b, "all"));
  }
  const observation = proof.evidence ? (proof.evidence.different ? "Results differ" : "Same on this fixture") +
    " · " + resultCounts(proof.evidence) : proof.error || "No verified result on record.";
  byId("record-observation").textContent = observation +
    (proof.miss ? " · Recorded search found no witness in " + plural(proof.miss, "fixture") + "." : "");
  const sql = byId("record-sql");
  sql.replaceChildren();
  sql.parentElement.open = false;
  for (const [key, label] of [["a", "Baseline SQL"], ["b", "Proposed SQL"], ["schema", "SQLite schema"]]) {
    sql.append(element("h3", label), element("pre", proof[key]));
  }
  byId("answer-form").hidden = record.kind !== "question" || Boolean(record.answer);
  byId("answer-form").reset();
  byId("record-test").hidden = record.kind !== "decision";
  byId("record-error").hidden = true;
  byId("record-dialog").showModal();
}

byId("answer-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const answer = byId("question-answer").value.trim();
  if (!answer) return showError("record-error", new Error("Enter an answer to resolve the question."));
  inspected.answer = answer;
  refreshRecords();
  byId("record-dialog").close();
});

byId("record-test").addEventListener("click", async () => {
  const record = inspected;
  byId("record-test").disabled = true;
  try {
    const archive = await testArchive(active, record);
    if (byId("record-dialog").open && record === inspected) downloadFile(archive, "sql-contract.zip");
  } catch (error) {
    showError("record-error", error);
  } finally {
    byId("record-test").disabled = false;
  }
});

byId("copy-evidence").addEventListener("click", () => {
  const item = {title: active.title + " · follow-up", scratch: true, ...structuredClone(draft(inspected.snapshot))};
  const path = inspected.query_path ?? active.path;
  if (path) item.path = path;
  byId("record-dialog").close();
  workspace.items.push(item);
  addItem(item);
  selectItem(item);
});

function portableItem(item) {
  const data = {title: item.title, records: item.records};
  for (const key of ["path", "old_path", "scratch"]) {
    if (Object.hasOwn(item, key)) data[key] = item[key];
  }
  if (item.detail) return {...data, status: item.status, detail: item.detail};
  Object.assign(data, snapshotOf(item));
  if (!item.seeded && !item.evidence) delete data.cells;
  return data;
}

byId("save-room").addEventListener("click", () => {
  byId("room-name").value = workspace.name;
  byId("next-reviewer").value = workspace.handoff?.to || "";
  byId("handoff-message").value = workspace.handoff?.note || "";
  const select = byId("resume-at");
  select.replaceChildren();
  workspace.items.forEach((item, index) => select.add(new Option(item.title, String(index))));
  select.selectedIndex = workspace.items.indexOf(active);
  select.disabled = !workspace.items.length;
  byId("save-error").hidden = true;
  byId("save-dialog").showModal();
});
dialogSubmit("save-form", "save-error", async () => {
  const room = {format: "one-row-apart.room", version: 1, name: byId("room-name").value.trim(),
    handoff: {to: byId("next-reviewer").value.trim(), note: byId("handoff-message").value.trim()},
    selected: workspace.items.length ? byId("resume-at").selectedIndex : null,
    items: workspace.items.map(portableItem)};
  for (const key of ["base", "head", "ancestor", "tip", "schema_path"]) {
    if (Object.hasOwn(workspace, key)) room[key] = workspace[key];
  }
  const file = await (await post("room/save", room)).blob();
  return () => {
    downloadFile(file, "review-room.json");
    workspace.name = room.name;
    workspace.handoff = room.handoff;
    workspace.format = room.format;
    byId("workspace-name").textContent = room.name;
    byId("workspace-select").selectedOptions[0].textContent = room.name;
    renderHandoff();
    byId("room-status").textContent = "Downloaded review-room.json";
  };
});

byId("open-room").addEventListener("click", () => {
  byId("open-form").reset();
  byId("open-error").hidden = true;
  byId("open-dialog").showModal();
});
dialogSubmit("open-form", "open-error", async () => {
  const room = await (await post("room/open", byId("room-file").files[0])).json();
  return () => registerWorkspace(room);
});

dialogSubmit("response-form", "response-error", async (event) => {
  const attach = event.submitter?.id === "attach-owner-response";
  const params = new URLSearchParams(new FormData(byId("impact-base").form));
  const route = attach ? "owner-response?" + params : "owner-response";
  const file = await (await post(route, byId("response-file").files[0])).blob();
  return () => {
    downloadFile(file, attach ? "reviewed-impact.html" : "owner-receipt.html");
    byId("room-status").textContent = attach ? "Owner response attached. Open reviewed-impact.html to read the review."
      : "Both queries replayed. Open owner-receipt.html to read the response.";
  };
});
