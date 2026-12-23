"use strict";

// The edit clock and all source tapes use frames of 48 kHz, mono, signed 16-bit PCM.
const RoomtoneAudio = (() => {
  const RATE = 48000;
  const MAX_TAPE = RATE * 600;

  function tag(view, offset) {
    return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
  }

  function readPcm(view, offset, frames) {
    const samples = new Int16Array(frames);
    for (let i = 0; i < frames; i++) samples[i] = view.getInt16(offset + i * 2, true);
    return samples;
  }

  function writePcm(view, offset, samples) {
    for (let i = 0; i < samples.length; i++) view.setInt16(offset + i * 2, samples[i], true);
  }

  function readWave(bytes, available = MAX_TAPE) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.byteLength < 12 || tag(view, 0) !== "RIFF" || tag(view, 8) !== "WAVE") {
      throw new Error("Choose an uncompressed PCM WAV recording.");
    }
    const limit = 8 + view.getUint32(4, true);
    if (limit > view.byteLength) throw new Error("The WAV file is incomplete.");
    let format, data;
    // Recorders can insert labels, cue points and odd-length padded chunks.
    for (let at = 12; at + 8 <= limit;) {
      const id = tag(view, at);
      const size = view.getUint32(at + 4, true);
      at += 8;
      if (size > limit - at) throw new Error("A WAV chunk extends past the end of the file.");
      if (id === "fmt " && size >= 16) {
        let codec = view.getUint16(at, true);
        if (codec === 0xfffe && size >= 40 && view.getUint16(at + 16, true) >= 22) {
          const pcmGuid = [1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113];
          if (pcmGuid.every((value, i) => view.getUint8(at + 24 + i) === value)) codec = 1;
        }
        format = {
          codec, channels: view.getUint16(at + 2, true),
          rate: view.getUint32(at + 4, true), block: view.getUint16(at + 12, true),
          bits: view.getUint16(at + 14, true),
        };
      }
      if (id === "data" && !data) data = {at, size};
      at += size + (size % 2);
    }
    if (!format || !data) throw new Error("The WAV is missing its format or audio data.");
    const {codec, channels, rate, block, bits} = format;
    if (codec !== 1 || ![1, 2].includes(channels) || ![8, 16, 24, 32].includes(bits)) {
      throw new Error("Use a mono or stereo WAV with 8, 16, 24 or 32-bit integer PCM.");
    }
    const width = bits / 8;
    if (!rate || block !== channels * width || !data.size || data.size % block) {
      throw new Error("The WAV has invalid or empty sample data.");
    }
    const frames = data.size / block;
    const length = Math.max(1, Math.round(frames * RATE / rate));
    if (length > available || length > MAX_TAPE) {
      throw new Error("The tape bin holds up to ten minutes of recordings.");
    }
    if (bits === 16 && channels === 1 && rate === RATE) return readPcm(view, data.at, frames);

    function channel(at) {
      if (bits === 8) return (view.getUint8(at) - 128) * 256;
      if (bits === 16) return view.getInt16(at, true);
      if (bits === 24) return view.getInt8(at + 2) * 256 + view.getUint16(at, true) / 256;
      return view.getInt32(at, true) / 65536;
    }

    function mono(frame) {
      const at = data.at + frame * block;
      return channels === 1 ? channel(at) : (channel(at) + channel(at + width)) / 2;
    }

    const samples = new Int16Array(length);
    const ratio = rate / RATE;
    for (let i = 0; i < length; i++) {
      const pos = i * ratio;
      let value;
      if (ratio > 1) {
        // Integrate the source interval so high-rate tapes retain both halves of each frame pair.
        const end = Math.min((i + 1) * ratio, frames);
        let sum = 0;
        for (let j = Math.floor(pos); j < end; j++) {
          sum += mono(j) * (Math.min(end, j + 1) - Math.max(pos, j));
        }
        value = sum / (end - pos);
      } else {
        const left = Math.min(Math.floor(pos), frames - 1);
        const first = mono(left);
        value = first + (mono(Math.min(left + 1, frames - 1)) - first) * (pos - left);
      }
      samples[i] = Math.max(-32768, Math.min(32767, Math.round(value)));
    }
    return samples;
  }

  function wave(samples) {
    const bytes = new Uint8Array(44 + samples.length * 2);
    const view = new DataView(bytes.buffer);
    const encoder = new TextEncoder();
    bytes.set(encoder.encode("RIFF"), 0);
    view.setUint32(4, bytes.length - 8, true);
    bytes.set(encoder.encode("WAVEfmt "), 8);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, RATE, true);
    view.setUint32(28, RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    bytes.set(encoder.encode("data"), 36);
    view.setUint32(40, samples.length * 2, true);
    writePcm(view, 44, samples);
    return bytes;
  }

  return {RATE, MAX_TAPE, readWave, wave, readPcm, writePcm};
})();

if (typeof module !== "undefined") module.exports = RoomtoneAudio;
