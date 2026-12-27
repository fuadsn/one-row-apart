"use strict";

const Mendboard = (() => {
  const FORMAT = "mendboard.clinic.v1";
  const MAX_ITEMS = 120;
  const MAX_STATIONS = 12;
  const STATUSES = [
    ["waiting", "Waiting"],
    ["bench", "At bench"],
    ["fixed", "Fixed"],
    ["parts", "Needs part"],
    ["advice", "Advice given"],
    ["ended", "Could not fix"],
  ];
  const STATUS = Object.fromEntries(STATUSES);

  function text(value, label, limit) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > limit) {
      throw new Error(`${label} needs 1 to ${limit} characters.`);
    }
    return value.trim();
  }

  function whole(value, min, max, label) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
    }
    return value;
  }

  function stationRecord(raw, index) {
    return {
      id: text(raw?.id ?? `s${index + 1}`, "Station id", 24),
      name: text(raw?.name, "Station name", 40),
      focus: text(raw?.focus, "Station focus", 60),
      slots: whole(raw?.slots, 1, 8, "Bench slots"),
      fixer: typeof raw?.fixer === "string" ? raw.fixer.trim().slice(0, 40) : "",
    };
  }

  function statusOf(value) {
    if (!Object.hasOwn(STATUS, value)) throw new Error("Choose a known repair status.");
    return value;
  }

  function itemRecord(raw, stations) {
    const station = raw?.station === null || raw?.station === "" ? null : text(raw.station, "Station", 24);
    if (station !== null && !stations.some(s => s.id === station)) {
      throw new Error("Choose a station from this clinic.");
    }
    const status = statusOf(raw?.status ?? "waiting");
    return {
      id: text(raw?.id, "Ticket number", 24),
      owner: text(raw?.owner, "Owner name", 40),
      item: text(raw?.item, "Item", 60),
      issue: text(raw?.issue, "Problem", 140),
      station,
      status,
      fixer: typeof raw?.fixer === "string" ? raw.fixer.trim().slice(0, 40) : "",
      note: typeof raw?.note === "string" ? raw.note.trim().slice(0, 160) : "",
      checked: typeof raw?.checked === "string" ? raw.checked.trim().slice(0, 40) : "front desk",
    };
  }

  function uniqueBy(items, key, label) {
    const seen = new Set();
    for (const item of items) {
      const value = item[key].toLowerCase();
      if (seen.has(value)) throw new Error(`${label} must be unique.`);
      seen.add(value);
    }
  }

  function read(raw) {
    if (raw?.format !== FORMAT || raw.version !== 1) {
      throw new Error("Choose a Mendboard clinic file (version 1).");
    }
    const clinic = {
      format: FORMAT,
      version: 1,
      name: text(raw.name, "Clinic name", 80),
      date: text(raw.date, "Clinic date", 40),
      stations: [],
      items: [],
      next: whole(raw.next ?? 1, 1, 9999, "Next ticket"),
    };
    if (!Array.isArray(raw.stations) || raw.stations.length < 1 || raw.stations.length > MAX_STATIONS) {
      throw new Error(`A clinic needs 1 to ${MAX_STATIONS} stations.`);
    }
    clinic.stations = raw.stations.map(stationRecord);
    uniqueBy(clinic.stations, "id", "Station ids");
    uniqueBy(clinic.stations, "name", "Station names");
    if (!Array.isArray(raw.items) || raw.items.length > MAX_ITEMS) {
      throw new Error(`A clinic can hold up to ${MAX_ITEMS} items.`);
    }
    clinic.items = raw.items.map(item => itemRecord(item, clinic.stations));
    uniqueBy(clinic.items, "id", "Ticket numbers");
    return clinic;
  }

  function sample() {
    return read({
      format: FORMAT, version: 1, next: 6,
      name: "Riverside Repair Café", date: "Saturday 27 December 2026",
      stations: [
        {id: "sewing", name: "Sewing table", focus: "Torn seams, buttons, patches", slots: 2, fixer: "Mina"},
        {id: "small-electric", name: "Small electrics", focus: "Lamps, kettles, radios", slots: 2, fixer: "Jo"},
        {id: "bikes", name: "Bike stand", focus: "Brakes, tyres, chains", slots: 1, fixer: "Arun"},
      ],
      items: [
        {id: "R-001", owner: "Pat", item: "Wool coat", issue: "Pocket lining torn at seam", station: "sewing", status: "bench", fixer: "Mina", note: "Pinned at front desk.", checked: "front desk"},
        {id: "R-002", owner: "Lee", item: "Desk lamp", issue: "Switch feels loose, light flickers", station: "small-electric", status: "waiting", fixer: "", note: "Owner brought spare bulb.", checked: "front desk"},
        {id: "R-003", owner: "Sam", item: "Kids bike", issue: "Rear brake squeals and slips", station: "bikes", status: "parts", fixer: "Arun", note: "Needs new brake pads.", checked: "front desk"},
        {id: "R-004", owner: "Asha", item: "Radio", issue: "No sound, battery door cracked", station: "small-electric", status: "fixed", fixer: "Jo", note: "Reseated battery contact.", checked: "front desk"},
        {id: "R-005", owner: "Tom", item: "Backpack", issue: "Zip separates near base", station: null, status: "waiting", fixer: "", note: "", checked: "front desk"},
      ],
    });
  }

  function ticketId(clinic) {
    const n = whole(clinic.next, 1, 9999, "Next ticket");
    return `R-${String(n).padStart(3, "0")}`;
  }

  function addItem(clinic, fields) {
    const next = read(clinic);
    if (next.items.length >= MAX_ITEMS) throw new Error(`A clinic can hold up to ${MAX_ITEMS} items.`);
    const item = itemRecord({
      id: ticketId(next),
      owner: fields.owner,
      item: fields.item,
      issue: fields.issue,
      station: fields.station || null,
      status: "waiting",
      fixer: "",
      note: fields.note || "",
      checked: fields.checked || "front desk",
    }, next.stations);
    if (next.items.some(existing => existing.id === item.id)) {
      throw new Error(`Ticket ${item.id} already exists. Save and reopen the clinic.`);
    }
    next.items.push(item);
    next.next = next.next + 1;
    return read(next);
  }

  function updateItem(clinic, id, patch) {
    const next = read(clinic);
    const items = next.items.map(item => {
      if (item.id !== id) return item;
      return itemRecord({...item, ...patch}, next.stations);
    });
    if (!next.items.some(item => item.id === id)) throw new Error(`Ticket ${id} was not found.`);
    next.items = items;
    return read(next);
  }

  function summary(clinic) {
    const out = {total: clinic.items.length, waiting: 0, bench: 0, fixed: 0, parts: 0, advice: 0, ended: 0};
    for (const item of clinic.items) out[item.status] = (out[item.status] || 0) + 1;
    out.resolved = out.fixed + out.parts + out.advice + out.ended;
    return out;
  }

  return {FORMAT, MAX_ITEMS, MAX_STATIONS, STATUSES, STATUS, read, sample, addItem, updateItem, summary, ticketId};
})();

if (typeof module !== "undefined") module.exports = Mendboard;
