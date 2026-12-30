"use strict";

const form = document.getElementById("owner-form");
const replacement = form.elements.namedItem("replacement_promise");
const note = document.getElementById("response-note");

function updateChoice() {
  const revise = form.elements.namedItem("action").value === "propose-expectation";
  replacement.disabled = !revise;
  replacement.required = revise;
  document.getElementById("replacement-field").hidden = !revise;
}

form.addEventListener("change", updateChoice);
window.addEventListener("pageshow", updateChoice);
form.addEventListener("input", (event) => {
  event.target.setCustomValidity("");
  note.textContent = "Return the downloaded JSON file to the release lead.";
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const answer = {};
  for (const [name, value] of new FormData(form)) {
    answer[name] = value.trim();
    if (!answer[name]) {
      const field = form.elements.namedItem(name);
      field.setCustomValidity("Enter a value here.");
      field.reportValidity();
      return;
    }
  }
  answer.responded_at = new Date().toISOString();
  // Keep SQLite integers and result rows in their original JSON representation.
  const file = new Blob([
    '{"format":', JSON.stringify(form.dataset.format), ',"version":', form.dataset.version,
    ',"evidence":', document.getElementById("evidence").value,
    ',"response":', JSON.stringify(answer), "}\n"
  ], {type: "application/json"});
  if (file.size > Number(form.dataset.maxBytes)) {
    note.textContent = "The response exceeds 16 MiB. Shorten your response and download it again.";
    return;
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = form.dataset.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  note.textContent = "Return " + form.dataset.filename + " to the release lead with your decision.";
});
