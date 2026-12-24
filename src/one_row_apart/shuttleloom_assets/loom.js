/* A project can carry both tomorrow's draft and the piece already on the loom. */
"use strict";

const ShuttleLoom = (drafts => {
  const FORMAT = "shuttleloom.project.v1";
  const FILE_LIMIT = 64 * 1024;

  function piece(draft, woven) {
    const snapshot = drafts.readDraft(draft);
    const problem = drafts.shedProblem(snapshot);
    if (problem) throw new Error(problem);
    const total = snapshot.weft.length * snapshot.along;
    if (!Number.isInteger(woven) || woven < 0 || woven > total) {
      throw new Error(`The saved pick count must be between 0 and ${total}.`);
    }
    return {draft: snapshot, woven};
  }

  function create(draft) {
    return {format: FORMAT, draft: drafts.readDraft(draft), onLoom: null};
  }

  function open(text) {
    if (typeof text !== "string" || text.length > FILE_LIMIT || new TextEncoder().encode(text).length > FILE_LIMIT) {
      throw new Error("Choose a project of at most 64 KiB.");
    }
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error("Choose a Shuttleloom project file."); }
    if (data?.format !== FORMAT) throw new Error("Choose a version 1 Shuttleloom project.");
    const project = create(data.draft);
    if (data.onLoom !== null) project.onLoom = piece(data.onLoom?.draft, data.onLoom?.woven);
    return project;
  }

  function start(project) {
    if (project.onLoom) throw new Error("Clear the current piece before starting another.");
    return {...project, onLoom: piece(project.draft, 0)};
  }

  function move(project, step) {
    if (!project.onLoom) throw new Error("Start weaving first.");
    if (step !== 1 && step !== -1) throw new Error("Move one pick at a time.");
    const {draft, woven} = project.onLoom;
    const next = woven + step;
    if (next < 0 || next > draft.weft.length * draft.along) throw new Error("Reached the edge of this piece.");
    return {...project, onLoom: {draft, woven: next}};
  }

  function cue({draft, woven}) {
    const total = draft.weft.length * draft.along;
    if (woven === total) return null;
    const offset = woven % draft.weft.length;
    const {treadle, yarn} = draft.weft[offset];
    return {number: woven + 1, total, repeat: Math.floor(woven / draft.weft.length) + 1,
      step: offset + 1, treadle, shafts: draft.tieup[treadle - 1], yarn: draft.yarns[yarn]};
  }

  function warpPlan(draft) {
    const ends = draft.warp.length * draft.across;
    const heddles = [0, 0, 0, 0];
    const yarnEnds = [0, 0, 0, 0];
    for (const {shaft, yarn} of draft.warp) {
      heddles[shaft - 1] += draft.across;
      yarnEnds[yarn] += draft.across;
    }
    return {ends, heddles, yarnEnds};
  }

  return {FILE_LIMIT, create, open, start, move, cue, warpPlan};
})(typeof module !== "undefined" ? require("./draft.js") : ShuttleDraft);

if (typeof module !== "undefined") module.exports = ShuttleLoom;
