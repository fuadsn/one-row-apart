"use strict";

const suiteDrafts = new WeakMap();
let suiteChoices = [];

function suiteField(label, key, choice, multiline = false) {
  const field = element("label", label);
  const input = element(multiline ? "textarea" : "input");
  if (multiline) input.rows = 2;
  else input.type = "text";
  input.required = true;
  input.value = choice[key];
  input.addEventListener("input", () => { choice[key] = input.value; });
  field.append(input);
  return field;
}

function showScope() {
  const total = suiteChoices.length;
  const selected = suiteChoices.filter(({choice}) => choice.include).length;
  byId("publish-suite").disabled = selected === 0 || byId("suite-form").getAttribute("aria-busy") === "true";
  byId("suite-scope").textContent = total
    ? selected + " of " + plural(total, "decision") + " selected"
    : "Record a decision using Approve & export on a comparison that shows a difference.";
}

function decisionCard(item, record, draft) {
  if (!draft.choices.has(record)) {
    const metric = item.path && item.path === item.title
      ? item.path.split("/").pop().replace(/\.sql$/i, "").replace(/[_-]/g, " ") : item.title;
    draft.choices.set(record, {include: true, metric, promise: record.note, query_path: record.query_path || item.path || ""});
  }
  const choice = draft.choices.get(record);
  suiteChoices.push({comparison: item.title, record, choice});

  const card = element("article", undefined, "suite-card");
  const head = element("div", undefined, "suite-card-head");
  const label = element("label");
  const include = element("input");
  include.type = "checkbox";
  include.checked = choice.include;
  include.setAttribute("aria-label", "Include decision " + suiteChoices.length + " for " + item.title);
  label.append(include, element("strong", item.title));
  head.append(label, element("small", "Approved " + sideName(record.accepted)));
  const fields = element("fieldset");
  fields.disabled = !choice.include;
  include.addEventListener("change", () => {
    choice.include = include.checked;
    fields.disabled = !include.checked;
    showScope();
  });
  const names = element("div", undefined, "suite-fields");
  names.append(suiteField("Metric name", "metric", choice), suiteField("Report file from checkout root", "query_path", choice));
  fields.append(names, suiteField("Promise to protect", "promise", choice, true));

  const proof = record.snapshot;
  const accepted = proof.evidence[record.accepted];
  const count = Object.values(proof.cells).reduce((n, rows) => n + rows.length, 0);
  const example = element("details", undefined, "suite-example");
  example.open = suiteChoices.length === 1;
  example.append(element("summary", "Review example · " + plural(count, "input row") + " → " +
    plural(accepted.total, "expected row")));
  const evidence = element("div", undefined, "suite-evidence");
  const inputs = element("div");
  inputs.append(element("h3", "Input rows"));
  const grid = element("div", undefined, "recorded-fixture");
  recordedFixture(proof.cells, grid);
  inputs.append(grid);
  evidence.append(inputs, outputTable(record.accepted, accepted, "all", "Expected result"));
  example.append(evidence);
  card.append(head, fields, example);
  return card;
}

byId("open-signoff").addEventListener("click", () => {
  if (!suiteDrafts.has(workspace)) suiteDrafts.set(workspace, {owner: "", choices: new WeakMap()});
  const draft = suiteDrafts.get(workspace);
  byId("suite-room").textContent = workspace.name;
  byId("suite-name").value = draft.name ?? workspace.name;
  byId("suite-owner").value = draft.owner;
  byId("suite-error").hidden = true;
  const cards = byId("suite-decisions");
  const questions = byId("suite-questions");
  const list = questions.querySelector("ul");
  cards.replaceChildren();
  list.replaceChildren();
  suiteChoices = [];
  for (const item of workspace.items) {
    for (const record of item.records) {
      if (record.kind === "decision") cards.append(decisionCard(item, record, draft));
      else if (!record.answer.trim()) list.append(element("li", item.title + " · " + record.text));
    }
  }
  questions.hidden = !list.childElementCount;
  questions.open = false;
  questions.querySelector("summary").textContent = plural(list.childElementCount, "open question") + " outside this suite";
  byId("suite-byline").hidden = !suiteChoices.length;
  showScope();
  byId("suite-dialog").showModal();
});

for (const key of ["name", "owner"]) {
  byId("suite-" + key).addEventListener("input", (event) => { suiteDrafts.get(workspace)[key] = event.target.value; });
}

dialogSubmit("suite-form", "suite-error", async () => {
  const decisions = suiteChoices.filter(({choice}) => choice.include).map(({comparison, record, choice}) => ({
    comparison, record, metric: choice.metric, promise: choice.promise, query_path: choice.query_path,
  }));
  const name = byId("suite-name").value.trim();
  const owner = byId("suite-owner").value.trim();
  const body = byId("suite-dialog").querySelector(".suite-body");
  body.inert = true;
  byId("publish-suite").textContent = "Verifying examples…";
  let file;
  try {
    file = await (await post("suite", {name, owner, decisions})).blob();
  } finally {
    body.inert = false;
    byId("publish-suite").textContent = "Sign & download suite";
  }
  return () => {
    downloadFile(file, "metric-suite.json");
    byId("room-status").replaceChildren(element("strong", name + " signed by " + owner + "."),
      element("p", "Downloaded metric-suite.json with " + plural(decisions.length, "decision") + "."),
      element("code", "one-row-apart check metric-suite.json"));
  };
}, showScope);
