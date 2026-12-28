/* The calling desk and its public output share a monotonic performance clock. */
"use strict";

const Cueglass = (() => {
  const dark = Object.freeze({primary: "", secondary: ""});

  function captionFor(cue, mode) {
    if (!cue) return dark;
    if (mode === "translation") return {primary: cue.translation || cue.original, secondary: ""};
    return {primary: cue.original, secondary: mode === "both" ? cue.translation : ""};
  }

  function captionText(output) {
    return [output.primary, output.secondary].filter(Boolean).join("\n");
  }

  class Booth {
    constructor(show, now = () => performance.now()) {
      this.now = now;
      this.mode = "both";
      this.take = null;
      this.load(show);
    }

    load(show) {
      if (this.take) throw new Error("Finish this take before changing scripts.");
      this.show = show;
      this.standby = 0;
      this.live = null;
      this.black = true;
    }

    get output() {
      return this.black ? dark : captionFor(this.show.cues[this.live], this.mode);
    }

    arm(index) {
      if (!Number.isInteger(index) || index < 0 || index >= this.show.cues.length) {
        throw new RangeError("Choose a cue in the running order.");
      }
      this.standby = index;
    }

    step(direction) {
      const next = (this.standby ?? this.show.cues.length) + direction;
      if (next >= 0 && next < this.show.cues.length) this.arm(next);
    }

    go() {
      if (this.standby === null) return;
      this.live = this.standby;
      const next = this.live + 1;
      this.standby = next < this.show.cues.length ? next : null;
      this.black = false;
      this.followOutput();
    }

    toggleBlack() {
      if (this.live === null) return;
      this.black = !this.black;
      this.followOutput();
    }

    setMode(mode) {
      if (!["both", "original", "translation"].includes(mode)) throw new Error("Unknown caption language.");
      this.mode = mode;
      this.followOutput();
    }

    get elapsed() {
      return this.take ? Math.floor(this.now() - this.take.start) : 0;
    }

    startTake() {
      if (this.take) throw new Error("A take is already running.");
      this.take = {start: this.now(), since: 0, text: captionText(this.output), captions: []};
    }

    followOutput() {
      if (this.take) this.record(captionText(this.output), this.elapsed);
    }

    record(text, time) {
      const take = this.take;
      if (take.text === text) return;
      if (take.text && time > take.since) {
        const previous = take.captions.at(-1);
        if (previous?.end === take.since && previous.text === take.text) {
          previous.end = time;
        } else {
          take.captions.push({start: take.since, end: time, text: take.text});
        }
      }
      take.text = text;
      take.since = time;
    }

    finishTake() {
      if (!this.take) throw new Error("Start a take first.");
      const duration = this.elapsed;
      this.record("", duration);
      const completed = {title: this.show.title, duration, captions: this.take.captions};
      this.take = null;
      this.live = null;
      this.black = true;
      return completed;
    }
  }

  function timestamp(ms) {
    const pad = (n, size = 2) => String(n).padStart(size, "0");
    const seconds = Math.floor(ms / 1000);
    return pad(Math.floor(seconds / 3600)) + ":" + pad(Math.floor(seconds / 60) % 60) + ":" +
      pad(seconds % 60) + "." + pad(ms % 1000, 3);
  }

  function webVTT(take) {
    const blocks = take.captions.map(({start, end, text}) => {
      const payload = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return timestamp(start) + " --> " + timestamp(end) + "\n" + payload + "\n\n";
    });
    return "WEBVTT\n\n" + blocks.join("");
  }

  return {Booth, captionFor, timestamp, webVTT};
})();

if (typeof module !== "undefined") module.exports = Cueglass;
