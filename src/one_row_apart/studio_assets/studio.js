"use strict";

const byId = (id) => document.getElementById(id);
const phases = {
  ready: ["Ready to inspect", "·", ""], busy: ["Comparing…", "·", ""],
  different: ["Results differ", "≠", "different"], match: ["Same on this fixture", "=", "match"],
  edited: ["Edits pending", "·", ""], miss: ["No witness found", "?", ""],
  error: ["Comparison needs attention", "!", "error"],
};
let active;
let workspace;
const workspaces = [];
let mode = "only";
let currentTab = "queries";
let scratchCount = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, handler, label) {
  const node = element("button", text);
  node.type = "button";
  node.addEventListener("click", handler);
  if (label) node.setAttribute("aria-label", label);
  return node;
}

function plural(n, word) {
  return n + " " + word + (n === 1 ? "" : "s");
}

function cellMap(cells) {
  // SQLite identifiers may be ordinary Object prototype names.
  const tables = Object.create(null);
  for (const [table, records] of Object.entries(cells)) {
    tables[table] = records.map((record) => Object.assign(Object.create(null), record));
  }
  return tables;
}

function updateListItem(item) {
  const [title, , tone] = phases[item.phase];
  item.link.dataset.tone = item.status === "Error" ? "error" : tone;
  let label = item.status || title;
  if (item.approved) label = "Approved · " + (item.approved === "a" ? "baseline" : "proposed");
  item.link.querySelector("small").textContent = label;
  item.link.setAttribute("aria-current", String(item === active));
}

function addItem(item) {
  item.seeded = Object.hasOwn(item, "cells");
  item.cells = cellMap(item.cells || {});
  item.tables = {};
  item.version = 0;
  item.phase = "ready";
  item.feedback = "";
  const link = button("", () => selectItem(item));
  link.className = "case-link";
  link.append(element("span", "", "status-dot"));
  const name = element("span");
  name.append(element("strong", item.title), element("small"));
  link.append(name);
  item.link = link;
  byId("case-list").append(link);
  updateListItem(item);
  byId("case-count").textContent = byId("case-list").childElementCount;
}

function selectItem(item) {
  const previous = active;
  active = item;
  if (previous) updateListItem(previous);
  updateListItem(item);
  byId("case-title").textContent = item.title;
  const renamed = item.old_path && item.old_path !== item.path;
  byId("source-label").textContent = renamed ? "Renamed from " + item.old_path
    : item.path ? "Branch comparison" : item.scratch ? "Custom comparison" : "Library example";
  byId("unavailable").hidden = !item.detail;
  byId("unavailable").textContent = item.detail || "";
  byId("desk").hidden = Boolean(item.detail);
  byId("find").hidden = Boolean(item.detail);
  if (item.detail) return;
  byId("sql-a").value = item.a;
  byId("sql-b").value = item.b;
  byId("ddl").value = item.schema;
  setTab(currentTab);
  renderFixture();
  renderState();
  if (item.phase === "ready") act(item, item.seeded ? "run" : "find");
}

function setTab(name) {
  currentTab = name;
  for (const tab of ["queries", "fixture", "schema"]) {
    const selected = tab === name;
    byId("panel-" + tab).hidden = !selected;
    byId("tab-" + tab).setAttribute("aria-selected", String(selected));
    byId("tab-" + tab).tabIndex = selected ? 0 : -1;
  }
}

function outputTable(side, data) {
  const panel = element("div", undefined, "output");
  const heading = element("h3");
  const label = side === "a" ? "Baseline" : "Proposed";
  heading.append(element("span", side.toUpperCase(), "side " + side),
    document.createTextNode(label + (mode === "only" ? " only" : " result")));
  panel.append(heading);
  const rows = data[mode];
  if (!rows.length) {
    panel.append(element("p", mode === "only" ? "No extra rows." : "Empty result.", "empty-table"));
    return panel;
  }
  const table = element("table");
  table.setAttribute("aria-label", heading.textContent);
  const header = table.createTHead().insertRow();
  for (const name of ["Copies", ...data.columns]) header.append(element("th", name));
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    tr.append(element("td", "×" + row.count, "mult"));
    for (const value of row.values) tr.append(element("td", value === "null" ? "NULL" : value));
  }
  const scroll = element("div", undefined, "table-scroll");
  scroll.append(table);
  panel.append(scroll);
  return panel;
}

