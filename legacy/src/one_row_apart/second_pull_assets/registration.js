"use strict";

const PullRegistration = (() => {
  const targets = {
    ruleStart: "50 mm rule · left end, ink 1",
    ruleEnd: "50 mm rule · right end, ink 1",
    upperFirst: "Upper left cross · ink 1",
    upperSecond: "Upper left cross · ink 2",
    lowerFirst: "Lower right cross · ink 1",
    lowerSecond: "Lower right cross · ink 2",
  };

  function point(record, key) {
    const p = record.marks?.[key];
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) ||
        p[0] < 0 || p[0] >= record.width || p[1] < 0 || p[1] >= record.height) {
      throw new Error("Mark “" + targets[key] + "” inside the scan.");
    }
    return p;
  }

  function calibration(record) {
    if (![record?.width, record?.height].every(n => Number.isSafeInteger(n) && n > 0)) {
      throw new Error("The readings need the scan’s width and height in pixels.");
    }
    const [x, y] = point(record, "ruleStart");
    const [endX, endY] = point(record, "ruleEnd");
    const dx = endX - x;
    const dy = endY - y;
    const length = Math.hypot(dx, dy);
    if (length < 1) throw new Error("Mark the two different ends of the first ink’s 50 mm rule.");
    return {pxPerMm: length / 50, rightX: dx / length, rightY: dy / length};
  }

  function measure(record) {
    const {pxPerMm, rightX, rightY} = calibration(record);
    const upper = point(record, "upperFirst");
    const lower = point(record, "lowerFirst");
    if (Math.hypot(upper[0] - lower[0], upper[1] - lower[1]) < 1) {
      throw new Error("Mark the upper left and lower right crosses at two different corners.");
    }
    // The directed rule gives printed-face right. A quarter turn clockwise
    // gives down, even when the entire sheet is rotated in the scan.
    function offset(first, second) {
      const dx = second[0] - first[0];
      const dy = second[1] - first[1];
      return {x: (dx * rightX + dy * rightY) / pxPerMm, y: (dy * rightX - dx * rightY) / pxPerMm};
    }
    const upperLeft = offset(upper, point(record, "upperSecond"));
    const lowerRight = offset(lower, point(record, "lowerSecond"));
    const shift = {x: (upperLeft.x + lowerRight.x) / 2, y: (upperLeft.y + lowerRight.y) / 2};
    return {pxPerMm, upperLeft, lowerRight, shift, adjustment: {x: -shift.x, y: -shift.y}};
  }

  function preview(reading, adjusted) {
    const move = adjusted ? reading.adjustment : {x: 0, y: 0};
    const moved = v => ({x: v.x + move.x, y: v.y + move.y});
    return {shift: moved(reading.shift), upperLeft: moved(reading.upperLeft), lowerRight: moved(reading.lowerRight)};
  }

  function describe({x, y}, zero = "In register") {
    const directions = [];
    const across = Number(Math.abs(x).toFixed(1));
    const down = Number(Math.abs(y).toFixed(1));
    if (across) directions.push(across + (x < 0 ? " mm left" : " mm right"));
    if (down) directions.push(down + (y < 0 ? " mm up" : " mm down"));
    return directions.join(", ") || (Math.hypot(x, y) < 1e-9 ? zero : "Under 0.1 mm");
  }

  return {targets, calibration, measure, preview, describe};
})();
if (typeof module !== "undefined" && module.exports) module.exports = PullRegistration;
