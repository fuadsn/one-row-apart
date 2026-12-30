"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadAsset(name) {
  const file = path.join(__dirname, "..", "src", "one_row_apart", "mendboard_assets", name);
  const code = fs.readFileSync(file, "utf8");
  const sandbox = {module: {exports: {}}, console};
  vm.runInNewContext(code, sandbox, {filename: file});
  return sandbox.module.exports;
}

const Mendboard = loadAsset("clinic.js");
const Slip = loadAsset("slip.js");

test("sample clinic has believable stations and mixed statuses", () => {
  const clinic = Mendboard.sample();
  assert.equal(clinic.name, "Riverside Repair Café");
  assert.equal(clinic.stations.length, 3);
  assert.equal(clinic.items.length, 5);
  const statuses = new Set(clinic.items.map(i => i.status));
  assert.deepEqual([...statuses].sort(), ["bench", "fixed", "parts", "waiting"]);
  assert.equal(clinic.stations.find(s => s.id === "sewing").slots, 2);
});

test("checking in assigns a ticket, keeps front desk default, and preserves existing items", () => {
  const clinic = Mendboard.sample();
  const next = Mendboard.addItem(clinic, {
    owner: "Nia",
    item: "Toaster",
    issue: "Won't stay down",
    station: "small-electric",
    note: "No crumbs tray",
    checked: "front desk",
  });
  assert.equal(clinic.items.length, 5);
  assert.equal(next.items.length, 6);
  const added = next.items[next.items.length - 1];
  assert.equal(added.id, "R-006");
  assert.equal(added.owner, "Nia");
  assert.equal(added.station, "small-electric");
  assert.equal(added.status, "waiting");
  assert.equal(added.note, "No crumbs tray");
  assert.equal(next.next, 7);
  assert.deepEqual(next.items.slice(0, 5), clinic.items);
});

test("front desk check-in can leave bench undecided and status stays waiting", () => {
  const clinic = Mendboard.sample();
  const next = Mendboard.addItem(clinic, {
    owner: "Bea", item: "Kettle", issue: "Leaking at base", station: null, note: "", checked: "front desk",
  });
  const added = next.items.find(i => i.owner === "Bea");
  assert.equal(added.station, null);
  assert.equal(added.status, "waiting");
});

test("status transitions and reassignment survive a saved clinic handoff", () => {
  let clinic = Mendboard.sample();
  clinic = Mendboard.addItem(clinic, {
    owner: "Nia", item: "Toaster", issue: "Won't stay down", station: "small-electric", note: "", checked: "front desk",
  });
  const items = clinic.items.map(item => {
    if (item.id === "R-002") return {...item, status: "bench", fixer: "Jo", station: "small-electric"};
    if (item.id === "R-003") return {...item, status: "fixed", fixer: "Arun", note: "Fitted donated pads."};
    if (item.id === "R-006") return {...item, station: "small-electric", status: "waiting"};
    return item;
  });
  const saved = JSON.stringify(Mendboard.read({...clinic, items}));
  const reopened = Mendboard.read(JSON.parse(saved));
  const lamp = reopened.items.find(i => i.id === "R-002");
  const bike = reopened.items.find(i => i.id === "R-003");
  const toaster = reopened.items.find(i => i.id === "R-006");
  assert.equal(lamp.status, "bench");
  assert.equal(lamp.fixer, "Jo");
  assert.equal(bike.status, "fixed");
  assert.match(bike.note, /donated pads/);
  assert.equal(toaster.station, "small-electric");
  assert.equal(reopened.items.length, 6);
  assert.equal(reopened.name, clinic.name);
});

test("invalid clinic data is rejected with actionable errors", () => {
  const clinic = Mendboard.sample();
  assert.throws(() => Mendboard.addItem(clinic, {owner: "", item: "Lamp", issue: "Broken", station: null}),
    /Owner name/);
  assert.throws(() => Mendboard.addItem({...clinic, stations: []}, {owner: "A", item: "B", issue: "C"}),
    /1 to 12 stations/);
  assert.throws(() => Mendboard.read({...clinic, items: [{...clinic.items[0], station: "nope"}]}),
    /station from this clinic/);
  assert.throws(() => Mendboard.read({...clinic, items: [{...clinic.items[0], status: "lost"}]}),
    /known repair status/);
  assert.throws(() => Mendboard.read({name: "x"}), /Mendboard clinic file/);
});

test("printable slip contains the ticket details and escapes user text", () => {
  const clinic = Mendboard.sample();
  const item = {...clinic.items[1], note: "<bring manual> & ask first"};
  const html = Slip.render(item, clinic);
  assert.match(html, /R-002/);
  assert.match(html, /Lee/);
  assert.match(html, /Desk lamp/);
  assert.match(html, /Small electrics/);
  assert.match(html, /Switch feels loose/);
  assert.match(html, /&lt;bring manual&gt; &amp; ask first/);
  assert.doesNotMatch(html, /<bring manual>/);
});
