/* A cue script is plain UTF-8 text. Only the two caption fields go on stage. */
"use strict";

const CueScript = (() => {
  const maxSize = 512 * 1024;

  function parse(source) {
    if (typeof source !== "string" || source.length > maxSize || new TextEncoder().encode(source).length > maxSize) {
      throw new Error("Use a cue script of at most 512 KiB.");
    }
    const lines = source.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
    const show = {title: "", scenes: [], cues: []};
    let cue = null;
    let sceneLine = 0;
    let firstInScene = 0;

    function fail(number, message) {
      throw new Error("Line " + number + " · " + message);
    }

    function finishCue() {
      if (!cue) return;
      if (!cue.original.length) fail(cue.line, "Give this cue an audience line.");
      show.cues.push({
        scene: show.scenes.length - 1,
        trigger: cue.trigger,
        original: cue.original.join("\n"),
        translation: cue.translation.join("\n")
      });
      cue = null;
    }

    function finishScene() {
      finishCue();
      if (sceneLine && show.cues.length === firstInScene) {
        fail(sceneLine, "Give this scene at least one @ cue.");
      }
    }

    for (const [index, raw] of lines.entries()) {
      const number = index + 1;
      const line = raw.trim();
      if (!line) continue;
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(raw)) {
        fail(number, "Remove the control character from this line.");
      }
      const marker = /^(##|#|@|\|)(?:\s+|$)(.*)$/.exec(line);
      const kind = marker ? marker[1] : "";
      const value = marker ? marker[2] : line;
      if (kind && !value) fail(number, "Add text after " + kind + ".");

      if (kind === "#") {
        if (show.title) fail(number, "A script has one # show title.");
        show.title = value;
      } else if (!show.title) {
        fail(number, "Begin with # followed by the show title.");
      } else if (kind === "##") {
        finishScene();
        show.scenes.push(value);
        sceneLine = number;
        firstInScene = show.cues.length;
      } else if (kind === "@") {
        if (!sceneLine) fail(number, "Put a ## scene heading before the first cue.");
        finishCue();
        if (show.cues.length >= 500) fail(number, "Load up to 500 cues in one script.");
        cue = {line: number, trigger: value, original: [], translation: []};
      } else {
        if (!cue) fail(number, "Introduce these words with an @ standby cue.");
        const translated = kind === "|";
        if (translated && !cue.original.length) fail(number, "Put the original line before its translation.");
        if (!translated && cue.translation.length) fail(number, "Keep original lines together before the translation.");
        const part = translated ? cue.translation : cue.original;
        if (part.length === 2) fail(number, "Use up to two lines per language in each cue.");
        if ([...value].length > 80) fail(number, "Split this caption into lines of up to 80 characters.");
        part.push(value);
      }
    }
    finishScene();
    if (!show.cues.length) throw new Error("Include a # show title, a ## scene and at least one @ cue.");
    return show;
  }

  return {parse, maxSize};
})();

if (typeof module !== "undefined") module.exports = CueScript;
