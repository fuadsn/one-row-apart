"use strict";

const ShuttleCloth = (() => {
  const CELL = 12;

  function strand(ctx, color, horizontal) {
    ctx.save();
    if (horizontal) {
      ctx.translate(CELL, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.fillStyle = color;
    ctx.fillRect(.65, 0, CELL - 1.3, CELL);
    const shade = ctx.createLinearGradient(0, 0, CELL, 0);
    shade.addColorStop(0, "rgba(20, 28, 24, .40)");
    shade.addColorStop(.3, "rgba(255, 248, 227, .18)");
    shade.addColorStop(.55, "rgba(255, 248, 227, 0)");
    shade.addColorStop(1, "rgba(20, 28, 24, .38)");
    ctx.fillStyle = shade;
    ctx.fillRect(.65, 0, CELL - 1.3, CELL);
    ctx.beginPath();
    for (let y = -4; y < CELL; y += 4) {
      ctx.moveTo(1, y);
      ctx.lineTo(CELL - 1, y + 4);
    }
    ctx.strokeStyle = "rgba(255, 247, 220, .16)";
    ctx.lineWidth = .65;
    ctx.stroke();
    ctx.restore();
  }

  function yarnTile(warp, weft, warpUp) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = CELL;
    const ctx = tile.getContext("2d");
    ctx.fillStyle = "#34423b";
    ctx.fillRect(0, 0, CELL, CELL);
    strand(ctx, warpUp ? weft : warp, warpUp);
    ctx.fillStyle = "rgba(24, 32, 26, .26)";
    ctx.fillRect(0, 0, CELL, CELL);
    strand(ctx, warpUp ? warp : weft, !warpUp);
    return tile;
  }

  function paint(canvas, draft, cloth, structure, highlight) {
    const {ends, picks, rows, floats} = cloth;
    canvas.width = ends.length * CELL;
    canvas.height = picks.length * CELL;
    const ctx = canvas.getContext("2d");
    const tiles = new Map();
    rows.forEach((row, p) => {
      const y = (picks.length - p - 1) * CELL;
      row.forEach((up, e) => {
        if (structure) {
          ctx.fillStyle = up ? "#234b48" : "#f5e9cf";
          ctx.fillRect(e * CELL, y, CELL, CELL);
        } else {
          const warp = ends[e].yarn, weft = picks[p].yarn;
          const key = (warp * draft.yarns.length + weft) * 2 + up;
          if (!tiles.has(key)) tiles.set(key, yarnTile(draft.yarns[warp].color, draft.yarns[weft].color, !!up));
          ctx.drawImage(tiles.get(key), e * CELL, y);
        }
      });
    });

    const run = floats[highlight];
    if (run) {
      const width = (highlight === "warp" ? 1 : run.length) * CELL;
      const height = (highlight === "warp" ? run.length : 1) * CELL;
      const x = run.end * CELL;
      const y = (picks.length - run.pick) * CELL - height;
      for (const [stroke, inset] of [["#182524", 1], ["#ffffff", 3]]) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + inset, y + inset, width - 2 * inset, height - 2 * inset);
      }
    }
    canvas.setAttribute("aria-label", `${draft.title}, ${structure ? "lift structure" : "cloth face"}, ${ends.length} ends by ${picks.length} picks. Pick 1 is at the bottom left.`);
  }

  return {paint};
})();
