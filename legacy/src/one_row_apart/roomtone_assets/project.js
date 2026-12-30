"use strict";

const RoomtoneProject = (() => {
  const audio = typeof module === "undefined" ? RoomtoneAudio : require("./audio.js");
  const signature = "ROOMTONE/1\n";
  const headerSize = signature.length + 4;
  const MAX_METADATA = 256 * 1024;
  const MAX_FILE = headerSize + MAX_METADATA + audio.MAX_TAPE * 2;

  function empty(title = "Untitled piece") {
    return {title, sources: [], cuts: [], fadeMs: 0, bed: null, bedLevel: 20};
  }

  function sequence(project) {
    let frames = 0;
    let previous = 0;
    const wanted = Math.round(project.fadeMs * audio.RATE / 1000);
    const clips = project.cuts.map(cut => {
      const length = cut.end - cut.start;
      // A short middle clip can share at most half its samples with either neighbor.
      const overlap = Math.min(wanted, Math.floor(previous / 2), Math.floor(length / 2));
      const at = frames - overlap;
      frames = at + length;
      previous = length;
      return {at, length, overlap};
    });
    return {frames, clips};
  }

  function integer(n, min, max) {
    return Number.isSafeInteger(n) && n >= min && n <= max;
  }

  function validName(name) {
    return typeof name === "string" && name.trim().length > 0 && name.length <= 160;
  }

  function validate(project) {
    if (!validName(project.title)) throw new Error("Give the piece a title of 1–160 characters.");
    if (!Array.isArray(project.sources) || project.sources.length > 64) {
      throw new Error("A tape bin holds up to 64 recordings.");
    }
    let total = 0;
    for (const source of project.sources) {
      if (!source || !validName(source.name) || !(source.pcm instanceof Int16Array) || !source.pcm.length) {
        throw new Error("Every source needs a name and a recording.");
      }
      total += source.pcm.length;
    }
    if (total > audio.MAX_TAPE) throw new Error("The tape bin holds up to ten minutes of recordings.");
    if (!Array.isArray(project.cuts) || project.cuts.length > 256) {
      throw new Error("A piece can contain up to 256 cuts.");
    }
    for (const cut of project.cuts) {
      if (!cut || !integer(cut.source, 0, project.sources.length - 1)) throw new Error("A cut has no source tape.");
      const frames = project.sources[cut.source].pcm.length;
      if (!integer(cut.start, 0, frames - 1) || !integer(cut.end, cut.start + 1, frames)) {
        throw new Error("Set the out point after the in point, within the recording.");
      }
    }
    if (!integer(project.fadeMs, 0, 2000)) throw new Error("Choose a crossfade between 0 and 2000 ms.");
    if (project.bed !== null && !integer(project.bed, 0, project.sources.length - 1)) {
      throw new Error("Choose an available recording for the sound bed.");
    }
    if (!integer(project.bedLevel, 0, 100)) throw new Error("Choose a bed level from 0 to 100 percent.");
    if (sequence(project).frames > audio.RATE * 300) throw new Error("A finished piece can run up to five minutes.");
    return project;
  }

  // Revisions share immutable source tapes. A rejected edit leaves the current piece intact.
  function revise(project, changes) {
    return validate({...project, ...changes});
  }

  function mix(project) {
    const {frames, clips} = sequence(project);
    if (!frames) throw new Error("Add a cut to the sequence first.");
    const bus = new Float32Array(frames);
    for (const [index, cut] of project.cuts.entries()) {
      const {at, overlap} = clips[index];
      const pcm = project.sources[cut.source].pcm;
      for (let i = 0; i < overlap; i++) {
        const incoming = overlap === 1 ? 0.5 : i / (overlap - 1);
        bus[at + i] = bus[at + i] * (1 - incoming) + pcm[cut.start + i] * incoming;
      }
      bus.set(pcm.subarray(cut.start + overlap, cut.end), at + overlap);
    }
    const bed = project.bed === null ? null : project.sources[project.bed].pcm;
    const gain = project.bedLevel / 100;
    let high = 32767, low = -32768;
    for (let i = 0; i < frames; i++) {
      if (bed) bus[i] += bed[i % bed.length] * gain;
      high = Math.max(high, bus[i]);
      low = Math.min(low, bus[i]);
    }
    const headroom = Math.min(32767 / high, -32768 / low);
    const result = new Int16Array(frames);
    for (let i = 0; i < frames; i++) result[i] = Math.round(bus[i] * headroom);
    return result;
  }

  function pack(project) {
    validate(project);
    const {title, fadeMs, bed, bedLevel} = project;
    const sources = project.sources.map(({name, pcm}) => ({name, frames: pcm.length}));
    const cuts = project.cuts.map(({source, start, end}) => ({source, start, end}));
    const metadata = new TextEncoder().encode(JSON.stringify({title, sources, cuts, fadeMs, bed, bedLevel}));
    const total = sources.reduce((n, source) => n + source.frames, 0);
    const bytes = new Uint8Array(headerSize + metadata.length + total * 2);
    const view = new DataView(bytes.buffer);
    bytes.set(new TextEncoder().encode(signature));
    view.setUint32(signature.length, metadata.length, true);
    bytes.set(metadata, headerSize);
    let offset = headerSize + metadata.length;
    for (const {pcm} of project.sources) {
      audio.writePcm(view, offset, pcm);
      offset += pcm.length * 2;
    }
    return bytes;
  }

  function unpack(bytes) {
    const decoder = new TextDecoder("utf-8", {fatal: true});
    if (bytes.length < headerSize || bytes.length > MAX_FILE ||
        decoder.decode(bytes.subarray(0, signature.length)) !== signature) {
      throw new Error("Choose a Roomtone version 1 project file.");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size = view.getUint32(signature.length, true);
    let offset = headerSize + size;
    if (size > MAX_METADATA || offset > bytes.length) throw new Error("The project header is incomplete or too large.");
    const metadata = JSON.parse(decoder.decode(bytes.subarray(headerSize, offset)));
    if (!Array.isArray(metadata?.sources) || metadata.sources.length > 64) throw new Error("Invalid project tape bin.");
    const sources = metadata.sources.map(source => {
      if (!source || !integer(source.frames, 1, audio.MAX_TAPE) || offset + source.frames * 2 > bytes.length) {
        throw new Error("A project recording is incomplete.");
      }
      const pcm = audio.readPcm(view, offset, source.frames);
      offset += pcm.length * 2;
      return {name: source.name, pcm};
    });
    if (offset !== bytes.length) throw new Error("Unexpected data after the project recordings.");
    const {title, fadeMs, bed, bedLevel, cuts} = metadata;
    return validate({title, fadeMs, bed, bedLevel, cuts, sources});
  }

  return {empty, revise, sequence, mix, pack, unpack, MAX_FILE};
})();

if (typeof module !== "undefined") module.exports = RoomtoneProject;
