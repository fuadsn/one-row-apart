"use strict";

const Relief = (() => {
  const terrain = typeof module !== "undefined" && module.exports ? require("./terrain.js") : Terrain;
  const project = ([x, y, z]) => [(x - y) * 0.87, (x + y) * 0.40 - z * 0.94];

  function scene(model, row, column, lifted) {
    const {pitch, stock} = model.design;
    const faces = [];
    const lift = lifted ? model.height + pitch / 2 : 0;
    function face(corners, color) {
      const depth = corners.reduce((sum, [x, y, z]) => sum + x + y + 0.7 * z, 0) / corners.length;
      faces.push({points: corners.map(project), color, depth});
    }
    // Split each rib at the edges and centre of every notch. This exposes the
    // actual cuts when lifted and lets crossing strips occlude one another.
    function addRib(piece, selected) {
      const isRow = piece.axis === "R";
      const xyz = (u, side, z) => isRow
        ? [u, piece.offset + side * stock / 2, z]
        : [piece.offset + side * stock / 2, u, z + lift];
      const card = isRow ? ["#a9bca9", "#e4e8d3", "#738e78"] : ["#ddb88e", "#f5dfb9", "#ae8464"];
      const dye = isRow ? ["#36715f", "#a8c9a5", "#285847"] : ["#bd6843", "#f4bd88", "#8e482f"];
      const [front, edge, end] = selected ? dye : card;
      const at = u => terrain.heightAt(piece.values, pitch, u);
      const bands = [];
      let from = 0;
      for (const slot of piece.slots) {
        bands.push({a: from, b: slot.left}, {a: slot.left, b: slot.center, slot},
                   {a: slot.center, b: slot.right, slot});
        from = slot.right;
      }
      bands.push({a: from, b: piece.length});
      const top = (band, u) => isRow && band.slot ? band.slot.seam : at(u);
      const bottom = band => !isRow && band.slot ? band.slot.seam : 0;
      bands.forEach((band, i) => {
        const {a, b} = band;
        const ha = top(band, a), hb = top(band, b), low = bottom(band);
        face([xyz(a, 1, low), xyz(b, 1, low), xyz(b, 1, hb), xyz(a, 1, ha)], front);
        face([xyz(a, -1, ha), xyz(b, -1, hb), xyz(b, 1, hb), xyz(a, 1, ha)], edge);
        const next = bands[i + 1];
        function cap(z0, z1) {
          if (z1 > z0) face([xyz(b, -1, z0), xyz(b, 1, z0), xyz(b, 1, z1), xyz(b, -1, z1)], end);
        }
        if (next) {
          cap(top(next, b), hb);
          cap(low, bottom(next));
        } else {
          cap(low, hb);
        }
      });
    }
    model.rows.forEach((piece, i) => addRib(piece, i === row));
    model.columns.forEach((piece, i) => addRib(piece, i === column));
    faces.sort((a, b) => a.depth - b.depth);
    const pad = pitch * 0.32;
    const base = [[-pad, -pad, 0], [model.width + pad, -pad, 0],
      [model.width + pad, model.depth + pad, 0], [-pad, model.depth + pad, 0]].map(project);
    const marks = [
      {text: `R${row + 1}`, at: project([model.width + pad * 2, model.rows[row].offset, 0]), color: "#375f4f"},
      {text: `C${column + 1}`, at: project([model.columns[column].offset, model.depth + pad * 2, lift]), color: "#964d2e"},
    ];
    const points = base.concat(faces.flatMap(f => f.points), marks.map(m => m.at));
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    return {base, faces, marks, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys)};
  }

  function draw(canvas, model, row, column, lifted) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const s = scene(model, row, column, lifted);
    const scale = Math.min((w - 64) / (s.x1 - s.x0), (h - 42) / (s.y1 - s.y0));
    const tx = (w - scale * (s.x0 + s.x1)) / 2;
    const ty = (h - scale * (s.y0 + s.y1)) / 2;
    function polygon(points, fill) {
      ctx.beginPath();
      points.forEach(([x, y], i) => {
        if (i) ctx.lineTo(tx + x * scale, ty + y * scale);
        else ctx.moveTo(tx + x * scale, ty + y * scale);
      });
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = fill;
      ctx.fill();
      ctx.lineWidth = 0.42;
      ctx.stroke();
    }
    polygon(s.base, "#e1ddca");
    s.faces.forEach(f => polygon(f.points, f.color));
    ctx.font = "bold 13px monospace";
    ctx.textAlign = "center";
    for (const mark of s.marks) {
      ctx.fillStyle = mark.color;
      ctx.fillText(mark.text, tx + mark.at[0] * scale, ty + mark.at[1] * scale + 13);
    }
  }

  return {scene, draw};
})();
if (typeof module !== "undefined" && module.exports) module.exports = Relief;
