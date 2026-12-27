"use strict";

const Patterns = (() => {
  const relief = typeof module !== "undefined" && module.exports ? require("./relief.js") : Relief;
  const papers = {
    a4: {name: "A4", width: 297, height: 210},
    letter: {name: "US Letter", width: 279.4, height: 215.9},
  };
  const MARGIN = 14;
  const START = 29;
  const PT = 72 / 25.4;
  const num = x => String(Number(x.toFixed(3)));
  const ink = "0.12 0.18 0.17";
  const green = "0.12 0.38 0.32";
  const rust = "0.57 0.26 0.14";

  function layout(model) {
    const paper = papers[model.design.paper];
    const available = paper.width - 2 * MARGIN;
    const longest = Math.max(model.width, model.depth);
    if (longest > available + 1e-8) {
      const cells = Math.max(model.rows.length, model.columns.length);
      const pitch = Math.floor(10 * available / cells) / 10;
      throw new Error(`A ${num(longest)} mm rib exceeds the ${num(available)} mm cutting area on ${paper.name}. Set grid pitch to ${pitch} mm or less.`);
    }
    const sheets = [];
    let sheet = [];
    let y = START;
    for (const piece of [...model.rows, ...model.columns]) {
      if (y + 8 + piece.height > paper.height - 19) {
        sheets.push(sheet);
        sheet = [];
        y = START;
      }
      const baseline = y + 8 + piece.height;
      sheet.push({piece, labelY: y + 3, baseline});
      y = baseline + 7;
    }
    sheets.push(sheet);
    return {paper, sheets};
  }

  // All drawing coordinates arrive in physical millimetres from the top left.
  // Only this writer converts to PDF points and the PDF's bottom-left origin.
  function page(paper) {
    const ops = [];
    const point = (x, y) => `${num(x * PT)} ${num((paper.height - y) * PT)}`;
    function text(x, y, label, size = 10, face = "F1", color = ink) {
      const escaped = String(label).replace(/[\\()]/g, "\\$&");
      ops.push(`${color} rg BT /${face} ${size} Tf ${point(x, y)} Td (${escaped}) Tj ET`);
    }
    function path(points, {closed = false, width = 0.24, color = ink} = {}) {
      const [start, ...rest] = points;
      const lines = rest.map(([x, y]) => `${point(x, y)} l`).join("\n");
      ops.push(`${color} RG ${num(width * PT)} w ${point(...start)} m\n${lines}\n${closed ? "h " : ""}S`);
    }
    function rect(x, y, w, h, color) {
      ops.push(`${color} rg ${point(x, y + h)} ${num(w * PT)} ${num(h * PT)} re f`);
    }
    function polygon(points, color) {
      const rgb = color.slice(1).match(/../g).map(pair => num(parseInt(pair, 16) / 255)).join(" ");
      const [first, ...rest] = points;
      const lines = rest.map(([x, y]) => `${point(x, y)} l`).join(" ");
      ops.push(`${rgb} rg ${point(...first)} m ${lines} h f`);
    }
    return {text, path, rect, polygon, stream: () => ops.join("\n") + "\n"};
  }

  function frame(p, paper, index, count) {
    p.text(MARGIN, 13, "SLOT ATLAS", 13, "F2", green);
    p.text(48, 13, index ? "Cutting patterns" : "Cardboard terrain kit", 11);
    p.text(paper.width - 53, 13, `${paper.name}   /   ${index + 1} of ${count}`, 10, "F3");
    p.path([[MARGIN, 18], [paper.width - MARGIN, 18]], {color: green});
    const y = paper.height - 12;
    p.text(MARGIN, y + 1, "Print at 100% / Actual size. Measure the line before cutting.", 9);
    const x = paper.width - MARGIN - 50;
    p.text(x - 16, y + 1, "50 mm", 9, "F3");
    p.path([[x, y - 1.5], [x, y + 1.5], [x, y], [x + 50, y], [x + 50, y - 1.5], [x + 50, y + 1.5]]);
  }

  function map(p, model) {
    const nr = model.rows.length;
    const nc = model.columns.length;
    const step = Math.min(112 / nc, 68 / nr);
    const x = MARGIN + 12 + (112 - nc * step) / 2;
    const y = 61 + (68 - nr * step) / 2;
    model.design.heights.forEach((row, i) => row.forEach((elevation, j) => {
      const t = model.high === model.low ? 0 : (elevation - model.low) / (model.high - model.low);
      const tint = [0.95 - 0.34 * t, 0.96 - 0.21 * t, 0.89 - 0.21 * t].map(num).join(" ");
      p.rect(x + j * step, y + i * step, step, step, tint);
    }));
    model.rows.forEach((piece, i) => {
      const cy = y + (i + 0.5) * step;
      p.path([[x, cy], [x + nc * step, cy]], {color: green});
      p.text(x - 9, cy + 1, piece.id, 8, "F3", green);
    });
    model.columns.forEach((piece, i) => {
      const cx = x + (i + 0.5) * step;
      p.path([[cx, y], [cx, y + nr * step]], {color: rust});
      p.text(cx - piece.id.length * 0.85, y - 2, piece.id, 8, "F3", rust);
    });
  }

  function coupon(p, x, y, stock, top) {
    const a = (38 - stock) / 2;
    const b = a + stock;
    const points = [[0, 0], [a, 0], [a, 10], [b, 10], [b, 0], [38, 0], [38, 20], [0, 20]];
    p.path(points.map(([u, v]) => [x + u, y + (top ? v : 20 - v)]), {closed: true});
    p.text(x + 3, y + 13, top ? "R" : "C", 10, "F3");
  }

  function assembly(p, model, x, y, width, height) {
    const view = relief.scene(model, Math.floor(model.rows.length / 2), Math.floor(model.columns.length / 2), true);
    const scale = Math.min(width / (view.x1 - view.x0), height / (view.y1 - view.y0));
    function paint(points, color) {
      p.polygon(points.map(([u, v]) => [x + (u - view.x0) * scale, y + (v - view.y0) * scale]), color);
    }
    paint(view.base, "#edeee4");
    view.faces.forEach(f => paint(f.points, f.color));
  }

  function cover(model, paper, count) {
    const p = page(paper);
    frame(p, paper, 0, count);
    p.text(MARGIN, 33, "Terrain assembly key", 28, "F4");
    const n = model.rows.length + model.columns.length;
    p.text(MARGIN, 42, `${num(model.width)} x ${num(model.depth)} mm footprint   /   ${n} ribs   /   ${model.joints} joints`, 11);
    p.text(paper.width - 84, 36, "Field site", 9);
    p.path([[paper.width - 68, 36], [paper.width - MARGIN, 36]], {width: 0.16});
    p.text(MARGIN, 53, "ASSEMBLY PLAN   /   NORTH AT TOP", 9, "F2", green);
    map(p, model);
    p.text(MARGIN, 138, `Survey ${num(model.low)} to ${num(model.high)} m. Darker squares are higher.`, 9);
    const x = paper.width * 0.54;
    p.text(x, 56, "Build from west to east", 19, "F4");
    p.text(x, 66, "1   Test the stock", 12, "F2");
    p.text(x, 73, `Mount both test shapes on ${num(model.design.stock)} mm card.`);
    p.text(x, 79, "Cut the outlines and slide the slots together.");
    p.text(x, 91, "2   Stand up the rows", 12, "F2");
    p.text(x, 98, "Place R1 at the north edge. Line up the other R ribs");
    p.text(x, 104, "in order, slots up, with their ID ends facing west.");
    p.text(x, 116, "3   Lower the columns", 12, "F2");
    p.text(x, 123, "Start with C1 in the western slots, ID end north.");
    p.text(x, 129, "Lower each C rib until the bottom edges sit flush.");
    p.path([[MARGIN, 146], [paper.width - MARGIN, 146]], {color: green});
    p.text(MARGIN, 156, "Fit pair", 16, "F4");
    coupon(p, MARGIN, 161, model.design.stock, true);
    coupon(p, MARGIN + 46, 161, model.design.stock, false);
    assembly(p, model, MARGIN + 90, 150, x - MARGIN - 95, 35);
    p.text(x, 157, "MODEL DIMENSIONS", 9, "F2", green);
    p.text(x, 166, `Grid pitch   ${num(model.design.pitch)} mm`, 11);
    p.text(x, 173, `Slot width   ${num(model.design.stock)} mm`, 11);
    p.text(x, 180, `Base   12 mm     /     Highest crest   ${num(model.height)} mm`, 11);
    return p.stream();
  }

  function cutSheet(model, paper, band, index, count) {
    const p = page(paper);
    frame(p, paper, index, count);
    for (const {piece, labelY, baseline} of band) {
      const isRow = piece.axis === "R";
      p.text(MARGIN, labelY, piece.id, 12, "F2", isRow ? green : rust);
      p.text(MARGIN + 12, labelY, isRow ? "West to east  /  top slots" : "North to south  /  bottom slots", 10);
      p.text(paper.width - 60, labelY, `${num(piece.length)} mm  /  ${piece.slots.length} slots`, 9, "F3");
      p.path(piece.outline.map(([x, z]) => [MARGIN + x, baseline - z]), {closed: true});
      // The ID stays on the cut piece, in the solid web between its first two slots.
      p.text(MARGIN + model.design.pitch - piece.id.length * 0.74, baseline - 2, piece.id, 7, "F3");
    }
    return p.stream();
  }

  function document(paper, streams) {
    // The stock fonts and fixed cutting vocabulary keep each stream ASCII. Offsets
    // and lengths are therefore byte counts, including on systems with UTF-16 JS strings.
    const objects = [];
    const add = value => objects.push(value);
    add("<< /Type /Catalog /Pages 2 0 R >>");
    const ids = streams.map((_, i) => 7 + i * 2);
    add(`<< /Type /Pages /Count ${ids.length} /Kids [${ids.map(id => id + " 0 R").join(" ")}] >>`);
    for (const font of ["Helvetica", "Helvetica-Bold", "Courier", "Times-Roman"]) {
      add(`<< /Type /Font /Subtype /Type1 /BaseFont /${font} >>`);
    }
    streams.forEach((stream, i) => {
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(paper.width * PT)} ${num(paper.height * PT)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${ids[i] + 1} 0 R >>`);
      add(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    });
    let output = "%PDF-1.4\n";
    const offsets = [];
    objects.forEach((value, i) => {
      offsets.push(output.length);
      output += `${i + 1} 0 obj\n${value}\nendobj\n`;
    });
    const start = output.length;
    output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets) output += String(offset).padStart(10, "0") + " 00000 n \n";
    output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
    return new TextEncoder().encode(output);
  }

  function pdf(model) {
    const {paper, sheets} = layout(model);
    const count = sheets.length + 1;
    const streams = sheets.map((band, i) => cutSheet(model, paper, band, i + 1, count));
    return document(paper, [cover(model, paper, count), ...streams]);
  }

  return {layout, pdf};
})();
if (typeof module !== "undefined" && module.exports) module.exports = Patterns;
