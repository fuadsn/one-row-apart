const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/one_row_apart/liftwater_assets/canal.js");
const R = require("../src/one_row_apart/liftwater_assets/crossings.js");

function settle(run, command) {
    let state = R.record(run, command);
    while (state.paddle || state.passage) state = R.record(run, "tick");
    return state;
}

function balanced(s) {
    const initial = C.course(s.course);
    const accounted = s.chamber + s.pond + s.released;
    assert.ok(Math.abs(accounted - (initial.chamber + initial.pond + s.drawn)) < 1e-8);
    assert.ok(s.chamber >= 0 && s.chamber <= C.FULL);
    assert.ok(s.pond >= 0 && s.pond <= C.FULL);
    if (s.gate) {
        assert.equal(s.paddle, null);
        assert.equal(s.chamber, s.gate === "upper" ? C.FULL : 0);
    }
    if (s.passage) {
        assert.equal(s.passage.side, s.gate);
        assert.equal(s.passage.direction === "in" ? null : s.passage.name, s.aboard);
    }
    const names = [...C.waiting(s, "lower"), ...C.waiting(s, "upper")].map(b => b.name);
    if (s.aboard) names.push(s.aboard);
    names.push(...s.delivered);
    assert.deepEqual(names.sort(), initial.fleet.map(b => b.name).sort());
}

test("Alder Cut meters both routes to the same two destinations", () => {
    const direct = R.directRun("alder");
    const run = R.begin("alder");
    const stored = settle(run, "pond");
    assert.deepEqual([stored.chamber, stored.pond, stored.drawn, stored.released], [40,40,0,0]);
    for (const cmd of ["drain", "lower-gate", "move", "move", "lower-gate"]) settle(run, cmd);
    const reused = settle(run, "pond");
    assert.deepEqual([reused.aboard, reused.chamber / C.AREA, reused.pond, reused.released], ["Wren",1,20,40]);
    for (const cmd of ["fill", "upper-gate", "move"]) settle(run, cmd);
    const final = run.frames.at(-1), baseline = direct.frames.at(-1);
    assert.deepEqual(final.delivered, ["Fern", "Wren"]);
    assert.deepEqual(final.delivered, baseline.delivered);
    assert.deepEqual([final.chamber, final.pond, final.drawn, final.released], [80,20,60,40]);
    assert.equal(baseline.drawn, 80);
    assert.ok(C.complete(final));
    assert.throws(() => R.record(run, "move"), /arrived/);
    for (const state of [...run.frames, ...direct.frames]) balanced(state);
});

test("Market Morning uses its opening store and admits waiting boats in order", () => {
    const run = R.begin("market");
    assert.deepEqual(C.waiting(run.frames[0], "lower").map(b => b.name), ["Pip", "Lark"]);
    for (const cmd of ["lower-gate", "move", "lower-gate", "pond", "fill", "upper-gate", "move",
        "move", "upper-gate", "pond", "drain", "lower-gate", "move", "move", "lower-gate", "pond",
        "fill", "upper-gate", "move"]) settle(run, cmd);
    const final = run.frames.at(-1);
    assert.deepEqual(final.delivered, ["Pip", "Otter", "Lark"]);
    assert.deepEqual([final.chamber, final.pond, final.drawn, final.released], [80,25,115,50]);
    assert.equal(R.directRun("market").frames.at(-1).drawn, 160);
    run.frames.forEach(balanced);
});

test("interlocks refuse unequal surfaces, open water paths and moves through the wrong gate", () => {
    const run = R.begin("alder");
    const reject = (command, message) => {
        const snapshot = structuredClone(run);
        assert.throws(() => R.record(run, command), message);
        assert.deepEqual(run, snapshot);
    };
    reject("lower-gate", /Match/);
    reject("tick", /at rest/);
    reject("move", /Open the gate/);
    reject("unknown", /Unknown/);
    R.record(run, "upper-gate");
    reject("move", /opposite bank/);
    reject("lower-gate", /opposite gate/);
    reject("drain", /Close the gate/);
    R.record(run, "upper-gate");
    R.record(run, "drain");
    reject("upper-gate", /working paddle/);
    reject("pond", /working paddle/);
    R.record(run, "tick");
    R.record(run, "shut");
    reject("upper-gate", /Match/);
    settle(run, "drain");
    R.record(run, "lower-gate");
    R.record(run, "move");
    for (let i = 0; i < C.PASSAGE; i++) {
        reject("lower-gate", /clear the gate/);
        reject("move", /clear the gate/);
        reject("shut", /clear the gate/);
        R.record(run, "tick");
    }
    assert.deepEqual(run.frames.at(-1).delivered, ["Fern"]);
    assert.equal(C.nextPassage(run.frames.at(-1)).name, "Wren");
});

