"use strict";

const PullSheet = ((edition, plates, masters, sheets) => {
  const defaults = Object.freeze({sheet: "a4", gutter: 8,
    margins: Object.freeze({top: 10, right: 10, bottom: 10, left: 10})});
  const FILE_LIMIT = 5 * 1024 * 1024;
  const cardWidth = 150, cardHeight = 100;

  function plan(options) {
    const {sheet, gutter, margins} = options || {};
    if (typeof sheet !== "string" || !Object.hasOwn(masters.papers, sheet)) {
      throw new Error("Choose an A4 or US Letter press sheet.");
    }
    if (!Number.isFinite(gutter) || gutter < 2) throw new Error("Leave a gutter of at least 2 mm for the two cuts.");
    for (const side of Object.keys(defaults.margins)) {
      if (!Number.isFinite(margins?.[side]) || margins[side] < 0) {
        throw new Error("Enter a " + side + " margin of zero or more millimetres.");
      }
    }
    const paper = masters.papers[sheet];
    const width = paper.width - margins.left - margins.right;
    const height = paper.height - margins.top - margins.bottom;
    const stack = cardHeight * 2 + gutter;
    // Ten millimetres at the sides clear the register crosses. The head
    // and foot each need another ten for the two separate drum tickets.
    if (width + 1e-8 < cardWidth + 20 || height + 1e-8 < stack + 40) {
      throw new Error(`The fronts, crosses and drum labels need ${cardWidth + 20} × ${Number((stack + 40).toFixed(2))} mm inside the margins. Reduce the margins or gutter, or change the sheet size.`);
    }
    const x = margins.left + (width - cardWidth) / 2;
    const top = margins.top + (height - stack) / 2;
    const slots = [top, top + cardHeight + gutter].map(y => ({x, y, width: cardWidth, height: cardHeight}));
    return {paper, gutter, printable: {x: margins.left, y: margins.top, width, height}, slots};
  }

  function front(job, run = plates.separate(job)) {
    if (run.width >= run.height) return {job, run};
    // A quarter turn permutes the original marks, including brushwork and traps.
    const {width, height, cells} = run;
    const turned = new Uint8Array(cells.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) turned[x * height + height - 1 - y] = cells[y * width + x];
    }
    return {job, run: {...run, width: height, height: width, cells: turned}};
  }

  function checkPair(fronts) {
    if (!Array.isArray(fronts) || fronts.length !== 2 || !fronts[0] || !fronts[1]) {
      throw new Error("Place an approved front in both positions.");
    }
    const [a, b] = fronts.map(card => card.job.settings);
    if (a.recipe || b.recipe) {
      if (!a.recipe || !b.recipe ||
          ["firstInk", "secondInk", "stockName"].some(key => a.recipe[key] !== b.recipe[key]) ||
          ["first", "second", "stock", "both"].some(key => a.recipe.colours[key] !== b.recipe.colours[key])) {
        throw new Error("Use the same measured ink recipe on both fronts, with the same pass order, paper and dried colours.");
      }
    } else if (["first", "second", "stock"].some(key => a[key] !== b[key])) {
      throw new Error("Match the first ink, second ink and paper swatches on both fronts before printing.");
    }
  }

  // Both the table and the PDF draw these paths in millimetres from the printed face.
  function marks(page, {slots, gutter}) {
    slots.forEach(({x, y, width, height}, index) => {
      masters.marks(page, x, y, width, height, {edge: index === 0 ? "bottom" : "top", width: gutter});
    });
  }

  function ticket(page, layout, fronts, pass) {
    const {x, y} = layout.slots[0], foot = layout.slots[1].y + cardHeight;
    const settings = fronts[0].job.settings, recipe = settings.recipe;
    const colours = recipe?.colours || settings;
    const ink = pass === 1 ? "first" : "second";
    const short = (value, limit, fallback) => {
      const label = masters.printable(value || "") || fallback;
      return label.length <= limit ? label : label.slice(0, limit - 3) + "...";
    };
    // Opposite ends of the sheet keep each ticket legible after overprinting.
    const baseline = pass === 1 ? y - 16 : foot + 14;
    page.text(x - 8, baseline, "DRUM " + pass + " / 2   " + short(recipe?.[ink + "Ink"], 31, colours[ink].toUpperCase()), 9, "F3");
    page.text(x + 78, baseline, "Stock   " + short(recipe?.stockName, 31, colours.stock.toUpperCase()), 9, "F3");
    page.text(x - 8, baseline + 4.5, "Top     " + short(fronts[0].job.title, 36, "Postcard"), 8, "F3");
    page.text(x + 78, baseline + 4.5, "Bottom  " + short(fronts[1].job.title, 36, "Postcard"), 8, "F3");
    const rule = pass === 1 ? y - 6 : foot + 6;
    const left = x + 9;
    page.path([[left, rule - 1.5], [left, rule + 1.5], [left, rule], [left + 50, rule],
      [left + 50, rule - 1.5], [left + 50, rule + 1.5]]);
    const gutter = Number(layout.gutter.toFixed(2));
    page.text(left + 53, rule + 0.9, `50 mm   /   ${layout.paper.name} at 100%   /   ${gutter} mm gutter`, 7.5, "F3");
  }

  function pdf(fronts, options) {
    const layout = plan(options);
    checkPair(fronts);
    const pages = [1, 2].map(pass => {
      const page = sheets.page(layout.paper);
      fronts.forEach(({run}, index) => {
        const {x, y, width, height} = layout.slots[index];
        page.bitmap(x, y, width, height, run.width, run.height, plates.pack(run, pass));
      });
      marks(page, layout);
      ticket(page, layout, fronts, pass);
      return page.stream();
    });
    return sheets.document(layout.paper, pages);
  }

  async function encode(fronts, layout) {
    plan(layout);
    checkPair(fronts);
    return {format: "second-pull-sheet", version: 1, layout,
      fronts: await Promise.all(fronts.map(({job}) => edition.encode(job)))};
  }

  async function decode(file) {
    if (file?.format !== "second-pull-sheet" || file.version !== 1 ||
        !Array.isArray(file.fronts) || file.fronts.length !== 2) {
      throw new Error("Open a saved Second Pull .pullsheet file with two fronts.");
    }
    plan(file.layout);
    const fronts = await Promise.all(file.fronts.map(async item => front(await edition.decode(item))));
    checkPair(fronts);
    return {layout: file.layout, fronts};
  }

  return {defaults, FILE_LIMIT, plan, front, checkPair, marks, ticket, pdf, encode, decode};
})(typeof module !== "undefined" && module.exports ? require("./edition.js") : PullEdition,
   typeof module !== "undefined" && module.exports ? require("./separation.js") : SpotPlates,
   typeof module !== "undefined" && module.exports ? require("./masters.js") : PullMasters,
   typeof module !== "undefined" && module.exports ? require("../atlas_assets/sheets.js") : PrintSheets);
if (typeof module !== "undefined" && module.exports) module.exports = PullSheet;
