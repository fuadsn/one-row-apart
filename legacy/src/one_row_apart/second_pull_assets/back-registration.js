"use strict";

const BackRegistration = (sheets => {
  const format = "second-pull-back-registration";
  const corners = ["Upper left", "Upper right", "Lower right", "Lower left"];

  function rectangle({x, y, width, height}) {
    return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
  }

  // A flat sheet seen at an angle is a projective image of a rectangle.
  // Map the unit square's TL, TR, BR, BL onto the four measured points.
  function squareToQuad([[ax, ay], [bx, by], [cx, cy], [dx, dy]]) {
    const bx1 = bx - cx, by1 = by - cy, dx1 = dx - cx, dy1 = dy - cy;
    const sx = ax - bx + cx - dx, sy = ay - by + cy - dy;
    const area = bx1 * dy1 - by1 * dx1;
    const g = (sx * dy1 - sy * dx1) / area, h = (bx1 * sy - by1 * sx) / area;
    return [bx - ax + g * bx, dx - ax + h * dx, ax,
      by - ay + g * by, dy - ay + h * dy, ay, g, h, 1];
  }

  function inverse([a, b, c, d, e, f, g, h, i]) {
    const det = a * (e*i - f*h) - b * (d*i - f*g) + c * (d*h - e*g);
    return [e*i - f*h, c*h - b*i, b*f - c*e, f*g - d*i, a*i - c*g, c*d - a*f,
      d*h - e*g, b*g - a*h, a*e - b*d].map(n => n / det);
  }

  function project([a, b, c, d, e, f, g, h, i], [x, y]) {
    const w = g*x + h*y + i;
    return [(a*x + b*y + c) / w, (d*x + e*y + f) / w];
  }

  function checkPoints(scan, points, label) {
    if (!Array.isArray(points) || points.length !== 4 || !points.every(p =>
      Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
      p[0] >= 0 && p[0] < scan.width && p[1] >= 0 && p[1] < scan.height)) {
      throw new Error("Mark all four " + label + " inside the scan.");
    }
    for (let i = 0; i < 4; i++) {
      const [x, y] = points[i], [u, v] = points[(i + 1) % 4], [s, t] = points[(i + 3) % 4];
      const area = (u - x) * (t - y) - (v - y) * (s - x);
      if (area <= Math.max(Math.hypot(u - x, v - y), Math.hypot(s - x, t - y))) {
        throw new Error("Mark four distinct " + label + " clockwise from the printed upper left.");
      }
    }
  }

  function paperMap(scan) {
    if (![scan?.width, scan?.height].every(n => Number.isSafeInteger(n) && n > 0) ||
        scan.width * scan.height > 32_000_000) throw new Error("Use a face scan of up to 32 megapixels.");
    checkPoints(scan, scan.paper, "paper corners");
    const toScan = squareToQuad(scan.paper);
    return {toScan, fromScan: inverse(toScan)};
  }

  function readFace(scan, paper, label) {
    try {
      const map = paperMap(scan);
      checkPoints(scan, scan.crosses, "outer crosses");
      const crosses = scan.crosses.map(point => {
        const [u, v] = project(map.fromScan, point);
        if (!(0 < u && u < 1 && 0 < v && v < 1)) throw new Error("Place every cross inside the paper edges.");
        return [u * paper.width, v * paper.height];
      });
      const [tl, tr, br, bl] = crosses;
      if (tl[0] >= tr[0] || bl[0] >= br[0] || tl[1] >= bl[1] || tr[1] >= br[1]) {
        throw new Error("Start the crosses at the same printed upper left as the paper corners.");
      }
      return {...map, crosses};
    } catch (error) {
      throw new Error(label + " scan · " + error.message);
    }
  }

  function measure(record) {
    if (record?.format !== format || record.version !== 1) throw new Error("Open Second Pull back registration readings.");
    const layout = sheets.plan(record.layout), {paper} = layout;
    const reverse = sheets.backPlan(layout, record.turn);
    sheets.checkBackFit(reverse);
    const front = readFace(record.front, paper, "Front"), back = readFace(record.back, paper, "Back");
    const short = record.turn === "short";
    const opposite = short ? [3, 2, 1, 0] : [1, 0, 3, 2];
    const targets = opposite.map(i => {
      const [x, y] = front.crosses[i];
      return short ? [x, paper.height - y] : [paper.width - x, y];
    });
    const offsets = back.crosses.map(([x, y], i) => ({x: x - targets[i][0], y: y - targets[i][1]}));
    const shift = offsets.reduce((sum, p) => ({x: sum.x + p.x / 4, y: sum.y + p.y / 4}), {x: 0, y: 0});
    const adjustment = {x: -shift.x, y: -shift.y};
    const residuals = offsets.map(p => ({x: p.x - shift.x, y: p.y - shift.y}));
    // The trim ticks and outer crosses come off the same front master.
    // Locate both cut boxes within that measured frame, including an off-centre pull.
    const frame = sheets.crossFrame(reverse), toTargets = squareToQuad(targets);
    const cuts = reverse.slots.map(slot => rectangle(slot).map(([x, y]) =>
      project(toTargets, [(x - frame.x) / frame.width, (y - frame.y) / frame.height])));
    return {paper, front, back, targets, cuts, offsets, shift, adjustment, residuals};
  }

  return {format, corners, rectangle, project, paperMap, readFace, measure};
})(typeof module !== "undefined" && module.exports ? require("./press-sheet.js") : PullSheet);
if (typeof module !== "undefined" && module.exports) module.exports = BackRegistration;
