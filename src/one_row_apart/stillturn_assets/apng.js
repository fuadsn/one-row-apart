/* A Stillturn film is a looping APNG. Each full-size frame is independently
   compressed. Its exposure and frame rate live in the standard frame delay. */
"use strict";

const StillturnPNG = (reel => {
  const {WIDTH, HEIGHT} = reel;
  const FILE_LIMIT = 64 * 1024 * 1024;
  const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const utf8 = new TextEncoder();
  const text = new TextDecoder("utf-8", {fatal: true});
  // Uncompressed iTXt, empty language tag and translated keyword.
  const keyword = utf8.encode("Stillturn\0\0\0\0\0");
  const stride = WIDTH * 4;
  const scanSize = (stride + 1) * HEIGHT;

  function join(parts) {
    const result = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }

  function words(...values) {
    const bytes = new Uint8Array(values.length * 4);
    const view = new DataView(bytes.buffer);
    values.forEach((value, i) => view.setUint32(i * 4, value));
    return bytes;
  }

  function view(bytes) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  const checksums = Uint32Array.from({length: 256}, (_, value) => {
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    return value;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = checksums[(crc ^ byte) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function chunk(name, payload) {
    const body = join([utf8.encode(name), payload]);
    return join([words(payload.length), body, words(crc32(body))]);
  }

  const header = join([words(WIDTH, HEIGHT), Uint8Array.of(8, 6, 0, 0, 0)]);

  function equals(a, b) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }

  function control(sequence, hold, fps) {
    const bytes = new Uint8Array(26);
    bytes.set(words(sequence, WIDTH, HEIGHT));
    view(bytes).setUint16(20, hold);
    view(bytes).setUint16(22, fps);
    return bytes;
  }

  async function deflate(pixels) {
    // PNG Sub filter. Differences restart at the left edge of every row.
    const rows = new Uint8Array(scanSize);
    for (let y = 0; y < HEIGHT; y++) {
      const row = y * (stride + 1);
      rows[row] = 1;
      for (let x = 0; x < stride; x++) {
        const i = y * stride + x;
        rows[row + 1 + x] = pixels[i] - (x < 4 ? 0 : pixels[i - 4]);
      }
    }
    const stream = new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    const reader = stream.getReader();
    const rows = new Uint8Array(scanSize);
    let used = 0;
    try {
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        if (value.length > rows.length - used) {
          await reader.cancel();
          throw new Error();
        }
        rows.set(value, used);
        used += value.length;
      }
    } catch {
      throw new Error("A film frame contains unreadable pixel data.");
    } finally {
      reader.releaseLock();
    }
    if (used !== scanSize) throw new Error("A film frame is incomplete.");
    const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
    for (let y = 0; y < HEIGHT; y++) {
      const row = y * (stride + 1);
      if (rows[row] !== 1) throw new Error("This frame uses a different PNG filter.");
      for (let x = 0; x < stride; x++) {
        const i = y * stride + x;
        pixels[i] = (rows[row + 1 + x] + (x < 4 ? 0 : pixels[i - 4])) & 255;
      }
    }
    return pixels;
  }

  async function encode(film) {
    const meta = reel.create(film.title, film.fps);
    if (!film.frames.length) throw new Error("Add a picture before saving the film.");
    reel.spaceFor(meta, film.frames.length);
    if (typeof CompressionStream !== "function") {
      throw new Error("Saving films needs a browser with Compression Streams support.");
    }
    const info = utf8.encode(JSON.stringify({version: 1, title: meta.title}));
    const parts = [signature, chunk("IHDR", header), chunk("iTXt", join([keyword, info])),
      chunk("acTL", words(film.frames.length, 0))];
    let sequence = 0;
    for (const [index, shot] of film.frames.entries()) {
      reel.frame(shot.pixels, shot.hold);
      parts.push(chunk("fcTL", control(sequence++, shot.hold, meta.fps)));
      const compressed = await deflate(shot.pixels);
      parts.push(index === 0 ? chunk("IDAT", compressed) :
        chunk("fdAT", join([words(sequence++), compressed])));
    }
    parts.push(chunk("IEND", new Uint8Array()));
    return join(parts);
  }

  const chooseFilm = "Open a PNG saved by Stillturn. Use Add photos for a still image.";

  // Read the full-frame layout written above. Check boundaries and checksums
  // before using any counts or image data from disk.
  function chunkReader(bytes) {
    if (bytes.length > FILE_LIMIT) throw new Error("Choose a film of at most 64 MiB.");
    if (!equals(bytes.subarray(0, 8), signature)) throw new Error(chooseFilm);
    const data = view(bytes);
    let offset = 8;
    return {
      take(name) {
        if (offset + 12 > bytes.length) throw new Error("The film ended inside a PNG chunk.");
        const size = data.getUint32(offset);
        const end = offset + 8 + size;
        if (end + 4 > bytes.length) throw new Error("The film is missing part of a PNG chunk.");
        if (!equals(bytes.subarray(offset + 4, offset + 8), utf8.encode(name))) throw new Error(chooseFilm);
        if (crc32(bytes.subarray(offset + 4, end)) !== data.getUint32(end)) {
          throw new Error("The film contains a damaged PNG chunk.");
        }
        const payload = bytes.subarray(offset + 8, end);
        offset = end + 4;
        return payload;
      },
      finished() { return offset === bytes.length; }
    };
  }

  async function decode(bytes) {
    const source = chunkReader(bytes);
    if (!equals(source.take("IHDR"), header)) throw new Error(chooseFilm);
    const info = source.take("iTXt");
    if (info.length > 2048 || !equals(info.subarray(0, keyword.length), keyword)) throw new Error(chooseFilm);
    let meta;
    try { meta = JSON.parse(text.decode(info.subarray(keyword.length))); }
    catch { throw new Error("The film title could not be read."); }
    if (meta?.version !== 1) throw new Error("Choose a version 1 Stillturn film.");
    if (typeof meta.title !== "string") throw new Error("The film is missing its title.");
    const animation = source.take("acTL");
    if (animation.length !== 8 || view(animation).getUint32(4) !== 0) throw new Error(chooseFilm);
    const count = view(animation).getUint32(0);
    let film = reel.create(meta.title);
    reel.spaceFor(film, count);
    if (typeof DecompressionStream !== "function") {
      throw new Error("Opening films needs a browser with Compression Streams support.");
    }
    let sequence = 0;
    const frames = [];
    for (let i = 0; i < count; i++) {
      const spec = source.take("fcTL");
      if (spec.length !== 26) throw new Error("The frame timing is incomplete.");
      const hold = view(spec).getUint16(20);
      const fps = view(spec).getUint16(22);
      if (i === 0) film = reel.create(meta.title, fps);
      if (!equals(spec, control(sequence++, hold, film.fps)) || hold < 1 || hold > reel.MAX_HOLD) {
        throw new Error("The film contains an unsupported frame position or exposure.");
      }
      let data = source.take(i === 0 ? "IDAT" : "fdAT");
      if (i > 0) {
        if (data.length < 4 || view(data).getUint32(0) !== sequence++) {
          throw new Error("The frames in this PNG are out of sequence.");
        }
        data = data.subarray(4);
      }
      frames.push(reel.frame(await inflate(data), hold));
    }
    if (source.take("IEND").length || !source.finished()) throw new Error("Unexpected data at the end of the film.");
    return {...film, frames};
  }

  return {FILE_LIMIT, encode, decode};
})(typeof module !== "undefined" ? require("./reel.js") : StillturnReel);

if (typeof module !== "undefined") module.exports = StillturnPNG;
