/* Four-shaft rising-shed drafts. Shaft and treadle numbers match the loom (1–4).
   Array indices are zero-based, with the first end at left and first pick at bottom. */
"use strict";

const ShuttleDraft = (() => {
  const SHAFTS = [1, 2, 3, 4];
  const MAX_STEPS = 16;
  const MAX_REPEATS = 12;

  function integer(value, min, max, label) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
    }
    return value;
  }

  function name(value, max, label) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
      throw new Error(`Give ${label} a name of 1 to ${max} characters.`);
    }
    return value.trim();
  }

  function list(value, min, max, label) {
    if (!Array.isArray(value) || value.length < min || value.length > max) {
      throw new Error(`Check the number of ${label} in the draft.`);
    }
    return value;
  }

  function sequence(value, key) {
    return list(value, 1, MAX_STEPS, key === "shaft" ? "warp ends" : "weft picks").map(step => ({
      [key]: integer(step?.[key], 1, 4, key === "shaft" ? "Shaft" : "Treadle"),
      yarn: integer(step?.yarn, 0, 3, "Yarn index"),
    }));
  }

  // Rebuild the draft so an imported project or an active piece owns its yarns and ties.
  function readDraft(value) {
    const title = name(value?.title, 64, "the draft");
    const yarns = list(value.yarns, 4, 4, "yarns").map(yarn => {
      if (typeof yarn?.color !== "string" || !/^#[0-9a-f]{6}$/i.test(yarn.color)) {
        throw new Error("Each yarn needs a six-digit hex color.");
      }
      return {name: name(yarn.name, 24, "each yarn"), color: yarn.color.toLowerCase()};
    });
    if (new Set(yarns.map(yarn => yarn.name.toLowerCase())).size !== yarns.length) {
      throw new Error("Give each yarn a distinct name for the loom guide.");
    }
    const tieup = list(value.tieup, 4, 4, "treadles").map((tie, index) => {
      const shafts = list(tie, 0, 4, "tied shafts").map(s => integer(s, 1, 4, "Shaft"));
      if (new Set(shafts).size !== shafts.length) throw new Error(`Duplicate shaft on treadle ${index + 1}.`);
      return shafts.sort((a, b) => a - b);
    });
    return {title, yarns, tieup, warp: sequence(value.warp, "shaft"), weft: sequence(value.weft, "treadle"),
      across: integer(value.across, 1, MAX_REPEATS, "Warp repeats"),
      along: integer(value.along, 1, MAX_REPEATS, "Weft repeats")};
  }

  function starter(kind) {
    const yarns = [
      {name: "Petrol", color: "#204e55"}, {name: "Flax", color: "#e9ce9e"},
      {name: "Madder", color: "#b85b43"}, {name: "Sage", color: "#9aab85"},
    ];
    if (kind === "plain") {
      return readDraft({title: "Gingham study", yarns, tieup: [[1, 3], [2, 4], [], []],
        warp: [1, 2, 3, 4].map((shaft, i) => ({shaft, yarn: i < 2 ? 0 : 1})),
        weft: [1, 2, 1, 2].map((treadle, i) => ({treadle, yarn: i < 2 ? 1 : 0})),
        across: 8, along: 8});
    }
    if (kind !== "twill") throw new Error("Choose a starter draft.");
    const point = [1, 2, 3, 4, 3, 2];
    return readDraft({title: "Breakwater twill", yarns, tieup: [[1, 2], [2, 3], [3, 4], [1, 4]],
      warp: [...point, ...point].map((shaft, i) => ({shaft, yarn: i === 6 || i === 7 ? 2 : 0})),
      weft: point.map((treadle, i) => ({treadle, yarn: i < 4 ? 1 : 3})),
      across: 4, along: 6});
  }

  function repeat(steps, times) {
    return Array.from({length: times * steps.length}, (_, i) => steps[i % steps.length]);
  }

  // Count consecutive crossings on the face of the actual finite piece. The counters
  // cross repeat boundaries, but never join the two outside edges of the cloth.
  function drawdown(draft) {
    const ends = repeat(draft.warp, draft.across);
    const picks = repeat(draft.weft, draft.along);
    const vertical = new Uint16Array(ends.length);
    const floats = {warp: null, weft: null};
    const rows = picks.map(({treadle}, p) => {
      const lifts = draft.tieup[treadle - 1];
      const row = new Uint8Array(ends.length);
      let horizontal = 0;
      ends.forEach(({shaft}, e) => {
        const up = lifts.includes(shaft);
        row[e] = Number(up);
        vertical[e] = up ? vertical[e] + 1 : 0;
        horizontal = up ? 0 : horizontal + 1;
        if (up && vertical[e] > (floats.warp?.length ?? 0)) {
          floats.warp = {length: vertical[e], end: e, pick: p - vertical[e] + 1};
        }
        if (!up && horizontal > (floats.weft?.length ?? 0)) {
          floats.weft = {length: horizontal, end: e - horizontal + 1, pick: p};
        }
      });
      return row;
    });
    return {ends, picks, rows, floats};
  }

  function shedProblem(draft) {
    for (const treadle of new Set(draft.weft.map(pick => pick.treadle))) {
      const lifts = draft.tieup[treadle - 1];
      const raised = draft.warp.filter(end => lifts.includes(end.shaft)).length;
      if (raised === 0 || raised === draft.warp.length) {
        const side = raised === 0 ? "none" : "all";
        return `Treadle ${treadle} lifts ${side} of the threaded ends. Change the threading or tie-up to open a shed.`;
      }
    }
    return "";
  }

  return {SHAFTS, MAX_STEPS, MAX_REPEATS, readDraft, starter, drawdown, shedProblem};
})();

if (typeof module !== "undefined") module.exports = ShuttleDraft;