function renderState() {
  const item = active;
  const [title, icon, tone] = phases[item.phase];
  const evidence = item.evidence;
  document.querySelector(".evidence").dataset.tone = tone;
  byId("verdict").textContent = title;
  byId("verdict-icon").textContent = icon;
  byId("run-note").textContent = item.feedback;
  const outputs = byId("outputs");
  outputs.replaceChildren();
  outputs.hidden = !evidence;
  if (evidence) outputs.append(outputTable("a", evidence.a), outputTable("b", evidence.b));
  const canApprove = Boolean(evidence?.different);
  byId("approve").disabled = !canApprove;
  byId("minimize").disabled = !canApprove;
  byId("find").disabled = item.phase === "busy";
  byId("run").disabled = item.phase === "busy";
  for (const [id, value] of [["diff-mode", "only"], ["all-mode", "all"]]) {
    byId(id).setAttribute("aria-pressed", String(mode === value));
    byId(id).disabled = !evidence;
  }
  const names = new Set([...Object.keys(item.tables), ...Object.keys(item.cells)]);
  const counts = Array.from(names, (name) => name + " (" + (item.cells[name]?.length || 0) + ")");
  byId("fixture-summary").textContent = counts.length ? "Fixture · " + counts.join(" · ") : "Empty fixture";
}

function setPhase(item, phase, message) {
  item.phase = phase;
  item.feedback = message;
  updateListItem(item);
  if (active === item) renderState();
}

function edit(item) {
  clearTimeout(item.timer);
  item.version++;
  item.evidence = null;
  item.approved = null;
  setPhase(item, "edited", "Waiting for edits to finish…");
  item.timer = setTimeout(() => act(item, "run"), 400);
}

function addRow(item, table) {
  item.cells[table] ??= [];
  item.cells[table].push(Object.create(null));
  renderFixture();
  edit(item);
}

function renderFixture() {
  const item = active;
  const grid = byId("fixture-grid");
  grid.replaceChildren();
  for (const [table, columns] of Object.entries(item.tables)) {
    const records = item.cells[table] || [];
    const panel = element("section", undefined, "fixture-table");
    const head = element("div", undefined, "table-head");
    const title = element("h3", table);
    title.append(element("small", plural(records.length, "row")));
    const add = button("+ Add row", () => addRow(item, table), "Add row to " + table);
    add.disabled = records.length >= 20;
    head.append(title, add);
    panel.append(head);
    if (records.length) {
      const data = element("table");
      data.setAttribute("aria-label", table + " fixture");
      const header = data.createTHead().insertRow();
      for (const column of columns) header.append(element("th", column));
      header.append(element("th", ""));
      const body = data.createTBody();
      records.forEach((record, index) => {
        const tr = body.insertRow();
        for (const column of columns) {
          const input = element("input");
          input.type = "text";
          input.autocomplete = "off";
          input.spellcheck = false;
          input.placeholder = "default";
          input.value = record[column] ?? "";
          input.setAttribute("aria-label", table + " row " + (index + 1) + ", " + column);
          input.addEventListener("input", () => {
            record[column] = input.value;
            edit(item);
          });
          tr.insertCell().append(input);
        }
        const remove = button("×", () => {
          records.splice(index, 1);
          renderFixture();
          edit(item);
        }, "Remove " + table + " row " + (index + 1));
        remove.className = "remove";
        tr.insertCell().append(remove);
      });
      const scroll = element("div", undefined, "table-scroll");
      scroll.append(data);
      panel.append(scroll);
    }
    grid.append(panel);
  }
  if (!grid.childElementCount) grid.append(element("p", "Run the comparison to load its fixture columns.", "empty-table"));
}

