"use strict";

const StillturnReel = (() => {
  const WIDTH = 480;
  const HEIGHT = 320;
  const MAX_FRAMES = 72;
  const MAX_HOLD = 24;
  const MAX_FPS = 24;

  function integer(value, min, max, label) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
    }
    return value;
  }

  function create(title = "Untitled film", fps = 8) {
    if (typeof title !== "string" || !title.trim() || title.length > 100) {
      throw new Error("Give the film a title of 1–100 characters.");
    }
    return {title: title.trim(), fps: integer(fps, 1, MAX_FPS, "Frame rate"), frames: []};
  }

  function frame(pixels, hold = 1) {
    if (!(pixels instanceof Uint8ClampedArray || pixels instanceof Uint8Array) ||
        pixels.length !== WIDTH * HEIGHT * 4) {
      throw new Error(`Each frame needs a complete ${WIDTH} × ${HEIGHT} image.`);
    }
    return {pixels, hold: integer(hold, 1, MAX_HOLD, "Exposure")};
  }

  function spaceFor(film, count) {
    if (!Number.isInteger(count) || count < 1 || film.frames.length + count > MAX_FRAMES) {
      throw new Error(`A film holds up to ${MAX_FRAMES} pictures. This one has ${film.frames.length}.`);
    }
  }

  function append(film, additions) {
    spaceFor(film, additions.length);
    const checked = additions.map(shot => frame(shot.pixels, shot.hold));
    return {...film, frames: film.frames.concat(checked)};
  }

  function indexOfFrame(film, index) {
    if (!Number.isInteger(index) || index < 0 || index >= film.frames.length) {
      throw new Error("Choose a frame on the filmstrip.");
    }
    return index;
  }

  function expose(film, index, hold) {
    const frames = film.frames.slice();
    const shot = frames[indexOfFrame(film, index)];
    frames[index] = frame(shot.pixels, hold);
    return {...film, frames};
  }

  function move(film, from, to) {
    const frames = film.frames.slice();
    indexOfFrame(film, to);
    const [shot] = frames.splice(indexOfFrame(film, from), 1);
    frames.splice(to, 0, shot);
    return {...film, frames};
  }

  function remove(film, index) {
    const frames = film.frames.slice();
    frames.splice(indexOfFrame(film, index), 1);
    return {...film, frames};
  }

  function ticks(film) {
    return film.frames.reduce((total, shot) => total + shot.hold, 0);
  }

  function frameAtTick(film, tick) {
    if (!film.frames.length) return -1;
    let remaining = Math.max(0, Math.floor(tick)) % ticks(film);
    for (const [index, shot] of film.frames.entries()) {
      if (remaining < shot.hold) return index;
      remaining -= shot.hold;
    }
    throw new Error("Choose a finite playback time.");
  }

  function fit(width, height) {
    if (![width, height].every(n => Number.isFinite(n) && n > 0)) {
      throw new Error("This image has no visible dimensions.");
    }
    const scale = Math.min(WIDTH / width, HEIGHT / height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    return {x: Math.floor((WIDTH - w) / 2), y: Math.floor((HEIGHT - h) / 2), w, h};
  }

  return {WIDTH, HEIGHT, MAX_FRAMES, MAX_HOLD, MAX_FPS, create, frame, spaceFor, append,
    expose, move, remove, ticks, frameAtTick, fit};
})();

if (typeof module !== "undefined") module.exports = StillturnReel;
