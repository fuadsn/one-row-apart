"use strict";

class Eyepiece {
  constructor(canvas) {
    this.canvas = canvas;
    this.photos = new WeakMap();
    this.pairs = new WeakMap();
  }

  raster(width, height, colourAt) {
    const sheet = document.createElement("canvas");
    sheet.width = width;
    sheet.height = height;
    const context = sheet.getContext("2d");
    const image = context.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const offset = ((height - 1 - y) * width + x) * 4;
        colourAt(x + width * y, x, y, image.data, offset);
        image.data[offset + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    return sheet;
  }

  photo(view) {
    if (!this.photos.has(view)) {
      const {width, height, pixels} = view.frame;
      const {sky, noise, stretch} = view.data;
      const light = Uint8ClampedArray.from(pixels, value => {
        const level = Math.max(0, (value - sky - 0.45 * noise) / stretch);
        return 246 * Math.asinh(9 * level) / Math.asinh(9);
      });
      const sheet = this.raster(width, height, (i, x, y, rgba, pos) => {
        rgba[pos] = 6 + light[i];
        rgba[pos + 1] = 11 + light[i];
        rgba[pos + 2] = 17 + light[i];
      });
      this.photos.set(view, {sheet, light});
    }
    return this.photos.get(view);
  }

  colourPair(observation) {
    if (this.pairs.has(observation)) return this.pairs.get(observation);
    const [a, b] = observation.views;
    const first = this.photo(a).light, second = this.photo(b).light;
    const {width, height} = a.frame;
    const sheet = this.raster(width, height, (i, x, y, rgba, pos) => {
      // Sample B in the coordinate system of A, including the fractional camera shift.
      const bx = x + b.drift.x, by = y + b.drift.y;
      const left = Math.floor(bx), bottom = Math.floor(by);
      const u = bx - left, v = by - bottom, base = bottom * width + left;
      const inside = left >= 0 && left + 1 < width && bottom >= 0 && bottom + 1 < height;
      const aLight = inside ? first[i] : 0;
      const bLight = inside ? (1 - v) * ((1 - u) * second[base] + u * second[base + 1])
        + v * ((1 - u) * second[base + width] + u * second[base + width + 1]) : 0;
      // Shared light is neutral, the earlier light amber, the later light blue.
      rgba[pos] = 6 + aLight;
      rgba[pos + 1] = 11 + aLight * 0.48 + bLight * 0.52;
      rgba[pos + 2] = 17 + bLight;
    });
    this.pairs.set(observation, sheet);
    return sheet;
  }

  draw(observation, index, aligned, pair) {
    const view = observation.views[index], canvas = this.canvas;
    const {width, height} = canvas.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(width * density), ch = Math.round(height * density);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(cw / width, 0, 0, ch / height, 0, 0);
    ctx.fillStyle = "#0c1318";
    ctx.fillRect(0, 0, width, height);
    const frame = view.frame;
    const zero = {x: 0, y: 0};
    const drifts = aligned ? observation.views.map(v => v.drift || zero) : [zero];
    const left = 0.5 - Math.max(...drifts.map(d => d.x));
    const bottom = 0.5 - Math.max(...drifts.map(d => d.y));
    const right = frame.width + 0.5 - Math.min(...drifts.map(d => d.x));
    const top = frame.height + 0.5 - Math.min(...drifts.map(d => d.y));
    const scale = Math.min((width - 43) / (right - left), (height - 32) / (top - bottom));
    const x0 = 32 + (width - 43 - (right - left) * scale) / 2;
    const y0 = 8 + (height - 32 - (top - bottom) * scale) / 2;
    const screenX = x => x0 + (x - left) * scale;
    const screenY = y => y0 + (top - y) * scale;
    const drift = view.drift || zero;
    const shift = pair || !aligned ? zero : drift;
    const photo = pair ? this.colourPair(observation) : this.photo(view).sheet;
    ctx.drawImage(photo, screenX(0.5 - shift.x), screenY(frame.height + 0.5 - shift.y),
      frame.width * scale, frame.height * scale);

    this.pointAt = (x, y) => ({
      x: left + (x - x0) / scale - (aligned ? 0 : drift.x),
      y: top - (y - y0) / scale - (aligned ? 0 : drift.y),
    });
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillStyle = "#a1afb0";
    ctx.strokeStyle = "#48565b";
    ctx.lineWidth = 1;
    const step = [5, 10, 20, 50, 100, 200, 500, 1000].find(n => n * scale >= 48) || 1000;
    ctx.beginPath();
    ctx.textAlign = "center";
    for (let x = step; x <= right; x += step) {
      ctx.moveTo(screenX(x), screenY(bottom) + 1);
      ctx.lineTo(screenX(x), screenY(bottom) + 4);
      ctx.fillText(String(x), screenX(x), screenY(bottom) + 16);
    }
    ctx.textAlign = "right";
    for (let y = step; y <= top; y += step) {
      ctx.moveTo(x0 - 4, screenY(y));
      ctx.lineTo(x0 - 1, screenY(y));
      ctx.fillText(String(y), x0 - 7, screenY(y) + 3);
    }
    ctx.stroke();
    ctx.textAlign = "left";
    if (!view.drift) return;
    const plot = point => ({x: screenX(point.x + (aligned ? 0 : drift.x)),
      y: screenY(point.y + (aligned ? 0 : drift.y))});
    const marks = observation.marks;
    const predicted = observation.result?.predicted;
    if ((pair && marks.every(Boolean)) || (index === 2 && predicted)) {
      ctx.beginPath();
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = "#e7b579";
      const start = plot(marks[0]), next = plot(marks[1]);
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(next.x, next.y);
      if (index === 2) {
        const end = plot(predicted);
        ctx.lineTo(end.x, end.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const ring = (point, label, color, radius) => {
      const p = plot(point);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillText(label, p.x + radius + 4, p.y - 5);
    };
    for (let i = 0; i < 2; i++) {
      if (marks[i] && (pair || index === i)) ring(marks[i], "AB"[i], i ? "#87d3ed" : "#f3b16c", 8);
    }
    if (index === 2 && predicted) {
      ring(predicted, "Prediction", "#f3b16c", Math.max(7, BlinkLab.TEST_RADIUS * scale));
      if (observation.result.observed) ring(observation.result.observed, "", "#87d3ed", 3);
    }
  }
}
if (typeof module !== "undefined" && module.exports) module.exports = Eyepiece;
