"use strict";

const BlinkLab = (() => {
  const MATCH_RADIUS = 2;
  const TEST_RADIUS = 3;

  // Flood-fill islands above the sky noise. The light-weighted centre is in
  // native FITS pixels, counting from (1, 1) in the lower left of the display.
  function scan(frame) {
    const {width, height, pixels} = frame;
    const sample = [];
    const stride = Math.max(1, Math.floor(pixels.length / 16384));
    for (let i = 0; i < pixels.length; i += stride) {
      if (Number.isFinite(pixels[i])) sample.push(pixels[i]);
    }
    sample.sort((a, b) => a - b);
    const quantile = q => sample[Math.floor((sample.length - 1) * q)] ?? 0;
    const sky = quantile(0.5);
    const noise = (quantile(0.84) - quantile(0.16)) / 2;
    const threshold = sky + 5 * noise;
    const mask = Uint8Array.from(pixels, value => Number.isFinite(value) && value > threshold);
    const stack = new Int32Array(pixels.length);
    const sources = [];
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start]) continue;
      mask[start] = 0;
      stack[0] = start;
      let size = 1, count = 0, flux = 0, mx = 0, my = 0;
      let left = width, right = -1, bottom = height, top = -1;
      while (size) {
        const i = stack[--size];
        const x = i % width, y = Math.floor(i / width), light = pixels[i] - sky;
        flux += light;
        mx += (x + 1) * light;
        my += (y + 1) * light;
        count++;
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
        for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
          for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
            const next = row * width + col;
            if (mask[next]) {
              mask[next] = 0;
              stack[size++] = next;
            }
          }
        }
      }
      if (count >= 4 && right > left && top > bottom && right - left <= 20 && top - bottom <= 20 &&
          left > 0 && bottom > 0 && right < width - 1 && top < height - 1) {
        sources.push({x: mx / flux, y: my / flux, flux});
      }
    }
    sources.sort((a, b) => b.flux - a.flux);
    const stretch = quantile(0.999) - sky || sample.at(-1) - sky || 1;
    return {sky, noise, stretch, sources};
  }

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function nearest(sources, point, radius) {
    let best = null;
    for (const source of sources) {
      const d = distance(point, source);
      if (d <= radius) {
        radius = d;
        best = source;
      }
    }
    return best;
  }

  function correspondences(first, second, shift) {
    const pairs = [];
    for (const a of first) {
      for (const b of second) {
        const dx = b.x - a.x, dy = b.y - a.y;
        const error = Math.hypot(dx - shift.x, dy - shift.y);
        if (error <= MATCH_RADIUS) pairs.push({a, b, dx, dy, error});
      }
    }
    pairs.sort((a, b) => a.error - b.error);
    const usedA = new Set(), usedB = new Set();
    return pairs.filter(pair => {
      if (usedA.has(pair.a) || usedB.has(pair.b)) return false;
      usedA.add(pair.a);
      usedB.add(pair.b);
      return true;
    });
  }

  function median(values) {
    values.sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
  }

  class RegistrationError extends Error {}

  // Field stars vote for one camera translation. A mover, a missing star or
  // a hot pixel cannot move the field by casting a single vote.
  function register(refSources, nextSources, width, height) {
    const first = refSources.slice(0, 48), second = nextSources.slice(0, 48);
    const bins = new Map();
    for (const a of first) {
      for (const b of second) {
        const dx = b.x - a.x, dy = b.y - a.y;
        if (Math.abs(dx) > width / 3 || Math.abs(dy) > height / 3) continue;
        const key = Math.round(dx / MATCH_RADIUS) + "," + Math.round(dy / MATCH_RADIUS);
        const bin = bins.get(key) || {x: 0, y: 0, votes: 0};
        bin.x += dx;
        bin.y += dy;
        bin.votes++;
        bins.set(key, bin);
      }
    }
    const peaks = [...bins.values()].sort((a, b) => b.votes - a.votes).slice(0, 12);
    const fits = [];
    const minimum = Math.max(4, Math.ceil(0.3 * Math.min(first.length, second.length)));
    for (const bin of peaks) {
      const pairs = correspondences(first, second, {x: bin.x / bin.votes, y: bin.y / bin.votes});
      if (pairs.length < minimum) continue;
      const x = median(pairs.map(p => p.dx)), y = median(pairs.map(p => p.dy));
      const matched = correspondences(first, second, {x, y});
      if (matched.length < minimum) continue;
      const rms = Math.sqrt(matched.reduce((s, p) => s + p.error ** 2, 0) / matched.length);
      fits.push({x, y, count: matched.length, rms});
    }
    fits.sort((a, b) => b.count - a.count || a.rms - b.rms);
    const best = fits[0];
    if (!best) throw new RegistrationError("Need four or more shared field stars at the same orientation and scale.");
    if (fits.some(fit => fit.count === best.count && fit.rms <= best.rms + 0.25 && distance(fit, best) > MATCH_RADIUS)) {
      throw new RegistrationError("Two camera shifts fit these stars equally well. Choose a less ambiguous field.");
    }
    return best;
  }

  function plateView(frame, data, drift) {
    const sources = data.sources.map(s => ({x: s.x - (drift?.x ?? 0), y: s.y - (drift?.y ?? 0)}));
    return {frame, data, drift, sources};
  }

  function onDetector(view, point) {
    const x = point.x + view.drift.x, y = point.y + view.drift.y;
    return x >= 0.5 && x <= view.frame.width + 0.5 && y >= 0.5 && y <= view.frame.height + 0.5;
  }

  class Observation {
    constructor(frames) {
      if (frames.length !== 3) throw new Error("Choose three exposures of the same field.");
      this.frames = [...frames].sort((a, b) => a.time - b.time);
      const [a, b, c] = this.frames;
      if (!this.frames.every(f => Number.isFinite(f.time)) || a.time === b.time || b.time === c.time) {
        throw new Error("The three exposures need distinct observation times.");
      }
      if (!this.frames.every(f => f.width === a.width && f.height === a.height && f.pixels.length === a.width * a.height)) {
        throw new Error("Use three images with the same detector dimensions.");
      }
      const first = scan(a), second = scan(b);
      this.views = [plateView(a, first, {x: 0, y: 0}),
        plateView(b, second, register(first.sources, second.sources, a.width, a.height))];
      this.reset();
    }

    reset() {
      this.views.length = 2;
      this.marks = [null, null];
      this.result = null;
    }

    mark(index, point) {
      if (this.result) throw new Error("Start another measurement to change these marks.");
      if (index !== 0 && index !== 1) throw new Error("Mark the candidate on plates A and B.");
      const source = nearest(this.views[index].sources, point, 4);
      if (!source) throw new Error("No isolated source under that mark. Aim at the centre of a light.");
      const other = this.views[1 - index];
      if (!onDetector(other, source)) throw new Error("Choose a source inside the sky shared by A and B.");
      if (nearest(other.sources, source, MATCH_RADIUS)) {
        throw new Error("That light stays in place after alignment. Look for one that jumps.");
      }
      this.marks[index] = source;
      return source;
    }

    prediction() {
      const [a, b] = this.marks;
      if (!a || !b) return null;
      const [first, second, third] = this.frames;
      const baseline = (second.time - first.time) / 60000;
      const ahead = (third.time - second.time) / 60000;
      const vx = (b.x - a.x) / baseline, vy = (b.y - a.y) / baseline;
      return {x: b.x + vx * ahead, y: b.y + vy * ahead, vx, vy};
    }

    reveal({noCandidate = false} = {}) {
      if (this.result) return this.result;
      const predicted = this.prediction();
      if (noCandidate && this.marks.some(Boolean)) throw new Error("Clear the marks to record a field without a candidate.");
      if (!noCandidate && !predicted) throw new Error("Mark the moving light on both A and B before opening C.");
      const c = this.frames[2], data = scan(c);
      let drift = null;
      let status, observed = null;
      try {
        drift = register(this.views[0].data.sources, data.sources, c.width, c.height);
      } catch (error) {
        if (!(error instanceof RegistrationError)) throw error;
        status = "unaligned";
      }
      const third = plateView(c, data, drift);
      this.views.push(third);
      if (drift) {
        if (noCandidate) status = "no-candidate";
        else if (!onDetector(third, predicted)) status = "outside";
        else {
          const hits = third.sources.filter(s => distance(s, predicted) <= TEST_RADIUS);
          if (!hits.length) status = "empty";
          else if (hits.length > 1) status = "crowded";
          else {
            observed = hits[0];
            const reference = this.views.slice(0, 2).every(v => nearest(v.sources, observed, MATCH_RADIUS));
            status = reference ? "field-star" : "recovered";
          }
        }
      }
      this.result = {status, predicted, observed, error: observed ? distance(predicted, observed) : null};
      return this.result;
    }
  }

  return {Observation, TEST_RADIUS};
})();
if (typeof module !== "undefined" && module.exports) module.exports = BlinkLab;
