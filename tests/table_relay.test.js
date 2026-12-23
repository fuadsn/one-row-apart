"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const relay = require("../src/one_row_apart/table_relay_assets/seating.js");

function checkSeats(supper, round) {
  const attending = supper.guests.flatMap((guest, i) => guest.here ? [i] : []);
  assert.deepEqual(round.flat().sort((a, b) => a - b), attending);
  assert.equal(round.length, supper.tables.length);
  round.forEach((group, table) => {
    assert.ok(group.length <= supper.tables[table].seats);
    for (const id of group) {
      const {home} = supper.guests[id];
      assert.ok(home === null || home === table);
    }
  });
}

test("nine neighbors meet 27 different pairs across three called rounds", () => {
  let supper = relay.example();
  const met = new Set();
  for (let r = 0; r < 3; r++) {
    const preview = relay.nextSeating(supper);
    checkSeats(supper, preview);
    assert.deepEqual(preview.map(group => group.length), [3, 3, 3]);
    assert.deepEqual(relay.pairings(supper, preview, r), {first: 9, repeats: []});
    for (const group of preview) {
      for (const a of group) {
        for (const b of group.filter(other => other > a)) {
          assert.ok(!met.has([a, b].join(",")));
          met.add([a, b].join(","));
        }
      }
    }
    const called = relay.seatRound(supper);
    assert.equal(supper.rounds.length, r);
    assert.deepEqual(called.rounds[r], preview);
    supper = called;
  }
  assert.equal(met.size, 27);
});

test("a late arrival joins the next course and a second host can continue the supper", () => {
  const first = relay.seatRound(relay.example());
  const savedFirst = JSON.stringify(first.rounds[0]);
  const withNell = relay.addGuest(first, "Nell");
  const preview = relay.nextSeating(withNell);
  checkSeats(withNell, preview);
  assert.deepEqual(relay.pairings(withNell, preview, 1), {first: 12, repeats: []});
  const second = relay.seatRound(withNell);
  const reopened = relay.readSupper(JSON.parse(JSON.stringify(second)));
  assert.deepEqual(reopened, second);
  assert.equal(JSON.stringify(reopened.rounds[0]), savedFirst);
  assert.equal(reopened.guests[9].name, "Nell");
  assert.ok(!reopened.rounds[0].flat().includes(9));
  assert.deepEqual(reopened.rounds[1], preview);
  assert.deepEqual(relay.nextSeating(reopened), relay.nextSeating(second));
  // Looking back at the first round counts only meetings before that round.
  assert.equal(relay.pairings(reopened, reopened.rounds[0], 0).first, 9);
});

test("guests can step out, switch a fixed table and come back without rewriting the past", () => {
  const first = relay.seatRound(relay.example());
  const absent = relay.updateGuest(first, 0, false, 2);
  const second = relay.seatRound(absent);
  assert.ok(second.rounds[0][0].includes(0));
  assert.ok(!second.rounds[1].flat().includes(0));
  const returned = relay.updateGuest(second, 0, true, 2);
  const third = relay.seatRound(returned);
  assert.ok(third.rounds[2][2].includes(0));
  checkSeats(returned, third.rounds[2]);
  assert.deepEqual(relay.readSupper(third).rounds.slice(0, 2), second.rounds);
});

test("a room with too few chairs refuses the whole round and recovers after check-out", () => {
  let supper = relay.createSupper("Lunch", [{name: "Porch", seats: 2}], ["Jo", "Jo", "Paz"]);
  assert.throws(() => relay.seatRound(supper), /3 guests are here for 2 chairs/);
  assert.deepEqual(supper.rounds, []);
  supper = relay.updateGuest(supper, 2, false, null);
  assert.deepEqual(relay.nextSeating(supper), [[0, 1]]);
  assert.equal(relay.guestLabel(supper, 0), "Jo (#1)");
  assert.equal(relay.guestLabel(supper, 1), "Jo (#2)");
});

test("too many fixed guests at one table are actionable even with spare chairs elsewhere", () => {
  const tables = [{name: "Bar", seats: 2}, {name: "Window", seats: 5}];
  let supper = relay.createSupper("Exchange", tables, ["Jan", "Paz", "Kim", "Cam"]);
  for (let id = 0; id < 3; id++) supper = relay.updateGuest(supper, id, true, 0);
  assert.throws(() => relay.seatRound(supper), /3 guests need to stay at Bar, which has 2 chairs/);
  const fixed = relay.updateGuest(supper, 1, true, null);
  checkSeats(fixed, relay.nextSeating(fixed));
  assert.deepEqual(supper.rounds, []);
});

