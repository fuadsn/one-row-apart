"use strict";

const CrosscountFloor = (() => {
  const scoreModel = typeof module !== "undefined" && module.exports ? require("./score.js") : Crosscount;
  const colors = ["#ff977c", "#a9e5cb", "#c3b4fb", "#ebcb83", "#9ed5f2", "#edacd7", "#c5d987", "#f5b784"];

  function frame(width, height, score) {
    const scale = Math.min((width - 65) / score.width, (height - 62) / score.depth);
    const left = 38 + (width - 65 - score.width * scale) / 2;
    const top = 20 + (height - 62 - score.depth * scale) / 2;
    return {left, top, scale, bottom: top + score.depth * scale, right: left + score.width * scale,
      radius: Math.min(16, Math.max(10, scale * 0.37))};
  }

  function project(view, x, y) {
    return [view.left + x * view.scale, view.bottom - y * view.scale];
  }

  function coordinates(view, px, py, score) {
    const snap = (value, max) => Math.max(0, Math.min(max, Math.round(value * 4) / 4));
    return [snap((px - view.left) / view.scale, score.width), snap((view.bottom - py) / view.scale, score.depth)];
  }

  function hit(view, points, px, py, selected) {
    let dancer = -1, nearest = view.radius + 6;
    points.forEach(([x, y], i) => {
      const [bx, by] = project(view, x, y);
      const distance = Math.hypot(px - bx, py - by);
      if (distance < nearest || (distance === nearest && i === selected)) {
        nearest = distance;
        dancer = i;
      }
    });
    return dancer;
  }

  function line(ctx, x, y, ex, ey) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }

  function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  function grid(ctx, view, score) {
    const {left, right, top, bottom, scale} = view;
    ctx.fillStyle = "#302e43";
    ctx.fillRect(left, top, right - left, bottom - top);
    ctx.lineWidth = 1;
    ctx.font = "11px ui-monospace, monospace";
    ctx.textBaseline = "middle";
    const every = Math.max(1, Math.ceil(23 / scale));
    for (let x = 0; x <= score.width; x++) {
      const px = left + x * scale;
      ctx.strokeStyle = "#49465a";
      line(ctx, px, top, px, bottom);
      if (x % every === 0 || x === score.width) {
        ctx.textAlign = "center";
        ctx.fillStyle = "#c6c1cf";
        ctx.fillText(String(x), px, bottom + 12);
      }
    }
    for (let y = 0; y <= score.depth; y++) {
      const py = bottom - y * scale;
      ctx.strokeStyle = "#49465a";
      line(ctx, left, py, right, py);
      if (y % every === 0 || y === score.depth) {
        ctx.textAlign = "right";
        ctx.fillStyle = "#c6c1cf";
        ctx.fillText(String(y), left - 9, py);
      }
    }
    // The front tape and centre spike stay in the same place in every formation.
    ctx.strokeStyle = "#a6a0ab";
    ctx.lineWidth = 2;
    line(ctx, left, bottom, right, bottom);
    const middle = (left + right) / 2;
    ctx.strokeStyle = "#e0d7b2";
    line(ctx, middle, bottom - 5, middle, bottom + 3);
    ctx.letterSpacing = "1px";
    ctx.textAlign = "center";
    ctx.fillStyle = "#d0c9d9";
    ctx.fillText("FRONT TAPE  /  AUDIENCE", middle, bottom + 31);
    ctx.letterSpacing = "0px";
  }

  function path(ctx, view, from, to, color, active) {
    const [ax, ay] = project(view, ...from), [bx, by] = project(view, ...to);
    const length = Math.hypot(bx - ax, by - ay);
    if (length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = active ? 2.4 : 1.5;
    ctx.globalAlpha = active ? 0.95 : 0.65;
    ctx.setLineDash(active ? [7, 5] : [3, 5]);
    line(ctx, ax, ay, bx, by);
    ctx.setLineDash([]);
    circle(ctx, bx, by, view.radius * 0.72);
    ctx.stroke();
    if (length > 35) {
      const tx = (bx - ax) / length, ty = (by - ay) / length;
      const x = ax + (bx - ax) * 0.69, y = ay + (by - ay) * 0.69;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - tx * 8 - ty * 4, y - ty * 8 + tx * 4);
      ctx.lineTo(x - tx * 8 + ty * 4, y - ty * 8 - tx * 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function dancersAtMark(ctx, view, pos, group, selected, score) {
    const [x, y] = project(view, ...pos);
    const r = view.radius + (group.length > 1 ? 3 : 0);
    const active = group.includes(selected);
    if (active) {
      ctx.strokeStyle = "#fff6e8";
      ctx.lineWidth = 1.5;
      circle(ctx, x, y, r + 4);
      ctx.stroke();
    }
    circle(ctx, x, y, r);
    ctx.fillStyle = colors[group[0] % colors.length];
    ctx.fill();
    const angle = 2 * Math.PI / group.length;
    for (let segment = 1; segment < group.length; segment++) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, r, segment * angle - Math.PI / 2, (segment + 1) * angle - Math.PI / 2);
      ctx.closePath();
      ctx.fillStyle = colors[group[segment] % colors.length];
      ctx.fill();
    }
    circle(ctx, x, y, r);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#252336";
    ctx.stroke();
    ctx.fillStyle = "#251e2e";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const number = group.length > 2 ? "×" + group.length : group.map(i => i + 1).join("·");
    ctx.font = `bold ${Math.round(r * (group.length > 1 ? 0.78 : 0.95))}px ui-monospace, monospace`;
    ctx.fillText(number, x, y, 1.8 * r);
    if (active || score.cast.length <= 6) {
      ctx.font = "600 12px system-ui, sans-serif";
      const text = group.length > 2 ? `${group.length} dancers` : group.map(i => score.cast[i]).join(" + ");
      const lx = Math.min(view.right - 25, Math.max(view.left + 25, x));
      const ly = y - r - 13 < view.top ? y + r + 12 : y - r - 12;
      ctx.strokeStyle = "#272538";
      ctx.lineWidth = 4;
      ctx.strokeText(text, lx, ly, 90);
      ctx.fillStyle = "#fffbf4";
      ctx.fillText(text, lx, ly, 90);
    }
  }

  function draw(canvas, score, count, selected, pass, preview) {
    const width = canvas.clientWidth ?? canvas.width, height = canvas.clientHeight ?? canvas.height;
    if (!width || !height) return;
    const density = globalThis.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * density) || canvas.height !== Math.round(height * density)) {
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(density, 0, 0, density, 0, 0);
    ctx.fillStyle = "#242235";
    ctx.fillRect(0, 0, width, height);
    const view = frame(width, height, score);
    grid(ctx, view, score);
    const [from, to] = scoreModel.legAt(score, count);
    const points = scoreModel.positionsAt(score, count);
    if (preview) points[selected] = preview;
    const order = score.cast.map((_, i) => i).filter(i => i !== selected).concat(selected);
    for (const i of order) {
      path(ctx, view, preview && i === selected ? preview : from.marks[i], to.marks[i], colors[i % colors.length], i === selected);
    }
    if (pass && pass.count >= from.count && pass.count <= to.count) {
      const where = scoreModel.positionsAt(score, pass.count);
      const [a, b] = [where[pass.a], where[pass.b]];
      const [x, y] = project(view, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      ctx.strokeStyle = "#ffae9c";
      ctx.lineWidth = 2;
      line(ctx, x - 5, y - 5, x + 5, y + 5);
      line(ctx, x + 5, y - 5, x - 5, y + 5);
    }
    const groups = [];
    points.forEach(([x, y], i) => {
      const group = groups.find(([first]) => Math.hypot(x - points[first][0], y - points[first][1]) * view.scale < 1);
      if (group) group.push(i);
      else groups.push([i]);
    });
    groups.sort((a, b) => Number(a.includes(selected)) - Number(b.includes(selected)));
    for (const group of groups) dancersAtMark(ctx, view, points[group[0]], group, selected, score);
  }

  return {colors, frame, project, coordinates, hit, draw};
})();

if (typeof module !== "undefined" && module.exports) module.exports = CrosscountFloor;
