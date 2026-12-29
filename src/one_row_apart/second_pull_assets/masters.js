"use strict";

const PullMasters = ((sheets, plates) => {
  const cross = {fromTrim: 7, span: 5, stroke: 0.22};
  const papers = {
    a4: {width: 210, height: 297, name: "A4"},
    letter: {width: 215.9, height: 279.4, name: "US Letter"},
  };

  function marks(page, x, y, width, height) {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const cx = sx < 0 ? x : x + width;
        const cy = sy < 0 ? y : y + height;
        page.path([[cx + sx * 2, cy], [cx + sx * 6, cy]], {width: 0.18});
        page.path([[cx, cy + sy * 2], [cx, cy + sy * 6]], {width: 0.18});
        const rx = cx + sx * cross.fromTrim;
        const ry = cy + sy * cross.fromTrim;
        page.path([[rx - cross.span / 2, ry], [rx + cross.span / 2, ry]], {width: cross.stroke});
        page.path([[rx, ry - cross.span / 2], [rx, ry + cross.span / 2]], {width: cross.stroke});
      }
    }
  }

  function master(job, run, index) {
    const paper = papers[job.settings.sheet];
    const page = sheets.page(paper);
    const w = run.width * run.grain;
    const h = run.height * run.grain;
    const x = (paper.width - w) / 2;
    const y = (paper.height - h) / 2;
    const mask = index + 1;
    const name = index === 0 ? "first" : "second";
    const ink = job.settings[name].toUpperCase();
    const hits = run.counts[mask] + run.counts[3];
    // The sheet uses PDF stock fonts. The editable edition retains the full title.
    const label = job.title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^ -~]/g, " ").replace(/\s+/g, " ").trim() || "Postcard edition";
    page.text(16, 20, "Second Pull", 25, "F4");
    page.text(paper.width - 55, 19, `MASTER   0${mask} / 02`, 11, "F3");
    page.path([[16, 26], [paper.width - 16, 26]]);
    page.text(16, 37, `Plate ${mask}   /   Ink ${ink}`, 16, "F2");
    page.text(16, 44, label.length > 56 ? label.slice(0, 53) + "..." : label, 10, "F3");
    const coverage = (100 * hits / run.cells.length).toFixed(1);
    page.text(16, 51, `${w} x ${h} mm card    ${run.grain} mm grain    ${coverage}% ink    Stock ${job.settings.stock.toUpperCase()}`, 9, "F3");

    page.bitmap(x, y, w, h, run.width, run.height, plates.pack(run, mask));
    marks(page, x, y, w, h);

    const ruleY = paper.height - 30;
    page.path([[16, ruleY - 1.5], [16, ruleY + 1.5], [16, ruleY], [66, ruleY],
      [66, ruleY - 1.5], [66, ruleY + 1.5]]);
    page.text(69, ruleY + 1, "50 mm", 9, "F3");
    page.text(16, ruleY + 10, `${paper.name}   /   Print single-sided at 100%. Black marks carry this ink.`, 10);
    page.text(16, ruleY + 16, "Align the four crosses on both passes. Trim at the corner ticks.", 10);
    return page.stream();
  }

  function pdf(job, run) {
    return sheets.document(papers[job.settings.sheet], [master(job, run, 0), master(job, run, 1)]);
  }

  return {pdf, cross};
})(typeof module !== "undefined" && module.exports ? require("../atlas_assets/sheets.js") : PrintSheets,
   typeof module !== "undefined" && module.exports ? require("./separation.js") : SpotPlates);
if (typeof module !== "undefined" && module.exports) module.exports = PullMasters;