test("low turnout keeps people together, with uneven capacities and a full fixed table", () => {
  const tables = [{name: "One", seats: 2}, {name: "Two", seats: 2}, {name: "Long", seats: 6}];
  let supper = relay.createSupper("Coffee", tables, []);
  assert.throws(() => relay.seatRound(supper), /at least two guests/);
  supper = relay.addGuest(supper, "Eli");
  assert.throws(() => relay.seatRound(supper), /at least two guests/);
  for (const name of ["Lou", "An"]) supper = relay.addGuest(supper, name);
  assert.deepEqual(relay.nextSeating(supper).map(g => g.length), [0, 0, 3]);
  for (const name of ["Remy", "Cam", "Jay", "Mo"]) supper = relay.addGuest(supper, name);
  for (let id = 0; id < 5; id++) supper = relay.updateGuest(supper, id, true, 2);
  const plan = relay.nextSeating(supper);
  checkSeats(supper, plan);
  assert.deepEqual(plan.map(g => g.length), [2, 0, 5]);
});

test("unavoidable pairs name both people and count each past meeting once", () => {
  let supper = relay.createSupper("Two chairs", [{name: "Elm", seats: 2}], ["Ty", "Pat"]);
  for (let i = 0; i < 3; i++) supper = relay.seatRound(supper);
  const pair = relay.pairings(supper, supper.rounds[2], 2);
  assert.equal(pair.first, 0);
  assert.deepEqual(pair.repeats, [{a: 0, b: 1, meetings: 2}]);
  assert.deepEqual(relay.pairings(supper, supper.rounds[0], 0), {first: 1, repeats: []});
});

test("varied turnouts and table sizes always seat each attendee exactly once", () => {
  for (let tableCount = 1; tableCount <= 8; tableCount++) {
    const tables = Array.from({length: tableCount}, (_, i) => ({name: String(i), seats: 2 + i % 6}));
    const chairs = tables.reduce((sum, table) => sum + table.seats, 0);
    for (let n = 2; n <= chairs; n++) {
      const names = Array.from({length: n}, (_, i) => "Guest " + i);
      let supper = relay.createSupper("Open house", tables, names);
      for (let t = 0; t < Math.min(tables.length, n); t++) supper = relay.updateGuest(supper, t, true, t);
      for (let round = 0; round < 3; round++) {
        const plan = relay.nextSeating(supper);
        checkSeats(supper, plan);
        const called = relay.seatRound(supper);
        assert.deepEqual(plan, called.rounds[round]);
        supper = called;
      }
    }
  }
});

test("import validates guest identities, tables and saved seatings before accepting a file", () => {
  const valid = relay.seatRound(relay.example());
  const cases = [
    data => { data.format = "other.v1"; },
    data => { data.title = " "; },
    data => { data.tables[0].seats = 2.5; },
    data => { data.tables[1].name = data.tables[0].name; },
    data => { data.guests[0].home = data.tables.length; },
    data => { data.guests[0].here = 1; },
    data => { data.rounds[0].pop(); },
    data => { data.rounds[0][0][0] = -1; },
    data => { data.rounds[0][0][0] = data.rounds[0][1][0]; },
    data => { data.rounds[0][0].push(5, 6); },
    data => { data.rounds[0] = [[], [], []]; },
  ];
  for (const corrupt of cases) {
    const copy = structuredClone(valid);
    corrupt(copy);
    assert.throws(() => relay.readSupper(copy));
  }
  const separate = relay.readSupper(valid);
  separate.guests[0].name = "Edited";
  separate.rounds[0][0].pop();
  assert.equal(valid.guests[0].name, "Asha");
  assert.equal(valid.rounds[0][0].length, 3);
});

test("a full supper file still reopens at the round limit", () => {
  let supper = relay.createSupper("All evening", [{name: "Elm", seats: 2}], ["Ty", "Pat"]);
  for (let i = 0; i < relay.limits.rounds; i++) supper = relay.seatRound(supper);
  assert.deepEqual(relay.readSupper(supper), supper);
  assert.throws(() => relay.seatRound(supper), /All 32 rounds have been seated/);
});
