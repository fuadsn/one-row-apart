"use strict";

const PullCuts = ((sheets, pages, masters) => {
  const mm = value => String(Number(value.toFixed(3)));

  // Keep the printed face upright in sheet coordinates. The gauge measures
  // from a surviving edge of the current piece to the blade, even after a turn.
  function cut(piece, title, edge, reference, position) {
    const vertical = edge === "left" || edge === "right";
    const axis = vertical ? "x" : "y", span = vertical ? "width" : "height";
    const start = piece[axis], end = start + piece[span];
    const low = {...piece, [span]: position - start};
    const high = {...piece, [axis]: position, [span]: end - position};
    const fromStart = edge === "left" || edge === "top";
    const [held, free] = fromStart ? [low, high] : [high, low];
    const line = at => vertical ? [[at, piece.y], [at, piece.y + piece.height]]
      : [[piece.x, at], [piece.x + piece.width, at]];
    return {piece, title, edge, reference, held, free, waste: free, gauge: held[span], offcut: free[span],
      blade: line(position), fence: line(fromStart ? start : end)};
  }

  function plan({fronts, layout, pass}, face, measured) {
    if (face !== "front" && face !== "back") throw new Error("Choose fronts up or backs up at the cutter.");
    sheets.checkPair(fronts);
    const reverse = sheets.backPass(pass);
    const approved = sheets.plan(layout);
    const [first, second] = approved.slots;
    let placed = approved;
    const frontTrim = measured ?? {x: first.x, y: first.y};
    if (measured !== undefined) {
      if (!measured || !Number.isFinite(measured.x) || !Number.isFinite(measured.y) ||
          measured.x <= 0 || measured.y <= 0 || measured.x + first.width >= placed.paper.width ||
          measured.y + second.y - first.y + second.height >= placed.paper.height) {
        throw new Error("Measure the upper-left front trim on an uncut sheet with paper outside all four margins.");
      }
      placed = {...placed, slots: placed.slots.map(slot => ({...slot,
        x: frontTrim.x, y: frontTrim.y + (slot.y - first.y)}))};
    }
    if (face === "back") {
      placed = sheets.backPlan(placed, reverse.turn);
      // Printable clearance concerns the approved master. The measured trim
      // follows the actual front impression, wherever it landed on the stock.
      sheets.checkBackFit(measured === undefined ? placed : sheets.backPlan(approved, reverse.turn));
    }
    const {paper, gutter} = placed;
    const cards = placed.slots.map((slot, index) => {
      const frontIndex = slot.frontIndex ?? index, front = fronts[frontIndex];
      return {...slot, frontIndex, pile: frontIndex === 0 ? "A" : "B",
        title: front.job.title, credit: sheets.backFor(front).credit};
    });
    const [top, bottom] = cards;
    const stock = {x: 0, y: 0, width: paper.width, height: paper.height};
    const left = cut(stock, "Trim the left margin", "right", "Original right edge", top.x);
    const right = cut(left.held, "Trim the right margin", "left", "Trimmed left edge", top.x + top.width);
    const head = cut(right.held, "Trim the head", "bottom", "Original bottom edge", top.y);
    const foot = cut(head.held, "Trim the foot", "top", "Trimmed top edge", bottom.y + bottom.height);
    // Take the lower card off whole. The gutter stays attached to the upper
    // card, so neither of the last two cuts needs a narrow strip at the gauge.
    const split = cut(foot.held, "Separate the lower pile", "bottom", "Trimmed bottom edge", bottom.y);
    const last = cut(split.free, "Remove the gutter", "top", "Trimmed top edge", top.y + top.height);
    const steps = [left, right, head, foot, split, last];
    for (const step of [left, right, head, foot]) {
      step.notes = ["Keep the piece at the gauge.", "Discard the " + mm(step.offcut) + " mm strip."];
    }
    split.finished = bottom;
    split.waste = null;
    split.notes = ["Set pile " + bottom.pile + " aside from the gauge.",
      "Keep the " + mm(split.offcut) + " mm piece for cut 6."];
    last.finished = top;
    last.notes = ["Keep pile " + top.pile + " at the gauge.", "Discard the " + mm(last.offcut) + " mm gutter."];
    return {paper, face, turn: reverse.turn, gutter, cards, steps, frontTrim, measured: measured !== undefined};
  }

  function faceLabel(ticket) {
    return ticket.face === "back" ? "Backs up / " + ticket.turn + "-edge turn" : "Fronts up";
  }

  function diagram(page, ticket, step, x, y, w, h) {
    const {piece} = step;
    const scale = Math.min(w / piece.width, h / piece.height);
    const px = u => x + (w - piece.width * scale) / 2 + (u - piece.x) * scale;
    const py = v => y + (h - piece.height * scale) / 2 + (v - piece.y) * scale;
    const line = (points, width, color) => page.path(points.map(([u, v]) => [px(u), py(v)]), {width, color});
    function shade(rect, color) {
      page.rect(px(rect.x), py(rect.y), rect.width * scale, rect.height * scale, color);
    }
    if (step.waste) shade(step.waste, "0.86 0.85 0.82");
    if (step.finished) shade(step.held, "0.81 0.89 0.85");
    for (const card of ticket.cards) {
      const centre = card.y + card.height / 2;
      if (centre < piece.y || centre > piece.y + piece.height) continue;
      const {x: a, y: b, width, height} = card;
      line([[a,b], [a+width,b], [a+width,b+height], [a,b+height], [a,b]], 0.13, "0.55 0.55 0.51");
      page.text(px(a + width / 2) - 0.7, py(b + height / 2) + 0.8, card.pile, 6.5, "F2");
    }
    const {x: a, y: b, width, height} = piece;
    line([[a,b], [a+width,b], [a+width,b+height], [a,b+height], [a,b]], 0.2, "0.26 0.28 0.26");
    line(step.fence, 0.95, "0.10 0.32 0.31");
    line(step.blade, 0.48, "0.69 0.21 0.13");
  }

  // The pile letter stays legible even for titles outside the stock PDF font.
  function label(value, limit) {
    try { pages.winAnsi(value); }
    catch { value = masters.printable(value) || "Postcard"; }
    return value.length > limit ? value.slice(0, limit - 3) + "..." : value;
  }

  function pdf(ticket) {
    const {paper, cards, steps} = ticket, fonts = {westernText: true};
    const page = pages.page(paper, "0.13 0.17 0.15", fonts);
    const dark = "0.10 0.32 0.31", rule = "0.75 0.76 0.71";
    const end = paper.width - 14;
    page.text(14, 15, "Second Pull", 13, "F4", dark);
    page.text(end - 54, 15, "FINISHING  /  " + paper.name, 9, "F3");
    page.path([[14, 19], [end, 19]], {color: dark, width: 0.5});
    page.text(14, 32, "Cut ticket", 27, "F4");
    page.text(64, 31, faceLabel(ticket) + "   /   " + mm(ticket.gutter) + " mm gutter", 10, "F2");
    cards.forEach((card, i) => {
      const y = 41 + 5.5 * i;
      page.text(14, y, (i ? "Bottom" : "Top") + "  /  Pile " + card.pile, 9, "F3");
      page.text(50, y, label(card.title, 38), 9, "F3");
      page.text(end - 68, y, "Back / " + label(card.credit, 28), 9, "F3");
    });
    page.text(14, 55, "Keep this face up. Rotate the stack to put the named edge against the back gauge.", 10);
    page.text(14, 61, (ticket.measured ? "Measured front trim" : "Layout front trim") + "   /   " +
      mm(ticket.frontTrim.x) + " mm from left   /   " + mm(ticket.frontTrim.y) + " mm from top", 9, "F3");
    const row = (paper.height - 80) / steps.length;
    steps.forEach((step, i) => {
      const y = 67 + i * row;
      page.path([[14, y], [end, y]], {color: rule});
      page.path([[14,y+5], [17.5,y+5], [17.5,y+8.5], [14,y+8.5], [14,y+5]]);
      page.text(20, y + 8.5, (i + 1) + ". " + step.title, 13, "F2");
      page.text(20, y + 15, step.reference + " against the gauge.", 10);
      step.notes.forEach((note, n) => page.text(20, y + 21 + n * 4.5, note, 9));
      page.text(end - 73, y + 8, "BACK GAUGE", 7.5, "F3", dark);
      page.text(end - 73, y + 17, mm(step.gauge) + " mm", 17, "F2", dark);
      diagram(page, ticket, step, end - 34, y + 2.5, 32, row - 5);
    });
    page.path([[14, paper.height - 13], [end, paper.height - 13]], {color: dark});
    page.text(14, paper.height - 7.5, "Finished piles A and B   /   150 x 100 mm each", 9, "F3");
    const keyY = paper.height - 8.5;
    page.path([[end - 54, keyY], [end - 48, keyY]], {width: 0.95, color: dark});
    page.text(end - 46, keyY + 1, "Gauge edge", 8.5);
    page.path([[end - 22, keyY], [end - 16, keyY]], {width: 0.48, color: "0.69 0.21 0.13"});
    page.text(end - 14, keyY + 1, "Blade", 8.5);
    return pages.document(paper, [page.stream()], fonts);
  }

  return {plan, mm, faceLabel, pdf};
})(typeof module !== "undefined" && module.exports ? require("./press-sheet.js") : PullSheet,
   typeof module !== "undefined" && module.exports ? require("../atlas_assets/sheets.js") : PrintSheets,
   typeof module !== "undefined" && module.exports ? require("./masters.js") : PullMasters);
if (typeof module !== "undefined" && module.exports) module.exports = PullCuts;
