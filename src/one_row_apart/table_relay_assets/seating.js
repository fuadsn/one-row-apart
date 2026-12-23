/* The same seating engine runs from a local file in a browser and in the tests. */
"use strict";

const TableRelay = (() => {
  const FORMAT = "table-relay.supper.v1";
  const limits = {tables: 16, seats: 16, guests: 128, rounds: 32, label: 80};

  function label(value, kind) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > limits.label) {
      throw new Error(`Give each ${kind} a name of 1 to ${limits.label} characters.`);
    }
    return value.trim();
  }

  function inRange(value, min, max) {
    return Number.isInteger(value) && value >= min && value <= max;
  }

  function guestRecord(guest, tableCount) {
    if (typeof guest?.here !== "boolean" ||
        (guest.home !== null && !inRange(guest.home, 0, tableCount - 1))) {
      throw new Error("Each guest needs an attendance choice and a valid table choice.");
    }
    return {name: label(guest.name, "guest"), here: guest.here, home: guest.home};
  }

  function readSupper(data) {
    if (data?.format !== FORMAT) throw new Error("Choose a Table Relay supper file.");
    const title = label(data.title, "supper");
    if (!Array.isArray(data.tables) || !inRange(data.tables.length, 1, limits.tables)) {
      throw new Error(`Set up between 1 and ${limits.tables} tables.`);
    }
    const tables = data.tables.map(table => {
      const name = label(table?.name, "table");
      if (!inRange(table.seats, 2, limits.seats)) {
        throw new Error(`${name} needs between 2 and ${limits.seats} chairs.`);
      }
      return {name, seats: table.seats};
    });
    if (new Set(tables.map(table => table.name.toLowerCase())).size !== tables.length) {
      throw new Error("Give each table a different name so guests can find it.");
    }
    if (!Array.isArray(data.guests) || data.guests.length > limits.guests) {
      throw new Error(`A supper can have up to ${limits.guests} guests.`);
    }
    const guests = data.guests.map(guest => guestRecord(guest, tables.length));
    if (!Array.isArray(data.rounds) || data.rounds.length > limits.rounds) {
      throw new Error(`A supper can have up to ${limits.rounds} rounds.`);
    }
    // Guest and table indices are stable. Attendance and fixed seats may have
    // changed since an earlier round, so validate its actual seating on its own.
    const rounds = data.rounds.map((round, index) => {
      if (!Array.isArray(round) || round.length !== tables.length) {
        throw new Error(`Round ${index + 1} needs a seating for every table.`);
      }
      const seen = new Set();
      const seating = round.map((group, t) => {
        if (!Array.isArray(group) || group.length > tables[t].seats) {
          throw new Error(`Check the seating at ${tables[t].name} in round ${index + 1}.`);
        }
        for (const id of group) {
          if (!inRange(id, 0, guests.length - 1) || seen.has(id)) {
            throw new Error(`Round ${index + 1} contains an unknown or repeated guest.`);
          }
          seen.add(id);
        }
        return group.slice();
      });
      if (seen.size < 2) throw new Error(`Round ${index + 1} needs at least two guests.`);
      return seating;
    });
    return {format: FORMAT, title, tables, guests, rounds};
  }

  function createSupper(title, tables, names) {
    const guests = names.map(name => ({name, here: true, home: null}));
    return readSupper({format: FORMAT, title, tables, guests, rounds: []});
  }

  function example() {
    const supper = createSupper("Juniper Hall supper",
      ["Window", "Garden", "Hearth"].map(name => ({name, seats: 4})),
      ["Asha", "Inez", "Tom", "Kit", "Sal", "Bo", "Noor", "Ren", "Luz"]);
    supper.tables.forEach((_, index) => { supper.guests[index].home = index; });
    return supper;
  }

  function addGuest(supper, name) {
    if (supper.guests.length >= limits.guests) {
      throw new Error(`The guest list holds up to ${limits.guests} people.`);
    }
    const guest = {name: label(name, "guest"), here: true, home: null};
    return {...supper, guests: [...supper.guests, guest]};
  }

  function updateGuest(supper, id, here, home) {
    const guests = supper.guests.slice();
    if (!inRange(id, 0, guests.length - 1)) throw new Error("Choose a guest from the list.");
    guests[id] = guestRecord({name: guests[id].name, here, home}, supper.tables.length);
    return {...supper, guests};
  }

  function guestLabel(supper, id) {
    const name = supper.guests[id].name;
    return supper.guests.some((guest, i) => i !== id && guest.name === name)
      ? `${name} (#${id + 1})` : name;
  }

  function eachPair(round, visit) {
    for (const group of round) {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) visit(group[i], group[j]);
      }
    }
  }

  function meetingCounts(supper, before) {
    const counts = supper.guests.map(() => new Uint8Array(supper.guests.length));
    for (const round of supper.rounds.slice(0, before)) {
      eachPair(round, (a, b) => { counts[a][b]++; counts[b][a]++; });
    }
    return counts;
  }

  function pairings(supper, round, before) {
    const counts = meetingCounts(supper, before);
    const repeats = [];
    let first = 0;
    eachPair(round, (a, b) => {
      if (counts[a][b]) repeats.push({a, b, meetings: counts[a][b]});
      else first++;
    });
    return {first, repeats};
  }

  function targetSizes(tables, fixed, moving, order) {
    const sizes = fixed.map(group => group.length);
    for (const i of order) {
      if (sizes[i] > tables[i].seats) {
        throw new Error(`${sizes[i]} guests need to stay at ${tables[i].name}, which has ${tables[i].seats} chairs. Change a table choice on the guest list.`);
      }
    }
    // Give a lone host company, then open unused tables in pairs. This keeps a
    // small turnout together. When room permits, balance the remaining places.
    for (const i of order) {
      if (moving && sizes[i] === 1) { sizes[i]++; moving--; }
    }
    for (const i of order) {
      if (moving >= 2 && sizes[i] === 0) { sizes[i] = 2; moving -= 2; }
    }
    while (moving > 0) {
      const available = order.filter(i => sizes[i] < tables[i].seats);
      const active = available.filter(i => sizes[i] > 0);
      const next = active.length
        ? active.reduce((a, b) => sizes[a] <= sizes[b] ? a : b)
        : available[0];
      sizes[next]++;
      moving--;
    }
    return sizes;
  }

  // A repeatable shuffle makes previews and a reopened supper agree on ties.
  function shuffle(items, seed) {
    const order = items.slice();
    for (let i = order.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor((seed / 4294967296) * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  }

  function nextSeating(supper) {
    const {tables, guests, rounds} = supper;
    if (rounds.length >= limits.rounds) throw new Error(`All ${limits.rounds} rounds have been seated.`);
    const fixed = tables.map(() => []);
    const moving = [];
    let present = 0;
    guests.forEach((guest, id) => {
      if (!guest.here) return;
      present++;
      if (guest.home === null) moving.push(id);
      else fixed[guest.home].push(id);
    });
    if (present < 2) throw new Error("Check in at least two guests to seat a round.");
    const chairs = tables.reduce((sum, table) => sum + table.seats, 0);
    if (present > chairs) {
      throw new Error(`${present} guests are here for ${chairs} chairs. Check attendance before seating this round.`);
    }
    const order = tables.map((_, i) => (i + rounds.length) % tables.length);
    order.sort((a, b) => tables[b].seats - tables[a].seats);
    const targets = targetSizes(tables, fixed, moving.length, order);
    const counts = meetingCounts(supper, rounds.length);
    let best, lowestCost = Infinity;
    for (let attempt = 0; attempt < 32; attempt++) {
      const groups = fixed.map(group => group.slice());
      const seed = 65537 * (rounds.length + 1) + 7919 * attempt;
      const arrivals = attempt ? shuffle(moving, seed) : moving;
      const choices = attempt ? shuffle(order, seed + 1) : order;
      let cost = 0;
      for (const guest of arrivals) {
        let choice, least = Infinity;
        for (const t of choices) {
          if (groups[t].length === targets[t]) continue;
          const prior = groups[t].reduce((sum, other) => sum + counts[guest][other], 0);
          if (prior < least) { choice = t; least = prior; }
        }
        groups[choice].push(guest);
        cost += least;
      }
      if (cost < lowestCost) { best = groups; lowestCost = cost; }
      if (cost === 0) break;
    }
    return best;
  }

  function seatRound(supper) {
    return {...supper, rounds: [...supper.rounds, nextSeating(supper)]};
  }

  return {limits, createSupper, readSupper, example, addGuest, updateGuest, guestLabel,
    nextSeating, seatRound, pairings};
})();

if (typeof module !== "undefined" && module.exports) module.exports = TableRelay;
