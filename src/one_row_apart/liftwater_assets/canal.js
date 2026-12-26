// The chamber and side pond each hold 20 m³ per metre above low water.
const Liftwater = (() => {
    "use strict";

    const AREA = 20;
    const FULL = 80;
    const FLOW = 10;       // Maximum transfer in one model step, in cubic metres.
    const PASSAGE = 4;     // Steps for a boat to pass a gate.
    const courses = {
        alder: {
            title: "Alder Cut", target: 60, chamber: FULL, pond: 0, aboard: "Fern",
            brief: "Bring Fern down and Wren up. Try to draw 60 m³ or less from the upper canal.",
            fleet: [{name: "Fern", from: "upper"}, {name: "Wren", from: "lower"}],
        },
        market: {
            title: "Market Morning", target: 115, chamber: 0, pond: 40, aboard: null,
            brief: "Two boats need a lift and one is coming down. Deliver all three on 115 m³ or less.",
            fleet: [{name: "Pip", from: "lower"}, {name: "Otter", from: "upper"}, {name: "Lark", from: "lower"}],
        },
    };

    function course(id) {
        if (!Object.hasOwn(courses, id)) throw new Error("Unknown crossing.");
        return courses[id];
    }

    function start(id) {
        const {chamber, pond, aboard} = course(id);
        return {course: id, chamber, pond, aboard, delivered: [], drawn: 0, released: 0,
            gate: null, paddle: null, passage: null};
    }

    function destination(boat) {
        return boat.from === "lower" ? "upper" : "lower";
    }

    function waiting(s, side) {
        return course(s.course).fleet.filter(b => b.from === side &&
            b.name !== s.aboard && !s.delivered.includes(b.name));
    }

    function complete(s) {
        return s.delivered.length === course(s.course).fleet.length;
    }

    function nextPassage(s) {
        if (!s.gate) return null;
        if (s.aboard) {
            const boat = course(s.course).fleet.find(b => b.name === s.aboard);
            if (destination(boat) !== s.gate) return null;
            return {name: boat.name, direction: "out", side: s.gate, step: 0};
        }
        const boat = waiting(s, s.gate)[0];
        return boat ? {name: boat.name, direction: "in", side: s.gate, step: 0} : null;
    }

    function blocked(s, command) {
        if (complete(s)) return "All boats have arrived.";
        if (command === "tick") return s.passage || s.paddle ? "" : "The model is at rest.";
        if (s.passage) return "Wait for the boat to clear the gate.";
        if (command === "shut") return s.paddle ? "" : "All paddles are shut.";
        if (s.paddle) return "Shut the working paddle or wait for the water to settle.";
        if (command === "lower-gate" || command === "upper-gate") {
            const side = command === "lower-gate" ? "lower" : "upper";
            if (s.gate === side) return "";
            if (s.gate) return "Close the opposite gate first.";
            const level = side === "lower" ? 0 : FULL;
            return s.chamber === level ? "" : "Match the chamber to the " + side + " canal first.";
        }
        if (command === "move") {
            if (!s.gate) return "Open the gate on the boat’s route.";
            if (nextPassage(s)) return "";
            return s.aboard ? s.aboard + " needs the opposite bank." : "No boat is waiting at this gate.";
        }
        if (!["drain", "pond", "fill"].includes(command)) return "Unknown lock control.";
        if (s.gate) return "Close the gate before moving water.";
        if (command === "drain" && s.chamber === 0) return "The chamber is at low water.";
        if (command === "fill" && s.chamber === FULL) return "The chamber is at high water.";
        if (command === "pond" && s.chamber === s.pond) return "The chamber and side pond are level.";
        return "";
    }

    function flow(s) {
        if (s.paddle === "fill") {
            const chamber = Math.min(FULL, s.chamber + FLOW);
            return {...s, chamber, drawn: s.drawn + (chamber - s.chamber), paddle: chamber === FULL ? null : "fill"};
        }
        if (s.paddle === "drain") {
            const chamber = Math.max(0, s.chamber - FLOW);
            return {...s, chamber, released: s.released + (s.chamber - chamber), paddle: chamber === 0 ? null : "drain"};
        }
        const gap = s.chamber - s.pond;
        if (Math.abs(gap) <= 2 * FLOW) {
            const level = (s.chamber + s.pond) / 2;
            return {...s, chamber: level, pond: level, paddle: null};
        }
        const transfer = Math.sign(gap) * FLOW;
        return {...s, chamber: s.chamber - transfer, pond: s.pond + transfer};
    }

    function advanceBoat(s) {
        const passage = {...s.passage, step: s.passage.step + 1};
        if (passage.step < PASSAGE) return {...s, passage};
        if (passage.direction === "in") return {...s, aboard: passage.name, passage: null};
        return {...s, aboard: null, delivered: [...s.delivered, passage.name], passage: null};
    }

    // Every accepted command returns a new state. A rejected command leaves the lock alone.
    function act(s, command) {
        const reason = blocked(s, command);
        if (reason) throw new Error(reason);
        switch (command) {
            case "tick": return s.passage ? advanceBoat(s) : flow(s);
            case "lower-gate": return {...s, gate: s.gate === "lower" ? null : "lower"};
            case "upper-gate": return {...s, gate: s.gate === "upper" ? null : "upper"};
            case "move": return {...s, passage: nextPassage(s)};
            case "shut": return {...s, paddle: null};
            default: return {...s, paddle: command};
        }
    }

    return {AREA, FULL, PASSAGE, courses, course, start, destination, waiting, complete, nextPassage, blocked, act};
})();
if (typeof module !== "undefined" && module.exports) module.exports = Liftwater;
