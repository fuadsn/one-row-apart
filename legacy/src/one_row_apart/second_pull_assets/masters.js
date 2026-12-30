"use strict";

const PullMasters = ((sheets, plates, screens) => {
  const cross = {fromTrim: 7, span: 5, stroke: 0.22};
  const papers = {
    a4: {width: 210, height: 297, name: "A4"},
    letter: {width: 215.9, height: 279.4, name: "US Letter"},
  };

  // The sheet writer uses single-byte stock fonts. Editions retain the original text.
  function printable(text) {
    return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^ -~]/g, " ").replace(/\s+/g, " ").trim();
  }

  function marks(page, x, y, width, height, gutter) {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const cx = sx < 0 ? x : x + width;
        const cy = sy < 0 ? y : y + height;
        // Facing ticks share the gutter. Leave its centre clear for cutting.
        const inner = gutter?.edge === (sy < 0 ? "top" : "bottom");
        const start = inner ? Math.min(2, gutter.width / 6) : 2;
        const end = inner ? Math.min(6, gutter.width * 0.45) : 6;
        page.path([[cx + sx * 2, cy], [cx + sx * 6, cy]], {width: 0.18});
        page.path([[cx, cy + sy * start], [cx, cy + sy * end]], {width: 0.18});
        if (inner) continue;
        const rx = cx + sx * cross.fromTrim;
        const ry = cy + sy * cross.fromTrim;
        page.path([[rx - cross.span / 2, ry], [rx + cross.span / 2, ry]], {width: cross.stroke});
        page.path([[rx, ry - cross.span / 2], [rx, ry + cross.span / 2]], {width: cross.stroke});
      }
    }
  }

  function scaleRule(page, y) {
    page.path([[16, y - 1.5], [16, y + 1.5], [16, y], [66, y], [66, y - 1.5], [66, y + 1.5]]);
    page.text(69, y + 1, "50 mm", 9, "F3");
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
    const recipe = job.settings.recipe;
    const colours = recipe ? recipe.colours : job.settings;
    const ink = colours[name].toUpperCase();
    const hits = run.counts[mask] + run.counts[3];
    const label = printable(job.title) || "Postcard edition";
    page.text(16, 20, "Second Pull", 25, "F4");
    page.text(paper.width - 55, 19, `MASTER   0${mask} / 02`, 11, "F3");
    page.path([[16, 26], [paper.width - 16, 26]]);
    page.text(16, 37, `Plate ${mask}   /   Ink ${ink}`, 16, "F2");
    page.text(16, 44, label.length > 56 ? label.slice(0, 53) + "..." : label, 10, "F3");
    const coverage = (100 * hits / run.cells.length).toFixed(1);
    const screen = screens.choice(job.settings.screen ?? "stipple");
    const mesh = screen.pitch ? screen.name + " / " + screens.spacing(screen) : run.grain + " mm grain";
    page.text(16, 51, `${w} x ${h} mm card    ${mesh}    ${coverage}% ink    Stock ${colours.stock.toUpperCase()}`, 9, "F3");

    page.bitmap(x, y, w, h, run.width, run.height, plates.pack(run, mask));
    marks(page, x, y, w, h);

    const ruleY = paper.height - 30;
    if (recipe) {
      page.text(16, ruleY - 14, "Pass " + mask + "   " + printable(index ? recipe.secondInk : recipe.firstInk), 9, "F3");
      page.text(16, ruleY - 8, "Paper    " + printable(recipe.stockName), 9, "F3");
    }
    scaleRule(page, ruleY);
    page.text(16, ruleY + 10, `${paper.name}   /   Print single-sided at 100%. Black marks carry this ink.`, 10);
    page.text(16, ruleY + 16, "Align the four crosses on both passes. Trim at the corner ticks.", 10);
    return page.stream();
  }

  function pdf(job, run) {
    return sheets.document(papers[job.settings.sheet], [master(job, run, 0), master(job, run, 1)]);
  }

  function screenStrip(job, trials = plates.trials(job)) {
    const paper = papers[job.settings.sheet];
    const {recipe, grain} = job.settings;
    const colours = recipe?.colours || job.settings;
    const {x, y} = screens.crop(job);
    const w = screens.cropWidth, h = screens.cropHeight, gutter = 12;
    const stripWidth = w * trials.length + gutter * (trials.length - 1);
    const left = (paper.width - stripWidth) / 2, top = (paper.height - h) / 2;
    const pages = [1, 2].map(pass => {
      const page = sheets.page(paper);
      // Separate tickets and captions survive the second pass on the same face.
      const ticket = pass === 1 ? 19 : 65;
      const name = pass === 1 ? recipe?.firstInk : recipe?.secondInk;
      const ink = printable(name || "") || (pass === 1 ? colours.first : colours.second).toUpperCase();
      page.text(16, ticket, "Second Pull", 23, "F4");
      page.text(paper.width - 68, ticket, "SCREEN STRIP   0" + pass + " / 02", 11, "F3");
      page.path([[16, ticket + 5], [paper.width - 16, ticket + 5]]);
      page.text(16, ticket + 15, "Pass " + pass, 13, "F2");
      page.text(38, ticket + 15, ink, 12, "F3");
      page.text(16, ticket + 22, (printable(job.title) || "Postcard").slice(0, 60), 10, "F3");
      page.text(16, ticket + 28, "Stock   " + (printable(recipe?.stockName || "") || colours.stock.toUpperCase()), 10, "F3");
      page.text(16, ticket + 34, `Crop   ${w} x ${h} mm   /   ${x} mm from left, ${y} mm from top of card`, 9, "F3");
      marks(page, left, top, stripWidth, h);
      trials.forEach(({screen, run}, i) => {
        const u = left + i * (w + gutter);
        const labelY = pass === 1 ? top - 12 : top + h + 13;
        page.text(u, labelY, screen.letter + "   " + screen.name, 10, "F2");
        page.text(u, labelY + 5, screens.spacing(screen, grain), 9, "F3");
        page.bitmap(u, top, w, h, run.width, run.height, plates.pack(run, pass));
      });
      const ruleY = paper.height - (pass === 1 ? 47 : 24);
      scaleRule(page, ruleY);
      page.text(16, ruleY + 8, paper.name + "   /   Print single-sided at 100%. " +
        (pass === 1 ? "Let the first ink dry." : "Align the crosses on the same face."), 10);
      if (pass === 1) page.text(16, ruleY + 14, "Circle a letter on the dry strip, then apply that sample at the table.", 10);
      return page.stream();
    });
    return sheets.document(paper, pages);
  }

  function inkStrip(sheet, {firstInk = "", secondInk = "", stockName = ""} = {}) {
    const paper = papers[sheet];
    if (!paper) throw new Error("Choose an A4 or US Letter strip sheet.");
    const w = 160, h = 64;
    const x = (paper.width - w) / 2, y = (paper.height - h) / 2;
    const blank = "________________________";
    const pages = [1, 2].map(pass => {
      const page = sheets.page(paper);
      // Keep the two pass tickets apart on the face of the finished sheet.
      const top = pass === 1 ? 20 : 63;
      page.text(16, top, "Second Pull", 23, "F4");
      page.text(paper.width - 64, top, "INK STRIP   0" + pass + " / 02", 11, "F3");
      page.path([[16, top + 5], [paper.width - 16, top + 5]]);
      page.text(16, top + 14, "Pass " + pass, 13, "F2");
      page.text(36, top + 14, printable(pass === 1 ? firstInk : secondInk) || blank, 12, "F3");
      page.text(16, top + 21, pass === 1 ? "Print on the edition stock. Keep the same face up for pass 2."
        : "Align the four crosses and print over the dry first pass.", 10);
      marks(page, x, y, w, h);
      if (pass === 1) {
        page.text(x + 6, y + 9, "Dried ink strip", 16, "F4");
        page.text(x + 6, y + 16, "Stock   " + (printable(stockName) || blank), 9, "F3");
      }
      for (const [state, label] of ["Bare paper", "First ink", "Second ink", "Both inks"].entries()) {
        const left = x + 6 + 40 * state;
        if (state & pass) page.rect(left, y + 22, 28, 28, "0 0 0");
        if (pass === 1) {
          // Ticks sit outside the sampled area, including around unprinted stock.
          page.path([[left - 1, y + 25], [left - 1, y + 21], [left + 3, y + 21]]);
          page.path([[left + 25, y + 51], [left + 29, y + 51], [left + 29, y + 47]]);
          page.text(left, y + 57, label, 10, "F2");
          const name = state === 1 ? printable(firstInk) : state === 2 ? printable(secondInk) : "";
          if (name) page.text(left, y + 61, name.length > 22 ? name.slice(0, 19) + "..." : name, 7.5, "F3");
        }
      }
      const footer = paper.height - (pass === 1 ? 39 : 22);
      page.text(16, footer, paper.name + "   /   Single-sided, actual size (100%). Each solid is 28 x 28 mm.", 10);
      if (pass === 2) page.text(16, footer + 6, "Let both inks dry. Scan all four patches together and sample their centres.", 10);
      return page.stream();
    });
    return sheets.document(paper, pages);
  }

  return {pdf, inkStrip, screenStrip, cross, marks, papers, printable};
})(typeof module !== "undefined" && module.exports ? require("../atlas_assets/sheets.js") : PrintSheets,
   typeof module !== "undefined" && module.exports ? require("./separation.js") : SpotPlates,
   typeof module !== "undefined" && module.exports ? require("./screens.js") : PullScreens);
if (typeof module !== "undefined" && module.exports) module.exports = PullMasters;
