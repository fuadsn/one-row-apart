(() => {
    "use strict";

    const C = Liftwater, R = Crossings;
    const el = id => document.getElementById(id);
    const draw = LockSection.mount(el("section"));
    const sessions = new Map();
    const paddles = {drain: "Drain to lower canal", pond: "Exchange with side pond", fill: "Fill from upper canal"};
    const paddleNames = {drain: "drain", pond: "side pond", fill: "upper feed"};
    let session, replay = null, timer;

    function write(id, value) {
        const element = el(id);
        if (element.textContent !== value) element.textContent = value;
    }

    function storageKey(id) { return "liftwater.last." + id; }

    function select(id) {
        if (!sessions.has(id)) {
            let last = null;
            try {
                const saved = localStorage.getItem(storageKey(id));
                if (saved) last = R.openFinished(saved, id);
            } catch { /* Museum kiosks can disable storage or clear it between visits. */ }
            sessions.set(id, {live: R.begin(id), direct: R.directRun(id), last, paused: false});
        }
        session = sessions.get(id);
        replay = null;
        const course = C.course(id);
        write("course-title", course.title);
        write("brief", course.brief);
        el("boats").replaceChildren();
        for (const boat of course.fleet) {
            const row = el("boats").insertRow();
            const name = document.createElement("th");
            name.scope = "row";
            name.textContent = boat.name;
            row.append(name);
            row.insertCell().textContent = boat.from === "lower" ? "Lower → upper" : "Upper → lower";
            row.insertCell();
        }
        render();
    }

    function liveState() { return session.live.frames.at(-1); }

    function operate(command) {
        if (replay) return;
        const previous = liveState();
        if (C.blocked(previous, command)) return;
        const s = R.record(session.live, command);
        if (C.complete(s)) {
            session.last = session.live;
            try { localStorage.setItem(storageKey(s.course), R.pack(session.last)); }
            catch { /* The replay stays available for this visit. */ }
        }
        render(previous);
    }

    function guidance(s) {
        const course = C.course(s.course);
        if (C.complete(s)) {
            const difference = session.direct.frames.at(-1).drawn - s.drawn;
            const comparison = difference ? R.amount(Math.abs(difference)) + " m³ " +
                (difference > 0 ? "less" : "more") + " than the direct run." : "The direct run used the same amount.";
            return "All boats delivered. " + R.amount(s.drawn) + " m³ drawn. " + comparison +
                (s.drawn <= course.target ? " Water target met." : " Try the side pond on another crossing.");
        }
        if (s.paddle || s.passage) {
            const activity = s.passage ? s.passage.name + " is passing the " + s.gate + " gate." :
                "Water is moving through the " + paddleNames[s.paddle] + " paddle.";
            if (session.paused) return activity + " Use Step or resume the clock.";
            return activity + (s.paddle ? " Shut the paddle to stop early, or let the levels meet." : "");
        }
        if (s.gate) {
            const trip = C.nextPassage(s);
            if (trip) return trip.name + (trip.direction === "in" ? " can enter through the " : " can leave through the ") + s.gate + " gate.";
            return "Close the " + s.gate + " gate to change the chamber level.";
        }
        let side, task;
        if (s.aboard) {
            side = C.destination(course.fleet.find(b => b.name === s.aboard));
            task = s.aboard + " is bound for the " + side + " canal.";
        } else {
            const below = C.waiting(s, "lower")[0], above = C.waiting(s, "upper")[0];
            const next = below && (!above || s.chamber <= C.FULL/2) ? below : above;
            side = next.from;
            task = next.name + " is waiting at the " + side + " gate.";
        }
        if (s.chamber === (side === "lower" ? 0 : C.FULL)) return task + " The levels match. Open that gate.";
        if (side === "lower") return task + (s.pond < s.chamber ? " Store water in the side pond, or drain directly below." : " Drain to the lower canal.");
        return task + (s.pond > s.chamber ? " Draw from the side pond, or fill directly from above." : " Fill from the upper canal.");
    }

    function traffic(s) {
        C.course(s.course).fleet.forEach((boat, index) => {
            let position = "Waiting " + boat.from;
            if (s.passage?.name === boat.name) position = s.passage.direction === "in" ? "Entering chamber" : "Leaving chamber";
            else if (s.delivered.includes(boat.name)) position = "Delivered " + C.destination(boat);
            else if (s.aboard === boat.name) position = "In chamber";
            const cell = el("boats").rows[index].cells[2];
            if (cell.textContent !== position) cell.textContent = position;
        });
    }

    function setControl(id, s, command, label) {
        const button = el(id), reason = C.blocked(s, command);
        write(id, label);
        button.dataset.command = command;
        button.disabled = Boolean(reason);
        button.title = reason;
    }

    function controls(s) {
        for (const [id, label] of Object.entries(paddles)) {
            const working = s.paddle === id;
            el(id).dataset.working = String(working);
            setControl(id, s, working ? "shut" : id, working ? "Shut " + paddleNames[id] + " paddle" : label);
        }
        for (const side of ["lower", "upper"]) {
            const id = side + "-gate";
            setControl(id, s, id, (s.gate === side ? "Close " : "Open ") + side + " gate");
        }
        const trip = C.nextPassage(s);
        let label = "Move boat";
        if (trip) label = trip.direction === "in" ? "Bring " + trip.name + " in" : "Send " + trip.name + " out";
        setControl("move", s, "move", label);
        write("guidance", guidance(s));
        el("guidance").classList.toggle("finished", C.complete(s));
        write("clock", session.paused ? "Resume clock" : "Pause clock");
        el("clock").disabled = C.complete(s);
        el("step").disabled = !session.paused || Boolean(C.blocked(s, "tick"));
        el("restart").disabled = !session.live.events.length;
    }

    function replayControls() {
        const {run, at, title} = replay, end = run.events.length;
        write("replay-title", title);
        write("moment", "Step " + at + " of " + end);
        write("replay-caption", R.describe(run, at));
        el("timeline").max = end;
        el("timeline").value = at;
        el("timeline").setAttribute("aria-valuetext", R.describe(run, at));
        el("back").disabled = at === 0;
        el("forward").disabled = at === end;
        el("fork").disabled = at === end;
        write("play", replay.playing ? "Pause replay" : "Play replay");
    }

    function render(previous) {
        clearTimeout(timer);
        const s = replay ? replay.run.frames[replay.at] : liveState();
        el("watching").hidden = !replay;
        el("operating").hidden = Boolean(replay);
        el("clock-tools").hidden = Boolean(replay);
        el("moment").hidden = !replay;
        write("model-mode", replay ? "Recorded crossing" : "Live crossing");
        write("score-boats", s.delivered.length + " / " + C.course(s.course).fleet.length);
        write("score-water", R.amount(s.drawn) + " m³");
        write("chamber-reading", R.amount(s.chamber / C.AREA) + " m");
        write("pond-reading", R.amount(s.pond) + " m³");
        write("released-reading", R.amount(s.released) + " m³");
        el("chamber-meter").value = s.chamber / C.AREA;
        el("pond-meter").value = s.pond;
        write("reference-use", R.amount(session.direct.frames.at(-1).drawn) + " m³ drawn · side pond bypassed");
        write("last-use", session.last ? R.amount(session.last.frames.at(-1).drawn) + " m³ drawn · all boats delivered" :
            "Deliver every boat to record a crossing.");
        el("last").hidden = !session.last;
        traffic(s);
        draw(s, previous);
        if (replay) {
            replayControls();
            if (replay.playing) timer = setTimeout(() => seek(replay.at + 1, true), 360);
        } else {
            controls(s);
            if (!session.paused && (s.passage || s.paddle)) timer = setTimeout(() => operate("tick"), 320);
        }
    }

    function watch(run, title) {
        if (!run) return;
        replay = {run, title, at: 0, playing: true};
        render();
        el("play").focus();
    }

    function seek(at, play = false) {
        const previous = replay.run.frames[replay.at];
        replay.at = at;
        replay.playing = play && at < replay.run.events.length;
        render(play ? previous : undefined);
    }

    function mayReplace(message) {
        return !session.live.events.length || C.complete(liveState()) || window.confirm(message);
    }

    el("course").addEventListener("change", e => select(e.target.value));
    el("operating").addEventListener("click", e => {
        const button = e.target.closest("button[data-command]");
        if (button) operate(button.dataset.command);
    });
    el("clock").addEventListener("click", () => { session.paused = !session.paused; render(); });
    el("step").addEventListener("click", () => operate("tick"));
    el("restart").addEventListener("click", () => {
        if (!mayReplace("Start this crossing again with the boats in their original positions?")) return;
        session.live = R.begin(session.live.course);
        session.paused = false;
        render();
    });
    el("reference").addEventListener("click", () => watch(session.direct, "Direct run"));
    el("last").addEventListener("click", () => watch(session.last, "Your last run"));
    el("timeline").addEventListener("input", e => seek(Number(e.target.value)));
    el("back").addEventListener("click", () => seek(replay.at - 1));
    el("forward").addEventListener("click", () => seek(replay.at + 1));
    el("play").addEventListener("click", () => {
        if (replay.at === replay.run.events.length) replay.at = 0;
        replay.playing = !replay.playing;
        render();
    });
    el("return").addEventListener("click", () => {
        replay = null;
        render();
        el("reference").focus();
    });
    el("fork").addEventListener("click", () => {
        if (!mayReplace("Replace your live crossing with the model at this replay step?")) return;
        session.live = R.takeOver(replay.run, replay.at);
        session.paused = true;
        replay = null;
        render();
        el("clock").focus();
    });
    select(el("course").value);
})();
