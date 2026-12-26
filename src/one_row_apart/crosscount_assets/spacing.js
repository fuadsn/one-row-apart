"use strict";

const CrosscountSpacing = (() => {
  // Subtract the dancers' paths. Their separation is the length of one moving vector.
  // Project the origin onto that segment for the closest count, then intersect it
  // with a circle of the requested radius to find the full interval under spacing.
  function windowOnLeg(from, to, a, b, target) {
    const x = from.marks[a][0] - from.marks[b][0];
    const y = from.marks[a][1] - from.marks[b][1];
    const dx = to.marks[a][0] - to.marks[b][0] - x;
    const dy = to.marks[a][1] - to.marks[b][1] - y;
    const speed2 = dx * dx + dy * dy;
    if (speed2 === 0) {
      const distance = Math.hypot(x, y);
      return distance < target ? {start: from.count, end: to.count, count: from.count, distance} : null;
    }
    const center = -(x * dx + y * dy) / speed2;
    const closest = Math.max(0, Math.min(1, center));
    const distance = Math.hypot(x + closest * dx, y + closest * dy);
    if (distance >= target) return null;
    const perpendicular = Math.hypot(x + center * dx, y + center * dy);
    const half = Math.sqrt(Math.max(0, target * target - perpendicular * perpendicular) / speed2);
    const duration = to.count - from.count;
    return {
      start: from.count + duration * Math.max(0, center - half),
      end: from.count + duration * Math.min(1, center + half),
      count: from.count + duration * closest,
      distance,
    };
  }

  function passes(score) {
    const forms = score.formations;
    const result = [];
    for (let a = 0; a < score.cast.length; a++) {
      for (let b = a + 1; b < score.cast.length; b++) {
        let previous = null;
        for (let i = 0; i < Math.max(1, forms.length - 1); i++) {
          const from = forms[i], to = forms[i + 1] || from;
          const part = windowOnLeg(from, to, a, b, score.spacing);
          if (!part) {
            previous = null;
            continue;
          }
          const atJoin = Math.hypot(from.marks[a][0] - from.marks[b][0], from.marks[a][1] - from.marks[b][1]);
          if (previous && previous.end === from.count && atJoin < score.spacing) {
            previous.end = part.end;
            if (part.distance < previous.distance) {
              previous.count = part.count;
              previous.distance = part.distance;
            }
          } else {
            previous = {a, b, ...part};
            result.push(previous);
          }
        }
      }
    }
    return result.sort((left, right) => left.count - right.count || left.a - right.a || left.b - right.b);
  }

  return {passes};
})();

if (typeof module !== "undefined" && module.exports) module.exports = CrosscountSpacing;
