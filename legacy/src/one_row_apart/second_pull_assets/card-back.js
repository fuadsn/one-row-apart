"use strict";

const PullBacks = ((sheets, masters) => {
  const creditLimit = 72;

  function read(value) {
    const credit = value?.credit;
    if (typeof credit !== "string" || !credit.trim() || credit.length > creditLimit || /[\x00-\x1f\x7f]/.test(credit)) {
      throw new Error("Give the back a credit of 1 to 72 printable characters.");
    }
    const label = credit.trim().normalize("NFC");
    sheets.winAnsi(label);
    if (![3, 4, 5].includes(value.lines)) throw new Error("Choose three, four or five address lines.");
    if (!["plain", "orange", "leaf"].includes(value.motif)) throw new Error("Choose a plain back, orange slice or bay sprig.");
    return {credit: label, lines: value.lines, motif: value.motif};
  }

  function forTitle(title) {
    let credit = title.trim().normalize("NFC");
    // Older editions can have titles outside the master font. Offer an
    // editable starting credit without changing the title of the front.
    try { sheets.winAnsi(credit); }
    catch { credit = masters.printable(credit); }
    return {credit: credit.slice(0, creditLimit).trimEnd() || "Postcard", lines: 4, motif: "plain"};
  }

  function orange(page, cx, cy) {
    const point = (radius, angle) => [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
    const circle = Array.from({length: 49}, (_, i) => point(7, i * Math.PI / 24));
    page.path(circle, {width: 0.48});
    for (let i = 0; i < 8; i++) {
      const start = i * Math.PI / 4 + 0.08, span = Math.PI / 4 - 0.16;
      const tip = point(1.1, start + span / 2);
      const rind = Array.from({length: 6}, (_, j) => point(5.65, start + span * j / 5));
      page.path([tip, ...rind, tip], {width: 0.3});
    }
  }

  function sprig(page, x, y) {
    const stroke = (points, width) => page.path(points.map(([u, v]) => [x + u, y + v]), {width});
    stroke([[-9, 6], [-4, 3], [1, 0], [5, -3], [8, -6]], 0.45);
    // Outline each leaf from its heel, around the tip and back, then cut the rib.
    for (const [u, v, dx, dy, breadth] of [[-4,3,-4,-8,2.4], [-1,1.3,9,1.8,2.5], [3,-1.5,2,-8,2.1]]) {
      const length = Math.hypot(dx, dy);
      const edge = (t, side) => [u + t * dx - side * dy / length, v + t * dy + side * dx / length];
      stroke([edge(0, 0), edge(0.28, breadth * 0.85), edge(0.55, breadth), edge(1, 0),
        edge(0.64, -breadth * 0.8), edge(0.3, -breadth * 0.78), edge(0, 0)], 0.35);
      stroke([edge(0, 0), edge(0.78, 0.1)], 0.22);
    }
  }

  function printCredit(page, x, baseline, credit) {
    // A short signature fits in display type. Longer credits wrap in the
    // 62 mm column at Courier's fixed advance, including unbroken names.
    let lines = [credit];
    const short = credit.length <= 11;
    if (!short) {
      lines = [];
      let rest = credit;
      while (rest.length > 28) {
        const space = rest.lastIndexOf(" ", 28);
        const end = space > 0 ? space : 28;
        lines.push(rest.slice(0, end));
        rest = rest.slice(end).trimStart();
      }
      if (rest) lines.push(rest);
    }
    const first = baseline - (lines.length - 1) * 4.8;
    page.path([[x, first - 7], [x + 10, first - 7]], {width: 0.45});
    lines.forEach((line, i) => page.text(x, first + 4.8 * i, line, short ? 16 : 10, short ? "F4" : "F3"));
  }

  // The same millimetre drawing is used on the proof and the black master.
  // Coordinates begin at the top left of the card as read from its back.
  function draw(page, {x, y}, {credit, lines, motif}) {
    page.text(x + 8, y + 19, "Post Card", 23, "F4");
    if (motif === "orange") orange(page, x + 58, y + 16);
    if (motif === "leaf") sprig(page, x + 58, y + 17);
    page.path([[x + 75, y + 10], [x + 75, y + 90]], {width: 0.28});
    for (const [sx, dx] of [[122, 1], [142, -1]]) {
      for (const [sy, dy] of [[8, 1], [33, -1]]) {
        page.path([[x + sx + dx * 4, y + sy], [x + sx, y + sy], [x + sx, y + sy + dy * 4]]);
      }
    }
    const firstLine = y + 84 - (lines - 1) * 9;
    page.text(x + 84, firstLine - 6, "To", 13, "F4");
    for (let i = 0; i < lines; i++) {
      const ruled = firstLine + i * 9;
      page.path([[x + 84, ruled], [x + 142, ruled]], {width: 0.3});
    }
    printCredit(page, x + 8, y + 90, credit);
  }

  return {read, forTitle, draw};
})(typeof module !== "undefined" && module.exports ? require("../atlas_assets/sheets.js") : PrintSheets,
   typeof module !== "undefined" && module.exports ? require("./masters.js") : PullMasters);
if (typeof module !== "undefined" && module.exports) module.exports = PullBacks;