function draft(item) {
  return {schema: item.schema, a: item.a, b: item.b, cells: item.cells};
}

async function post(action, data) {
  const response = await fetch("/api/" + action, {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "The comparison could not be evaluated.");
  }
  return response;
}

async function act(item, action) {
  clearTimeout(item.timer);
  const version = ++item.version;
  const messages = {find: "Searching local fixtures…", minimize: "Checking single-row deletions…", run: "Running both queries in SQLite…"};
  const previousEvidence = item.evidence;
  item.evidence = null;
  item.approved = null;
  setPhase(item, "busy", messages[action]);
  try {
    const response = await post(action, draft(item));
    const result = await response.json();
    if (version !== item.version) return;
    const newColumns = JSON.stringify(item.tables) !== JSON.stringify(result.tables);
    item.tables = result.tables;
    if (action !== "run" && result.cells) item.cells = cellMap(result.cells);
    if (item === active && (newColumns || action !== "run")) renderFixture();
    if (!result.evidence) {
      const tried = plural(result.attempts, "fixture");
      if (previousEvidence?.different) {
        item.evidence = previousEvidence;
        setPhase(item, "different", "Search found no witness in " + tried + ". Showing your verified fixture.");
      } else {
        setPhase(item, "miss", "Searched " + tried + ". Other inputs may still reveal a difference.");
      }
      return;
    }
    item.evidence = result.evidence;
    let message = plural(item.evidence.a.total, "baseline row") + " · " + plural(item.evidence.b.total, "proposed row");
    if (action === "find") message = "Witness found on fixture " + result.attempts + ".";
    if (action === "minimize") message = "Removed " + plural(result.removed, "row") + ". No further single-row deletion preserves a difference.";
    setPhase(item, item.evidence.different ? "different" : "match", message);
  } catch (error) {
    if (version === item.version) setPhase(item, "error", error.message);
  }
}

function openApproval() {
  byId("export-form").reset();
  byId("decision-note").value = active.decisionNote || "";
  byId("query-path").value = active.queryPath ?? active.path ?? "";
  byId("export-error").hidden = true;
  byId("approval").showModal();
}

async function exportTest(event) {
  event.preventDefault();
  const item = active;
  const version = item.version;
  const side = new FormData(event.target).get("accepted");
  const note = byId("decision-note").value;
  const path = byId("query-path").value;
  byId("download").disabled = true;
  byId("export-error").hidden = true;
  try {
    const response = await post("export", {...draft(item), title: item.title, accepted: side, note, query_path: path});
    const blob = await response.blob();
    if (item !== active || item.version !== version || !byId("approval").open) return;
    const url = URL.createObjectURL(blob);
    const link = element("a");
    link.href = url;
    link.download = "sql-contract.zip";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    item.approved = side;
    item.decisionNote = note;
    item.queryPath = path;
    setPhase(item, item.phase, "Exported the " + (side === "a" ? "baseline" : "proposed") + " result. Unzip and run python test_sql_contract.py from the repository root.");
    byId("approval").close();
  } catch (error) {
    byId("export-error").textContent = error.message;
    byId("export-error").hidden = false;
  } finally {
    byId("download").disabled = false;
  }
}

