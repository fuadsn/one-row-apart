"use strict";

const PullEdition = ((recipes, screens, edits) => {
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

  function settings(value, allowRecipe = true, allowScreen = true) {
    for (const key of ["first", "second", "stock"]) {
      if (typeof value?.[key] !== "string" || !/^#[0-9a-f]{6}$/i.test(value[key])) {
        throw new Error("Each ink and the paper stock need a six-digit hex colour.");
      }
    }
    if (![0.25, 0.5, 1].includes(value.grain)) throw new Error("Choose a grain of 0.25, 0.5 or 1 mm.");
    if (!["a4", "letter"].includes(value.sheet)) throw new Error("Choose an A4 or US Letter master sheet.");
    const result = {first: value.first.toLowerCase(), second: value.second.toLowerCase(),
      stock: value.stock.toLowerCase(), grain: value.grain, sheet: value.sheet};
    if (allowRecipe && value.recipe !== undefined) result.recipe = recipes.read(value.recipe);
    if (allowScreen && value.screen !== undefined) result.screen = screens.choice(value.screen).id;
    return result;
  }

  function header(value, version = 5) {
    const {title, width, height} = value;
    if (typeof title !== "string" || !title.trim() || title.length > 100 || /[\x00-\x1f\x7f]/.test(title)) {
      throw new Error("Give the edition a title of 1 to 100 printable characters.");
    }
    if (!(width === LONG && height === SHORT || width === SHORT && height === LONG)) {
      throw new Error("The edition needs a 600 × 400 or 400 × 600 working picture.");
    }
    const meta = {title: title.trim(), width, height, settings: settings(value.settings, version >= 2, version >= 3)};
    if (version >= 3 && value.crop !== undefined) meta.crop = screens.crop(meta, value.crop);
    return meta;
  }

  function fromPixels(value, pixels) {
    const meta = header(value);
    if (!(pixels instanceof Uint8ClampedArray) || pixels.length !== BYTE_COUNT) {
      throw new Error("The working picture is incomplete.");
    }
    if (value.edits !== undefined) meta.edits = edits.validate(value.edits, meta.width * meta.height);
    return {...meta, pixels};
  }

  async function compress(data) {
    const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(binary);
  }

  async function encode(job) {
    const meta = header(job);
    const layer = job.edits !== undefined ? edits.validate(job.edits, meta.width * meta.height) : null;
    const painted = layer?.some(Boolean);
    if (meta.crop || painted) meta.settings.screen ??= "stipple";
    const version = layer?.some(value => value > edits.brushes.both) ? 5
      : painted ? 4 : meta.settings.screen ? 3 : meta.settings.recipe ? 2 : 1;
    const file = {format: "second-pull", version, ...meta, rgbaDeflate: await compress(job.pixels)};
    if (painted) file.editsDeflate = await compress(job.edits);
    return file;
  }

  async function unpack(data, byteCount, part, limit = FILE_LIMIT) {
    if (typeof data !== "string" || !data.length || data.length > limit) {
      throw new Error("The edition has no usable " + part + " data.");
    }
    const result = new Uint8Array(byteCount);
    let used = 0;
    try {
      const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
      const reader = stream.getReader();
      try {
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          if (next.value.length > byteCount - used) {
            await reader.cancel();
            throw new Error();
          }
          result.set(next.value, used);
          used += next.value.length;
        }
      } finally {
        reader.releaseLock();
      }
    } catch {
      throw new Error("The edition's compressed " + part + " could not be read.");
    }
    if (used !== byteCount) throw new Error("The edition's " + part + " is incomplete.");
    return result;
  }

  async function unpackPixels(data, byteCount, part = "picture", limit = FILE_LIMIT) {
    return new Uint8ClampedArray((await unpack(data, byteCount, part, limit)).buffer);
  }

  async function decode(value) {
    if (value?.format !== "second-pull" || ![1, 2, 3, 4, 5].includes(value.version)) {
      throw new Error("Open a version 1 through 5 Second Pull edition.");
    }
    if (value.version === 2 && !value.settings?.recipe) throw new Error("This edition needs its measured ink recipe.");
    if (value.version >= 3 && value.settings?.screen === undefined) throw new Error("This edition needs its card screen.");
    const meta = header(value, value.version);
    if (value.version >= 4) {
      const length = meta.width * meta.height;
      meta.edits = edits.validate(await unpack(value.editsDeflate, length, "plate edit layer"), length, value.version >= 5);
    }
    return {...meta, pixels: await unpackPixels(value.rgbaDeflate, BYTE_COUNT)};
  }

  return {defaults, FILE_LIMIT, fit, settings, fromPixels, encode, decode, compress, unpack, unpackPixels};
})(typeof module !== "undefined" && module.exports ? require("./ink-recipe.js") : PullRecipe,
   typeof module !== "undefined" && module.exports ? require("./screens.js") : PullScreens,
   typeof module !== "undefined" && module.exports ? require("./plate-edits.js") : PullEdits);
if (typeof module !== "undefined" && module.exports) module.exports = PullEdition;