test("taking over during a drain preserves water already spent and permits a fractional pond exchange", () => {
    const direct = R.directRun("alder");
    const original = R.pack(direct);
    const experiment = R.takeOver(direct, 2);
    let s = experiment.frames.at(-1);
    assert.deepEqual([s.paddle, s.chamber, s.released], ["drain",70,10]);
    R.record(experiment, "shut");
    s = settle(experiment, "pond");
    assert.deepEqual([s.chamber,s.pond], [35,35]);
    for (const cmd of ["drain","lower-gate","move","move","lower-gate","pond","fill","upper-gate","move"]) {
        settle(experiment, cmd);
    }
    const final = experiment.frames.at(-1);
    assert.deepEqual([final.drawn, final.released, final.pond], [62.5,45,17.5]);
    assert.deepEqual(R.openFinished(R.pack(experiment), "alder"), experiment);
    assert.equal(R.pack(direct), original);
    assert.equal(direct.frames.at(-1).drawn, 80);
    experiment.frames.forEach(balanced);
});

test("a replay restored during a boat passage finishes with the same boat, route and meter", () => {
    const direct = R.directRun("market"), saved = R.openFinished(R.pack(direct), "market");
    const middle = saved.frames.findIndex(s => s.passage?.name === "Otter" && s.passage.step === 2);
    assert.ok(middle > 0);
    const taken = R.takeOver(saved, middle);
    assert.throws(() => R.record(taken, "upper-gate"), /clear the gate/);
    for (const event of direct.events.slice(middle)) R.record(taken, event);
    assert.deepEqual(taken, direct);
    assert.match(R.describe(taken, middle), /Otter is entering/);
    assert.match(R.describe(taken, middle + 2), /Otter is in the chamber/);
    assert.throws(() => R.takeOver(direct, -1), /moment/);
    assert.throws(() => R.takeOver(direct, direct.frames.length), /moment/);
});

test("stored crossings must reproduce a finished legal run for the selected course", () => {
    const good = JSON.parse(R.pack(R.directRun("alder")));
    for (const bad of [null, {}, {...good, format: "liftwater/2"}, {...good, course:"market"},
        {...good, events: ["tick"]}, {...good, events: good.events.slice(0,-1)},
        {...good, events: [...good.events, "move"]}, {...good, events: ["lower-gate"]}]) {
        assert.throws(() => R.openFinished(JSON.stringify(bad), "alder"));
    }
    assert.throws(() => R.openFinished("{", "alder"));
    assert.throws(() => C.start("__proto__"), /Unknown crossing/);
});

test("interrupted transfers conserve water through repeated fillings, drains and pond reversals", () => {
    const run = R.begin("alder");
    for (let i = 0; i < 64; i++) {
        R.record(run, "drain");
        R.record(run, "tick");
        if (run.frames.at(-1).paddle) R.record(run, "shut");
        if (!C.blocked(run.frames.at(-1), "pond")) settle(run, "pond");
        settle(run, "fill");
        R.record(run, "pond");
        R.record(run, "tick");
        if (run.frames.at(-1).paddle) R.record(run, "shut");
    }
    run.frames.forEach(balanced);
    assert.deepEqual(run.frames[0], C.start("alder"));
    for (let i = 1; i < run.frames.length; i++) {
        assert.ok(run.frames[i].drawn >= run.frames[i-1].drawn);
        assert.ok(run.frames[i].released >= run.frames[i-1].released);
    }
});
