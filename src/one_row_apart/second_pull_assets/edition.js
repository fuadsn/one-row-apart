"use strict";

const PullEdition = (() => {
  // A quarter millimetre is the finest addressable mark on the 150 x 100 mm card.
  const LONG = 600;
  const SHORT = 400;
  const BYTE_COUNT = LONG * SHORT * 4;
  const FILE_LIMIT = 2 * 1024 * 1024;
  const defaults = Object.freeze({
    first: "#ed5739", second: "#176b72", stock: "#fff4dc", grain: 0.5, sheet: "a4",
  });

  function fit(width, height) {
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
      throw new Error("This picture has no usable dimensions.");
    }
    const portrait = height > width;
    const w = portrait ? SHORT : LONG;
    const h = portrait ? LONG : SHORT;
    const scale = Math.min(w / width, h / height);
    const drawWidth = Math.max(1, Math.round(width * scale));
    const drawHeight = Math.max(1, Math.round(height * scale));
    return {width: w, height: h, drawWidth, drawHeight,
      x: Math.floor((w - drawWidth) / 2), y: Math.floor((h - drawHeight) / 2)};
  }

  function settings(value) {
    for (const key of ["first", "second", "stock"]) {
      if (typeof value?.[key] !== "string" || !/^#[0-9a-f]{6}$/i.test(value[key])) {
        throw new Error("Each ink and the paper stock need a six-digit hex colour.");
      }
    }
    if (![0.25, 0.5, 1].includes(value.grain)) throw new Error("Choose a grain of 0.25, 0.5 or 1 mm.");
    if (!["a4", "letter"].includes(value.sheet)) throw new Error("Choose an A4 or US Letter master sheet.");
    return {first: value.first.toLowerCase(), second: value.second.toLowerCase(),
      stock: value.stock.toLowerCase(), grain: value.grain, sheet: value.sheet};
  }

  function header(value) {
    const {title, width, height} = value;
    if (typeof title !== "string" || !title.trim() || title.length > 100 || /[\x00-\x1f\x7f]/.test(title)) {
      throw new Error("Give the edition a title of 1 to 100 printable characters.");
    }
    if (!(width === LONG && height === SHORT || width === SHORT && height === LONG)) {
      throw new Error("The edition needs a 600 × 400 or 400 × 600 working picture.");
    }
    return {title: title.trim(), width, height, settings: settings(value.settings)};
  }

  function fromPixels(value, pixels) {
    const meta = header(value);
    if (!(pixels instanceof Uint8ClampedArray) || pixels.length !== BYTE_COUNT) {
      throw new Error("The working picture is incomplete.");
    }
    return {...meta, pixels};
  }

  async function encode(job) {
    const stream = new Blob([job.pixels]).stream().pipeThrough(new CompressionStream("deflate"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return {format: "second-pull", version: 1, ...header(job), rgbaDeflate: btoa(binary)};
  }

  async function decode(value) {
    if (value?.format !== "second-pull" || value.version !== 1) {
      throw new Error("Open a version 1 Second Pull edition.");
    }
    const meta = header(value);
    const data = value.rgbaDeflate;
    if (typeof data !== "string" || !data.length || data.length > FILE_LIMIT) {
      throw new Error("The edition has no usable picture data.");
    }
    const pixels = new Uint8ClampedArray(BYTE_COUNT);
    let used = 0;
    try {
      const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
      const reader = stream.getReader();
      try {
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          if (next.value.length > pixels.length - used) {
            await reader.cancel();
            throw new Error();
          }
          pixels.set(next.value, used);
          used += next.value.length;
        }
      } finally {
        reader.releaseLock();
      }
    } catch {
      throw new Error("The edition's compressed picture could not be read.");
    }
    if (used !== BYTE_COUNT) throw new Error("The edition's working picture is incomplete.");
    return {...meta, pixels};
  }

  return {defaults, FILE_LIMIT, fit, settings, fromPixels, encode, decode};
})();
if (typeof module !== "undefined" && module.exports) module.exports = PullEdition;
