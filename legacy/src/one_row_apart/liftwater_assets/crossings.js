// Replays contain the visitor's controls and model steps. Every frame uses the live lock rules.
const Crossings = (C => {
    "use strict";

    const direct = {
        alder: ["drain", "lower-gate", "move", "move", "lower-gate", "fill", "upper-gate", "move"],
        market: ["lower-gate", "move", "lower-gate", "fill", "upper-gate", "move", "move",
            "upper-gate", "drain", "lower-gate", "move", "move", "lower-gate", "fill", "upper-gate", "move"],
    };

    function begin(id) {
        return {course: id, events: [], frames: [C.start(id)]};
    }

    function record(run, command) {
        const state = C.act(run.frames.at(-1), command);
        run.events.push(command);
        run.frames.push(state);
        return state;
    }

    function directRun(id) {
        const run = begin(id);
        for (const command of direct[id]) {
            let state = record(run, command);
            while (state.paddle || state.passage) state = record(run, "tick");
        }
        return run;
    }

    function takeOver(run, frame) {
        if (!Number.isInteger(frame) || frame < 0 || frame >= run.frames.length) {
            throw new Error("Choose a moment in the crossing.");
        }
        return {course: run.course, events: run.events.slice(0, frame), frames: run.frames.slice(0, frame + 1)};
    }

    function pack(run) {
        return JSON.stringify({format: "liftwater/1", course: run.course, events: run.events});
    }

    function openFinished(text, id) {
        const data = JSON.parse(text);
        if (data?.format !== "liftwater/1" || data.course !== id || !Array.isArray(data.events)) {
            throw new Error("This crossing belongs to a different model.");
        }
        const run = begin(id);
        for (const command of data.events) record(run, command);
        if (!C.complete(run.frames.at(-1))) throw new Error("The crossing is unfinished.");
        return run;
    }

    function amount(value) {
        return Number(value.toFixed(2)).toString();
    }

    function describe(run, frame) {
        if (frame === 0) return "Starting position";
        const before = run.frames[frame - 1];
        const after = run.frames[frame];
        const event = run.events[frame - 1];
        if (event.endsWith("-gate")) {
            const side = after.gate || before.gate;
            return (after.gate ? "Opened" : "Closed") + " the " + side + " gate";
        }
        if (event === "move" || before.passage) {
            const trip = before.passage || after.passage;
            const verb = trip.direction === "in" ? "entering the chamber" : "leaving for the " + trip.side + " canal";
            if (after.passage) return trip.name + " is " + verb;
            return trip.direction === "in" ? trip.name + " is in the chamber" : trip.name + " reached the " + trip.side + " canal";
        }
        if (event === "shut") return "Shut the paddle during flow";
        if (event === "drain") return "Opened the drain to the lower canal";
        if (event === "fill") return "Opened the feed from the upper canal";
        if (event === "pond") return "Connected the chamber and the side pond";
        const delta = after.chamber - before.chamber;
        if (before.paddle === "pond") {
            return amount(Math.abs(delta)) + " m³ moved " + (delta > 0 ? "from" : "into") + " the side pond";
        }
        return delta > 0 ? "Drew " + amount(delta) + " m³ from the upper canal" :
            "Released " + amount(-delta) + " m³ into the lower canal";
    }

    return {begin, record, directRun, takeOver, pack, openFinished, describe, amount};
})(typeof module !== "undefined" && module.exports ? require("./canal.js") : Liftwater);
if (typeof module !== "undefined" && module.exports) module.exports = Crossings;
