"use strict";

(() => {
  const STORE = "mendboard.clinic.v1";
  const $ = id => document.getElementById(id);
  const notice = $("notice");
  let clinic = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) return Mendboard.read(JSON.parse(raw));
    } catch (_) { /* fall back to sample */ }
    return Mendboard.sample();
  }

  function persist() {
    localStorage.setItem(STORE, JSON.stringify(clinic));
  }

  function say(message, bad = false) {
    notice.textContent = message;
    notice.className = "notice" + (bad ? " bad" : message ? " good" : "");
  }

  function esc(text) {
    return String(text).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  }

  function stationName(id) {
    return Slip.stationName(clinic, id);
  }

  function counts() {
    const c = {waiting: 0, bench: 0, done: 0, total: clinic.items.length};
    for (const item of clinic.items) {
      if (item.status === "waiting") c.waiting++;
      else if (item.status === "bench") c.bench++;
      else c.done++;
    }
    return c;
  }

  function renderSummary() {
    const c = counts();
    $("stat-waiting").textContent = c.waiting;
    $("stat-bench").textContent = c.bench;
    $("stat-done").textContent = c.done;
    $("stat-total").textContent = c.total;
  }

  function stationOptions(selected) {
    const opts = ['<option value="">Front desk (decide later)</option>']
      .concat(clinic.stations.map(s => `<option value="${esc(s.id)}"${s.id === selected ? " selected" : ""}>${esc(s.name)}</option>`));
    return opts.join("");
  }

  function statusOptions(selected) {
    return Mendboard.STATUSES.map(([value, label]) =>
      `<option value="${value}"${value === selected ? " selected" : ""}>${esc(label)}</option>`).join("");
  }

  function itemsForStation(stationId) {
    return clinic.items.filter(item => item.station === stationId && (item.status === "waiting" || item.status === "bench"));
  }

  function renderStations() {
    const root = $("stations");
    root.innerHTML = clinic.stations.map(station => {
      const active = clinic.items.filter(item => item.station === station.id && item.status === "bench");
      const queue = clinic.items.filter(item => item.station === station.id && item.status === "waiting");
      const free = Math.max(0, station.slots - active.length);
      const cards = active.concat(queue).map(item => `
        <div class="ticket-card ${item.status === "bench" ? "on-bench" : "queued"}">
          <div class="ticket-top">
            <span class="ticket-id">${esc(item.id)}</span>
            <span class="pill ${esc(item.status)}">${esc(Mendboard.STATUS[item.status])}</span>
          </div>
          <p class="ticket-item">${esc(item.item)}</p>
          <p class="ticket-owner">${esc(item.owner)}${item.fixer ? ` · ${esc(item.fixer)}` : ""}</p>
          <p class="ticket-issue">${esc(item.issue)}</p>
        </div>`).join("");
      return `
        <article class="station">
          <div class="station-head">
            <div>
              <p class="eyebrow">Bench</p>
              <h3>${esc(station.name)}</h3>
              <p class="station-focus">${esc(station.focus)}</p>
            </div>
            <div class="station-meta">
              <span class="slots ${free ? "free" : "full"}">${free} of ${station.slots} slots free</span>
              <span class="station-fixer">${station.fixer ? `Lead: ${esc(station.fixer)}` : "No lead named"}</span>
            </div>
          </div>
          <div class="station-cards">${cards || '<p class="station-empty">No items assigned to this bench.</p>'}</div>
        </article>`;
    }).join("");
  }

  function renderTable() {
    const filter = $("filter-status").value;
    const items = clinic.items.filter(item => filter === "all" || item.status === filter);
    const body = $("items-body");
    body.innerHTML = items.map(item => `
      <tr data-id="${esc(item.id)}">
        <td class="mono">${esc(item.id)}</td>
        <td><strong>${esc(item.owner)}</strong><div class="sub">${esc(item.item)}</div></td>
        <td class="issue-cell">${esc(item.issue)}</td>
        <td>
          <select data-action="station" aria-label="Bench for ${esc(item.id)}">
            ${stationOptions(item.station)}
          </select>
        </td>
        <td>
          <select data-action="status" aria-label="Status for ${esc(item.id)}">
            ${statusOptions(item.status)}
          </select>
        </td>
        <td>
          <input data-action="fixer" value="${esc(item.fixer)}" maxlength="40" placeholder="Fixer name" aria-label="Fixer for ${esc(item.id)}">
          <input data-action="note" value="${esc(item.note)}" maxlength="160" placeholder="Note" aria-label="Note for ${esc(item.id)}" class="note-input">
        </td>
        <td><button type="button" class="slip-btn" data-action="slip">Print slip</button></td>
      </tr>`).join("");
    $("empty").hidden = items.length !== 0;
  }

  function render() {
    $("clinic-name").value = clinic.name;
    $("clinic-date").value = clinic.date;
    $("intake-station").innerHTML = stationOptions("");
    renderSummary();
    renderStations();
    renderTable();
  }

  function updateItem(id, patch) {
    const items = clinic.items.map(item => item.id === id ? {...item, ...patch} : item);
    clinic = Mendboard.read({...clinic, items});
    persist();
    render();
  }

  function download(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  $("checkin-form").addEventListener("submit", e => {
    e.preventDefault();
    try {
      clinic = Mendboard.addItem(clinic, {
        owner: $("owner").value,
        item: $("item").value,
        issue: $("issue").value,
        station: $("intake-station").value || null,
        note: $("intake-note").value,
        checked: "front desk",
      });
      persist();
      render();
      const added = clinic.items[clinic.items.length - 1];
      $("checkin-form").reset();
      $("intake-station").innerHTML = stationOptions("");
      say(`${added.id} checked in for ${added.owner}.`);
      $("owner").focus();
    } catch (err) {
      say(err.message, true);
    }
  });

  $("items-body").addEventListener("change", e => {
    const row = e.target.closest("tr[data-id]");
    if (!row) return;
    const id = row.dataset.id;
    const action = e.target.dataset.action;
    try {
      if (action === "station") updateItem(id, {station: e.target.value || null});
      if (action === "status") updateItem(id, {status: e.target.value});
      if (action === "fixer") updateItem(id, {fixer: e.target.value});
      if (action === "note") updateItem(id, {note: e.target.value});
      say(`${id} updated.`);
    } catch (err) {
      say(err.message, true);
      render();
    }
  });

  $("items-body").addEventListener("click", e => {
    const btn = e.target.closest('[data-action="slip"]');
    if (!btn) return;
    const row = e.target.closest("tr[data-id]");
    const item = clinic.items.find(entry => entry.id === row.dataset.id);
    if (!item) return;
    const html = Slip.render(item, clinic);
    const win = window.open("", "_blank");
    if (win) {
      win.document.write(html);
      win.document.close();
      win.focus();
      say(`Slip ready for ${item.id}. Use the browser print dialog for paper.`);
    } else {
      download(`${item.id.toLowerCase()}-slip.html`, new Blob([html], {type: "text/html"}));
      say(`Slip downloaded for ${item.id}.`);
    }
  });

  $("filter-status").addEventListener("change", renderTable);

  function renameClinic() {
    try {
      clinic = Mendboard.read({...clinic, name: $("clinic-name").value, date: $("clinic-date").value});
      persist();
      say("Clinic details saved.");
    } catch (err) {
      say(err.message, true);
      $("clinic-name").value = clinic.name;
      $("clinic-date").value = clinic.date;
    }
  }
  $("clinic-name").addEventListener("change", renameClinic);
  $("clinic-date").addEventListener("change", renameClinic);

  $("save-clinic").addEventListener("click", () => {
    try {
      renameClinic();
      const name = clinic.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "clinic";
      download(`${name}.mendboard.json`, new Blob([JSON.stringify(clinic, null, 2) + "\n"], {type: "application/json"}));
      say("Clinic file saved. Open it on another laptop to continue.");
    } catch (err) {
      say(err.message, true);
    }
  });

  $("open-file").addEventListener("change", async e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      clinic = Mendboard.read(JSON.parse(await file.text()));
      persist();
      render();
      say(`Opened ${clinic.name}.`);
    } catch (err) {
      say("Could not open that clinic file. " + err.message, true);
    }
  });

  $("load-sample").addEventListener("click", () => {
    clinic = Mendboard.sample();
    persist();
    render();
    say("Loaded the Riverside sample clinic.");
  });

  render();
})();
