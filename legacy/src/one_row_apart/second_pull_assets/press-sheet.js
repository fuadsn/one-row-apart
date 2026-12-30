"use strict";

const PullSheet = ((edition, plates, masters, sheets, backs) => {
  const defaults = Object.freeze({sheet: "a4", gutter: 8,
    margins: Object.freeze({top: 10, right: 10, bottom: 10, left: 10})});
  const FILE_LIMIT = 5 * 1024 * 1024;
  const cardWidth = 150, cardHeight = 100;
  const sideRoom = 10, endRoom = 20;
  const defaultPass = Object.freeze({turn: "short", ink: 2});
  const turns = {short: "top to bottom", long: "left to right"};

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
    if (width + 1e-8 < cardWidth + 2 * sideRoom || height + 1e-8 < stack + 2 * endRoom) {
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

  function crossFrame({slots: [top, bottom]}) {
    const inset = masters.cross.fromTrim;
    return {x: top.x - inset, y: top.y - inset, width: top.width + 2 * inset,
      height: bottom.y + bottom.height - top.y + 2 * inset};
  }

  function short(value, limit, fallback) {
    const label = masters.printable(value || "") || fallback;
    return label.length <= limit ? label : label.slice(0, limit - 3) + "...";
  }

  function ticket(page, layout, fronts, pass) {
    const {x, y} = layout.slots[0], foot = layout.slots[1].y + cardHeight;
    const settings = fronts[0].job.settings, recipe = settings.recipe;
    const colours = recipe?.colours || settings;
    const ink = pass === 1 ? "first" : "second";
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

  function backPass(value) {
    const {turn, ink} = value || {};
    if (turn !== "short" && turn !== "long") throw new Error("Choose the short or long edge for the sheet turn.");
    if (ink !== 1 && ink !== 2) throw new Error("Choose drum 1 or 2 for the back pass.");
    return {turn, ink};
  }

  function backFor(front) {
    try { return backs.read(front.back === undefined ? backs.forTitle(front.job.title) : front.back); }
    catch (error) { throw new Error(front.job.title + " · " + error.message); }
  }

  function backPlan(layout, turn) {
    if (typeof turn !== "string" || !Object.hasOwn(turns, turn)) throw new Error("Choose the short or long edge for the sheet turn.");
    const {paper} = layout;
    // Reflect the trim boxes about the physical sheet, then work in normal
    // reading order on the reverse. The lettering itself stays right-reading.
    const slots = layout.slots.map(({x, y, width, height}, frontIndex) => ({
      frontIndex, width, height, x: turn === "long" ? paper.width - x - width : x,
      y: turn === "short" ? paper.height - y - height : y,
    }));
    if (turn === "short") slots.reverse();
    return {...layout, slots, turn};
  }

  function checkBackFit({slots, printable, turn}) {
    const top = slots[0], bottom = slots[1];
    // The press has the same printable window each time a sheet is fed.
    // An off-centre layout can fit the front face alone.
    if (top.x - sideRoom < printable.x - 1e-8 || top.x + top.width + sideRoom > printable.x + printable.width + 1e-8 ||
        top.y - endRoom < printable.y - 1e-8 || bottom.y + bottom.height + endRoom > printable.y + printable.height + 1e-8) {
      throw new Error("The back crosses and ticket need more room after the " + turn +
        "-edge turn. Adjust the printable margins or choose the other edge.");
    }
  }

  function drawBack(page, layout, fronts, ink) {
    const {slots, turn} = layout, {x, y} = slots[0];
    slots.forEach(slot => backs.draw(page, slot, backFor(fronts[slot.frontIndex])));
    marks(page, layout);
    const settings = fronts[0].job.settings, recipe = settings.recipe;
    const key = ink === 1 ? "first" : "second", colours = recipe?.colours || settings;
    const name = short(recipe?.[key + "Ink"], 27, colours[key].toUpperCase());
    page.text(x - 8, y - 16, "BACK MASTER  /  DRUM " + ink + "   " + name, 9, "F3");
    page.text(x + 82, y - 16, "Stock   " + short(recipe?.stockName, 31, colours.stock.toUpperCase()), 8, "F3");
    page.text(x - 8, y - 11.5, "Turn on the " + turn + " edge (" + turns[turn] + "). Print on the reverse.", 8, "F3");
    const rule = slots[1].y + cardHeight + 14;
    page.path([[x, rule - 1.5], [x, rule + 1.5], [x, rule], [x + 50, rule], [x + 50, rule - 1.5], [x + 50, rule + 1.5]]);
    page.text(x + 54, rule + 1, "50 mm   /   " + layout.paper.name + " at 100%   /   Trim at the corner ticks", 8, "F3");
  }

  function backPdf(fronts, options, value = defaultPass) {
    checkPair(fronts);
    const pass = backPass(value), layout = backPlan(plan(options), pass.turn);
    checkBackFit(layout);
    const fonts = {westernText: true};
    const page = sheets.page(layout.paper, "0 0 0", fonts);
    drawBack(page, layout, fronts, pass.ink);
    return sheets.document(layout.paper, [page.stream()], fonts);
  }

  async function encode(fronts, layout, pass) {
    plan(layout);
    checkPair(fronts);
    const file = {format: "second-pull-sheet", version: 1, layout};
    const chosen = pass === undefined ? defaultPass : backPass(pass);
    if (chosen.turn !== defaultPass.turn || chosen.ink !== defaultPass.ink || fronts.some(front => front.back !== undefined)) {
      file.version = 2;
      file.reverse = {...chosen, cards: fronts.map(backFor)};
    }
    file.fronts = await Promise.all(fronts.map(({job}) => edition.encode(job)));
    return file;
  }

  async function decode(file) {
    if (file?.format !== "second-pull-sheet" || ![1, 2].includes(file.version) ||
        !Array.isArray(file.fronts) || file.fronts.length !== 2) {
      throw new Error("Open a saved Second Pull .pullsheet file with two fronts.");
    }
    plan(file.layout);
    let pass = defaultPass, cards;
    if (file.version === 2) {
      pass = backPass(file.reverse);
      if (!Array.isArray(file.reverse.cards) || file.reverse.cards.length !== 2) {
        throw new Error("The saved sheet needs a back for each front.");
      }
      cards = file.reverse.cards.map(backs.read);
    }
    const fronts = await Promise.all(file.fronts.map(async item => front(await edition.decode(item))));
    if (cards) fronts.forEach((front, index) => { front.back = cards[index]; });
    checkPair(fronts);
    return {layout: file.layout, fronts, pass};
  }

  return {defaults, defaultPass, FILE_LIMIT, plan, front, checkPair, marks, crossFrame, ticket, pdf,
    turns, backPass, backFor, backPlan, checkBackFit, drawBack, backPdf, encode, decode};
})(typeof module !== "undefined" && module.exports ? require("./edition.js") : PullEdition,
   typeof module !== "undefined" && module.exports ? require("./separation.js") : SpotPlates,
   typeof module !== "undefined" && module.exports ? require("./masters.js") : PullMasters,
   typeof module !== "undefined" && module.exports ? require("../atlas_assets/sheets.js") : PrintSheets,
   typeof module !== "undefined" && module.exports ? require("./card-back.js") : PullBacks);
if (typeof module !== "undefined" && module.exports) module.exports = PullSheet;
