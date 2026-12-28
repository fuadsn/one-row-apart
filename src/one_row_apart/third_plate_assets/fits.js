"use strict";

// Read the uncompressed image in the primary HDU. Pixel (1, 1) is the first sample.
const PlateFITS = (() => {
  const BLOCK = 2880;
  const MAX_BYTES = 16 * 1024 * 1024;
  const types = new Map([[8, "getUint8"], [16, "getInt16"], [32, "getInt32"],
    [-32, "getFloat32"], [-64, "getFloat64"]]);

  function valueOf(card) {
    const value = card.slice(10).trimStart();
    if (value.startsWith("'")) {
      const quoted = /^'((?:[^']|'')*)'/.exec(value);
      if (!quoted) throw new Error("A FITS header string is missing its closing quote.");
      return quoted[1].replaceAll("''", "'").trimEnd();
    }
    return value.split("/")[0].trim();
  }

  function observedAt(value) {
    const stamp = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?Z?$/.exec(value || "");
    if (!stamp) throw new Error("DATE-OBS needs a UTC date and time, including seconds.");
    const iso = stamp[1] + "." + (stamp[2] || "").padEnd(3, "0").slice(0, 3) + "Z";
    const time = Date.parse(iso);
    if (!Number.isFinite(time) || new Date(time).toISOString() !== iso) {
      throw new Error("DATE-OBS is not a valid UTC observation time.");
    }
    return time;
  }

  function read(buffer, filename) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.length > MAX_BYTES) throw new Error("Each FITS file can be up to 16 MiB.");
    const decoder = new TextDecoder("ascii");
    const header = new Map();
    let dataStart = 0;
    for (let offset = 0; offset + 80 <= bytes.length; offset += 80) {
      const card = decoder.decode(bytes.subarray(offset, offset + 80));
      const key = card.slice(0, 8).trimEnd();
      if (offset === 0 && key !== "SIMPLE") throw new Error("Choose an uncompressed primary FITS image.");
      if (key === "END") {
        dataStart = Math.ceil((offset + 80) / BLOCK) * BLOCK;
        break;
      }
      if (card.slice(8, 10) === "= ") header.set(key, valueOf(card));
    }
    if (!dataStart) throw new Error("The FITS header is missing its END card.");
    function number(key, fallback) {
      if (!header.has(key) && fallback !== undefined) return fallback;
      const literal = header.get(key);
      if (!literal || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[DE][+-]?\d+)?$/i.test(literal)) {
        throw new Error("Invalid FITS value for " + key + ".");
      }
      const n = Number(literal.replace(/D/i, "E"));
      if (!Number.isFinite(n)) throw new Error("Invalid FITS value for " + key + ".");
      return n;
    }
    if (header.get("SIMPLE") !== "T" || header.get("GROUPS") === "T" || number("NAXIS") !== 2) {
      throw new Error("Use a two-dimensional image in the primary FITS array.");
    }
    const width = number("NAXIS1");
    const height = number("NAXIS2");
    if (![width, height].every(n => Number.isInteger(n) && n >= 32 && n <= 1024)) {
      throw new Error("Choose a crop between 32 and 1024 pixels on each axis.");
    }
    const bits = number("BITPIX");
    const get = types.get(bits);
    if (!get) throw new Error("Supported BITPIX values are 8, 16, 32, -32 and -64.");
    const stride = Math.abs(bits) / 8;
    if (dataStart + width * height * stride > bytes.length) throw new Error("The FITS image data is truncated.");
    if ((header.get("TIMESYS") || "UTC").toUpperCase() !== "UTC") throw new Error("Use UTC for TIMESYS.");
    const time = observedAt(header.get("DATE-OBS"));
    const scale = number("BSCALE", 1);
    const zero = number("BZERO", 0);
    const blank = bits > 0 && header.has("BLANK") ? number("BLANK") : null;
    const view = new DataView(bytes.buffer, bytes.byteOffset + dataStart);
    const pixels = new Float64Array(width * height);
    for (let i = 0; i < pixels.length; i++) {
      const raw = view[get](i * stride, false);
      const value = raw * scale + zero;
      pixels[i] = raw === blank || !Number.isFinite(value) ? NaN : value;
    }
    return {width, height, time, pixels, name: filename, object: header.get("OBJECT") || ""};
  }

  return {read, MAX_BYTES};
})();
if (typeof module !== "undefined" && module.exports) module.exports = PlateFITS;
