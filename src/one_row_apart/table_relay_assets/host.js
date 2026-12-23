"use strict";

(() => {
  const relay = TableRelay;
  const el = id => document.getElementById(id);
  const key = "one-row-apart.table-relay.tab.v1";
  let supper = relay.example();
  let view = 0;
  let dirty = false;

  function node(tag, text) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function option(value, text) {
    const element = node("option", text);
    element.value = value;
    return element;
  }

  function quantity(n, singular, plural = singular + "s") {
    return `${n} ${n === 1 ? singular : plural}`;
  }

  function notice(message = "") {
    el("notice").textContent = message;
  }

  function remember() {
    try {
      sessionStorage.setItem(key, JSON.stringify({supper, view, dirty}));
    } catch {
      el("storage-note").textContent = "This browser cannot keep this tab on reload. Save supper to keep your guest list and seated rounds.";
    }
  }

  function tableCard(group, t) {
    const card = node("article");
    card.className = "table-card";
    const table = supper.tables[t];
    const heading = node("h3", table.name);
    heading.id = "table-" + t;
    card.setAttribute("aria-labelledby", heading.id);
    const count = node("p", `${group.length} of ${table.seats} chairs`);
    count.className = "count";
    const list = node("ul");
    for (const id of group) {
      const name = node("li", relay.guestLabel(supper, id));
      name.className = "guest-label";
      list.append(name);
    }
    card.append(heading, count, list);
    return card;
  }

  function showBoard() {
    const completed = supper.rounds.length;
    const preview = view === completed;
    const finished = completed === relay.limits.rounds;
    const present = supper.guests.filter(guest => guest.here).length;
    const chairs = supper.tables.reduce((sum, table) => sum + table.seats, 0);
    el("room-count").textContent = `${present} here · ${quantity(chairs, "chair")} · ${quantity(supper.tables.length, "table")}`;
    el("round-state").textContent = preview ? "Next seating · preview" : "Seated";
    el("round-title").textContent = "Round " + (view + 1);
    const select = el("round-select");
    select.replaceChildren(...supper.rounds.map((_, i) => option(i, `Round ${i + 1} · seated`)));
    if (!finished) select.append(option(completed, `Round ${completed + 1} · preview`));
    select.value = view;
    el("round-choice").hidden = !completed;
    const action = el("round-action");
    action.textContent = preview ? `Seat round ${view + 1}` : `Prepare round ${completed + 1}`;
    action.hidden = finished;
    const error = el("seating-error");
    error.hidden = true;
    el("pair-details").hidden = true;
    el("table-cards").replaceChildren();
    el("pair-summary").textContent = "";
    let round;
    try {
      round = preview ? relay.nextSeating(supper) : supper.rounds[view];
    } catch (issue) {
      error.textContent = issue.message;
      error.hidden = false;
      action.disabled = true;
      el("print-round").disabled = true;
      return;
    }
    action.disabled = false;
    el("print-round").disabled = false;
    el("table-cards").replaceChildren(...round.map(tableCard));
    const {first, repeats} = relay.pairings(supper, round, view);
    el("pair-summary").textContent = `${quantity(first, "first-time pair")} · ${quantity(repeats.length, "repeat pair")}`;
    if (repeats.length) {
      const lines = repeats.map(({a, b, meetings}) => node("li",
        `${relay.guestLabel(supper, a)} and ${relay.guestLabel(supper, b)} · together in ${quantity(meetings, "earlier round")}`));
      el("repeat-list").replaceChildren(...lines);
      el("pair-details").hidden = false;
    }
  }

  function rosterRow(guest, id) {
    const name = relay.guestLabel(supper, id);
    const row = node("tr");
    row.classList.toggle("away", !guest.here);
    const here = node("input");
    here.type = "checkbox";
    here.checked = guest.here;
    here.setAttribute("aria-label", name + " is here");
    const home = node("select");
    home.setAttribute("aria-label", "Table choice for " + name);
    home.append(option("", "May move"),
      ...supper.tables.map((table, i) => option(i, "Stay at " + table.name)));
    home.value = guest.home ?? "";
    function update() {
      supper = relay.updateGuest(supper, id, here.checked, home.value === "" ? null : Number(home.value));
      dirty = true;
      row.classList.toggle("away", !here.checked);
      remember();
      showBoard();
      notice(`Guest list updated for round ${supper.rounds.length + 1}.`);
    }
    here.addEventListener("change", update);
    home.addEventListener("change", update);
    const attendance = node("td");
    const guestName = node("th", name);
    guestName.scope = "row";
    guestName.className = "guest-label";
    const choice = node("td");
    attendance.append(here);
    choice.append(home);
    row.append(attendance, guestName, choice);
    return row;
  }

  function render() {
    el("supper-title").textContent = supper.title;
    document.title = supper.title + " · Table Relay";
    el("guests").replaceChildren(...supper.guests.map(rosterRow));
    const finished = supper.rounds.length === relay.limits.rounds;
    el("add-guest").hidden = finished;
    el("roster-hint").textContent = finished
      ? "All rounds are seated. Choose a round above to see its table assignments."
      : "Check who is here for the next round. A fixed table keeps a guest in place.";
    if (finished) {
      for (const control of el("guests").querySelectorAll("input, select")) control.disabled = true;
    }
    el("empty-roster").hidden = !!supper.guests.length;
    el("roster-table").hidden = !supper.guests.length;
    showBoard();
  }

  el("round-action").addEventListener("click", () => {
    if (view === supper.rounds.length) {
      supper = relay.seatRound(supper);
      dirty = true;
      notice(`Round ${view + 1} seated. Its table assignments are saved in this supper.`);
    } else {
      view = supper.rounds.length;
      notice();
    }
    remember();
    render();
  });
  el("round-select").addEventListener("change", event => {
    view = Number(event.target.value);
    remember();
    showBoard();
    notice();
  });
  el("print-round").addEventListener("click", () => window.print());
  el("add-guest").addEventListener("submit", event => {
    event.preventDefault();
    try {
      supper = relay.addGuest(supper, el("guest-name").value);
      dirty = true;
      remember();
      render();
      notice(`${relay.guestLabel(supper, supper.guests.length - 1)} checked in for round ${supper.rounds.length + 1}.`);
      el("guest-name").value = "";
      el("guest-name").focus();
    } catch (error) { notice(error.message); }
  });

  function replaceSupper(next, edited) {
    if (dirty && !window.confirm("Replace the supper in this tab? To keep the current supper, cancel and choose Save supper.")) return false;
    supper = next;
    view = Math.max(0, next.rounds.length - 1);
    dirty = edited;
    el("guest-name").value = "";
    el("pair-details").open = false;
    remember();
    render();
    return true;
  }

  el("save-supper").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(supper, null, 2)], {type: "application/json"}));
    const link = node("a");
    link.download = "table-relay-supper.json";
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    dirty = false;
    remember();
    notice("Supper file prepared with the guest list and all seated rounds.");
  });
  el("open-supper").addEventListener("click", () => el("supper-file").click());
  el("supper-file").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    el("open-supper").disabled = true;
    try {
      if (file.size > 256 * 1024) throw new Error("Choose a supper file under 256 KiB.");
      const next = relay.readSupper(JSON.parse(await file.text()));
      if (replaceSupper(next, false)) notice("Opened " + file.name + ".");
    } catch (error) {
      notice("Could not open supper. " + error.message);
    } finally {
      event.target.value = "";
      el("open-supper").disabled = false;
    }
  });

  const layout = el("setup-tables");
  function labelTableInputs() {
    Array.from(layout.children).forEach((row, i) => {
      row.children[0].setAttribute("aria-label", `Table ${i + 1} name`);
      row.children[1].setAttribute("aria-label", `Chairs at table ${i + 1}`);
      row.children[2].setAttribute("aria-label", `Remove table ${i + 1}`);
      row.children[2].disabled = layout.children.length === 1;
    });
    el("add-table").disabled = layout.children.length >= relay.limits.tables;
  }

  function addTable(name = "") {
    const row = node("div");
    row.className = "table-inputs";
    const table = node("input");
    table.name = "table-name";
    table.placeholder = "Table name";
    table.required = true;
    table.maxLength = relay.limits.label;
    table.value = name;
    const seats = node("input");
    seats.name = "chairs";
    seats.type = "number";
    seats.min = 2;
    seats.max = relay.limits.seats;
    seats.required = true;
    seats.value = 4;
    const remove = node("button", "Remove");
    remove.type = "button";
    remove.addEventListener("click", () => { row.remove(); labelTableInputs(); });
    row.append(table, seats, remove);
    layout.append(row);
    labelTableInputs();
    return table;
  }

  el("new-supper").addEventListener("click", () => {
    el("setup-form").reset();
    layout.replaceChildren();
    addTable("Window");
    addTable("Garden");
    el("setup-error").hidden = true;
    el("setup").showModal();
  });
  el("add-table").addEventListener("click", () => addTable().focus());
  el("cancel-setup").addEventListener("click", () => el("setup").close());
  el("setup-form").addEventListener("submit", event => {
    event.preventDefault();
    const form = new FormData(event.target);
    const chairs = form.getAll("chairs");
    const tables = form.getAll("table-name").map((name, i) => ({name, seats: Number(chairs[i])}));
    const names = el("setup-guests").value.split("\n").map(name => name.trim()).filter(Boolean);
    try {
      const next = relay.createSupper(el("setup-title-input").value, tables, names);
      if (!replaceSupper(next, true)) return;
      el("setup").close();
      notice();
    } catch (error) {
      el("setup-error").textContent = error.message;
      el("setup-error").hidden = false;
    }
  });

  try {
    const stored = sessionStorage.getItem(key);
    if (stored) {
      const saved = JSON.parse(stored);
      supper = relay.readSupper(saved.supper);
      const max = Math.min(supper.rounds.length, relay.limits.rounds - 1);
      view = Number.isInteger(saved.view) && saved.view >= 0 && saved.view <= max
        ? saved.view : Math.max(0, supper.rounds.length - 1);
      dirty = saved.dirty === true;
    }
  } catch {
    notice("This tab could not restore a supper. Open a saved supper file to continue.");
    el("storage-note").textContent = "Save supper to keep your guest list and seated rounds.";
  }
  render();
})();
