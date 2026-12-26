"use strict";

const Crosscount = (() => {
  const FORMAT = "crosscount-score";
  const MAX_COUNT = 256;

  function number(value, low, high, label, whole = false) {
    if (!Number.isFinite(value) || value < low || value > high || (whole && !Number.isInteger(value))) {
      throw new Error(`${label} must be ${whole ? "a whole number " : ""}between ${low} and ${high}.`);
    }
    return value;
  }

  function name(value, label, limit) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > limit) {
      throw new Error(`Give ${label} a name of 1 to ${limit} characters.`);
    }
    return value.trim();
  }

  function lineUp(names) {
    if (!Array.isArray(names) || names.length < 1 || names.length > 16) {
      throw new Error("Enter one to sixteen dancers, one name per line.");
    }
    const cast = names.map(value => name(value, "each dancer", 40));
    if (new Set(cast.map(value => value.toLowerCase())).size !== cast.length) {
      throw new Error("Give each dancer a distinct name.");
    }
    return cast;
  }

  function timing(tempo, spacing) {
    return {
      tempo: number(tempo, 30, 240, "Tempo", true),
      spacing: number(spacing, 0.25, 4, "Spacing target"),
    };
  }

  function point(score, x, y) {
    return [number(x, 0, score.width, "Distance from the left tape"),
            number(y, 0, score.depth, "Distance from the front tape")];
  }

  function read(raw) {
    if (!raw || raw.format !== FORMAT || raw.version !== 1) {
      throw new Error("Choose a version 1 Crosscount score.");
    }
    const score = {
      format: FORMAT, version: 1,
      title: name(raw.title, "the piece", 80),
      width: number(raw.width, 2, 32, "Floor width", true),
      depth: number(raw.depth, 2, 32, "Floor depth", true),
      ...timing(raw.tempo, raw.spacing),
      cast: lineUp(raw.cast),
    };
    if (!Array.isArray(raw.formations) || !raw.formations.length || raw.formations.length > MAX_COUNT + 1) {
      throw new Error("A score needs at least its opening formation, within 256 counts.");
    }
    let previous = -1;
    score.formations = raw.formations.map(form => {
      const count = number(form?.count, 0, MAX_COUNT, "Formation count", true);
      if ((previous === -1 && count !== 0) || count <= previous) {
        throw new Error("Formations must start at count 0 and follow in increasing order.");
      }
      previous = count;
      if (!Array.isArray(form.marks) || form.marks.length !== score.cast.length) {
        throw new Error(`Every dancer needs a mark at count ${count}.`);
      }
      const marks = form.marks.map(mark => {
        if (!Array.isArray(mark) || mark.length !== 2) throw new Error("A mark needs two floor coordinates.");
        return point(score, mark[0], mark[1]);
      });
      return {count, name: name(form.name, "the formation", 60), marks};
    });
    return score;
  }

  function create({title, width, depth, cast, tempo = 96, spacing = 1}) {
    const dancers = lineUp(cast);
    const columns = Math.min(dancers.length, Math.ceil(Math.sqrt(dancers.length * width / depth)));
    const rows = Math.ceil(dancers.length / columns);
    const places = dancers.map((_, i) => {
      const row = Math.floor(i / columns);
      const inRow = Math.min(columns, dancers.length - row * columns);
      return [Number((width * (i % columns + 1) / (inRow + 1)).toFixed(2)),
              Number((depth * (row + 1) / (rows + 1)).toFixed(2))];
    });
    return read({format: FORMAT, version: 1, title, width, depth, cast: dancers, tempo, spacing,
      formations: [{count: 0, name: "Places", marks: places}, {count: 8, name: "First eight", marks: places}]});
  }

  function sideDoor() {
    return read({format: FORMAT, version: 1, title: "Side Door", width: 10, depth: 6,
      tempo: 96, spacing: 1, cast: ["Nia", "Sol", "Kit", "Paz"],
      formations: [
        {count: 0, name: "Places", marks: [[2, 2], [8, 2], [2.5, 4.5], [7.5, 4.5]]},
        {count: 8, name: "Exchange", marks: [[8, 2], [2, 2], [3, 4.75], [7, 4.75]]},
        {count: 16, name: "Curtain line", marks: [[8, 3], [2, 3], [4, 3], [6, 3]]},
      ]});
  }

  // At a mark, show its outgoing path. At the curtain, both ends are the last mark.
  function legAt(score, count) {
    const forms = score.formations;
    const end = forms.findIndex(form => form.count > count);
    if (end < 0) return [forms.at(-1), forms.at(-1)];
    return [forms[Math.max(0, end - 1)], forms[end]];
  }

  function positionsAt(score, count) {
    const [from, to] = legAt(score, count);
    const t = from === to ? 0 : (count - from.count) / (to.count - from.count);
    return from.marks.map(([x, y], i) => [
      x + t * (to.marks[i][0] - x), y + t * (to.marks[i][1] - y),
    ]);
  }

  function setFormation(score, count, label) {
    number(count, 0, MAX_COUNT, "Formation count", true);
    const title = name(label, "the formation", 60);
    const forms = score.formations.slice();
    const index = forms.findIndex(form => form.count >= count);
    if (index >= 0 && forms[index].count === count) {
      forms[index] = {...forms[index], name: title};
    } else {
      forms.splice(index < 0 ? forms.length : index, 0, {count, name: title, marks: positionsAt(score, count)});
    }
    return {...score, formations: forms};
  }

  function removeFormation(score, count) {
    if (!count || !score.formations.some(form => form.count === count)) {
      throw new Error("Choose a formation after places to remove.");
    }
    return {...score, formations: score.formations.filter(form => form.count !== count)};
  }

  function place(score, count, dancer, x, y) {
    const index = score.formations.findIndex(form => form.count === count);
    if (index < 0) throw new Error("Add a formation on this count to place a mark.");
    number(dancer, 0, score.cast.length - 1, "Dancer index", true);
    const mark = point(score, x, y);
    const forms = score.formations.slice();
    const marks = forms[index].marks.slice();
    marks[dancer] = mark;
    forms[index] = {...forms[index], marks};
    return {...score, formations: forms};
  }

  function format(value, digits = 2) {
    return String(Number(value.toFixed(digits)));
  }

  return {read, create, sideDoor, legAt, positionsAt, setFormation, removeFormation, place, format};
})();

if (typeof module !== "undefined" && module.exports) module.exports = Crosscount;