for (const [id, field] of [["sql-a", "a"], ["sql-b", "b"], ["ddl", "schema"]]) {
  byId(id).addEventListener("input", (event) => {
    active[field] = event.target.value;
    edit(active);
  });
}
const tabs = ["queries", "fixture", "schema"];
tabs.forEach((name, index) => {
  const tab = byId("tab-" + name);
  tab.addEventListener("click", () => setTab(name));
  tab.addEventListener("keydown", (event) => {
    const next = {ArrowRight: (index + 1) % 3, ArrowLeft: (index + 2) % 3, Home: 0, End: 2}[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setTab(tabs[next]);
      byId("tab-" + tabs[next]).focus();
    }
  });
});
for (const [id, view] of [["diff-mode", "only"], ["all-mode", "all"]]) {
  byId(id).addEventListener("click", () => { mode = view; renderState(); });
}
for (const action of ["run", "find", "minimize"]) {
  byId(action).addEventListener("click", () => act(active, action));
}
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && active && !active.detail && !document.querySelector("dialog[open]")) {
    event.preventDefault();
    act(active, "run");
  }
});
byId("clear-rows").addEventListener("click", () => { active.cells = cellMap({}); renderFixture(); edit(active); });
byId("approve").addEventListener("click", openApproval);
byId("cancel").addEventListener("click", () => byId("approval").close());
byId("export-form").addEventListener("submit", exportTest);
byId("new-case").addEventListener("click", () => {
  const title = ++scratchCount === 1 ? "Untitled comparison" : "Untitled comparison " + scratchCount;
  const item = {title, scratch: true, schema: "CREATE TABLE sample (value INTEGER);",
    a: "SELECT value FROM sample;", b: "SELECT value FROM sample;", cells: {}};
  workspace.items.push(item);
  addItem(item);
  setTab("queries");
  selectItem(item);
  byId("sql-b").focus();
});

function showWorkspace(next) {
  if (workspace) workspace.selection = active;
  active = null;
  workspace = next;
  byId("case-list").replaceChildren();
  byId("workspace-name").textContent = workspace.name;
  byId("branch-info").hidden = !workspace.head;
  byId("revisions").replaceChildren();
  if (workspace.head) {
    byId("refs").textContent = workspace.base + " → " + workspace.head;
    for (const [label, value] of [["Merge base", workspace.ancestor], ["Head", workspace.tip], ["Schema", workspace.schema_path]]) {
      byId("revisions").append(element("dt", label), element("dd", value));
    }
  }
  for (const item of workspace.items) {
    if (item.link) {
      byId("case-list").append(item.link);
      updateListItem(item);
    } else addItem(item);
  }
  byId("case-count").textContent = workspace.items.length;
  if (workspace.items.length) selectItem(workspace.selection || workspace.items.find((item) => !item.detail) || workspace.items[0]);
  else {
    byId("source-label").textContent = "Branch review";
    byId("find").hidden = true;
    byId("desk").hidden = true;
    byId("case-title").textContent = "No changed SQL queries";
    byId("unavailable").hidden = false;
    byId("unavailable").textContent = "This branch has no changed SQL files to review. Start a new comparison to work with your own queries.";
  }
}

function registerWorkspace(next) {
  const chooser = byId("workspace-select");
  const label = next.head ? next.base + " → " + next.head + " · " + next.tip.slice(0, 7) : next.name;
  chooser.add(new Option(label, String(workspaces.length)));
  workspaces.push(next);
  chooser.selectedIndex = workspaces.length - 1;
  chooser.hidden = workspaces.length < 2;
  showWorkspace(next);
}

byId("workspace-select").addEventListener("change", (event) => showWorkspace(workspaces[event.target.selectedIndex]));
byId("open-branch").addEventListener("click", () => {
  byId("branch-error").hidden = true;
  byId("branch-dialog").showModal();
});
byId("cancel-branch").addEventListener("click", () => byId("branch-dialog").close());
byId("branch-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const dialog = byId("branch-dialog");
  byId("load-branch").disabled = true;
  byId("branch-error").hidden = true;
  try {
    const response = await post("branch", {base: byId("base-ref").value, head: byId("head-ref").value,
      schema: byId("schema-path").value});
    const next = await response.json();
    if (dialog.open) {
      registerWorkspace(next);
      dialog.close();
    }
  } catch (error) {
    byId("branch-error").textContent = error.message;
    byId("branch-error").hidden = false;
  } finally {
    byId("load-branch").disabled = false;
  }
});

async function start() {
  const response = await fetch("/api/workspace");
  if (!response.ok) throw new Error("Could not open the local workspace.");
  registerWorkspace(await response.json());
  byId("new-case").disabled = false;
  byId("open-branch").disabled = false;
}

start().catch((error) => {
  byId("case-title").textContent = "Workspace unavailable";
  byId("unavailable").hidden = false;
  byId("unavailable").textContent = error.message;
});
