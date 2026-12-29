"use strict";

const PrintSheets = (() => {
  const PT = 72 / 25.4;
  const num = x => String(Number(x.toFixed(3)));

  // The stock PDF fonts can print Western names and punctuation in WinAnsi.
  // Emit octal escapes so stream lengths and xref offsets still count ASCII bytes.
  function winAnsi(text) {
    const extras = "€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ";
    return Array.from(text, char => {
      const code = char.codePointAt(0);
      if (code >= 32 && code <= 126 || code >= 160 && code <= 255) return code;
      const index = extras.indexOf(char);
      if (!code || index < 0) throw new Error("The master font cannot print “" + char + "”.");
      return 128 + index;
    });
  }

  // All drawing coordinates arrive in physical millimetres from the top left.
  // Only this writer converts to PDF points and the PDF's bottom-left origin.
  function page(paper, ink = "0 0 0", {westernText = false} = {}) {
    const ops = [];
    const point = (x, y) => `${num(x * PT)} ${num((paper.height - y) * PT)}`;
    function text(x, y, label, size = 10, face = "F1", color = ink) {
      const literal = String(label).replace(/[\\()]/g, "\\$&");
      const escaped = westernText ? winAnsi(literal).map(b => b > 126
        ? "\\" + b.toString(8).padStart(3, "0") : String.fromCharCode(b)).join("") : literal;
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
    // One bit per sample, most significant bit at the left, white padding at row ends.
    function bitmap(x, y, w, h, columns, rows, bytes) {
      const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
      ops.push(`q ${num(w * PT)} 0 0 ${num(h * PT)} ${point(x, y + h)} cm`,
        `BI /W ${columns} /H ${rows} /BPC 1 /CS /G /I false /F /AHx ID`,
        hex + ">", "EI", "Q");
    }
    return {text, path, rect, polygon, bitmap, stream: () => ops.join("\n") + "\n"};
  }

  function document(paper, streams, {westernText = false} = {}) {
    // Callers use ASCII text and image streams with the stock fonts. Offsets
    // and lengths are therefore byte counts, including on systems with UTF-16 JS strings.
    const objects = [];
    const add = value => objects.push(value);
    add("<< /Type /Catalog /Pages 2 0 R >>");
    const ids = streams.map((_, i) => 7 + i * 2);
    add(`<< /Type /Pages /Count ${ids.length} /Kids [${ids.map(id => id + " 0 R").join(" ")}] >>`);
    const encoding = westernText ? " /Encoding /WinAnsiEncoding" : "";
    for (const font of ["Helvetica", "Helvetica-Bold", "Courier", "Times-Roman"]) {
      add(`<< /Type /Font /Subtype /Type1 /BaseFont /${font}${encoding} >>`);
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

  return {page, document, winAnsi};
})();
if (typeof module !== "undefined" && module.exports) module.exports = PrintSheets;
