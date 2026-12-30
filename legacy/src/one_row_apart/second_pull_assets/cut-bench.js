"use strict";

function openCutBench({picture, setView, download}) {
  const el = id => document.getElementById(id);
  const art = el("cut-art"), ctx = art.getContext("2d"), pen = sheetDrawingPen(ctx);
  const face = el("cut-face"), mm = PullCuts.mm;
  let sheet, ticket, origin, index;

  function hatch({x, y, width, height}) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.fillStyle = "#77766c30";
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = "#747569";
    for (let u = x - height; u < x + width; u += 5) pen.path([[u, y + height], [u + height, y]], {width: 0.45});
    ctx.restore();
  }

  function drawStep(step) {
    const {piece} = step, pad = 22;
    const scale = Math.min((art.width - pad * 2) / piece.width, (art.height - pad * 2) / piece.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, art.width, art.height);
    ctx.setTransform(scale, 0, 0, scale, (art.width - piece.width * scale) / 2 - piece.x * scale,
      (art.height - piece.height * scale) / 2 - piece.y * scale);
    ctx.save();
    ctx.beginPath();
    ctx.rect(piece.x, piece.y, piece.width, piece.height);
    ctx.clip();
    const tones = sheet.fronts[0].run.tones.map(PullRecipe.hex);
    ctx.fillStyle = tones[0];
    ctx.fillRect(piece.x, piece.y, piece.width, piece.height);
    ctx.fillStyle = ctx.strokeStyle = ticket.face === "back" ? tones[sheet.pass.ink] : tones[3];
    for (const card of ticket.cards) {
      const front = sheet.fronts[card.frontIndex];
      if (ticket.face === "front") ctx.drawImage(picture(front.run), card.x, card.y, card.width, card.height);
      else PullBacks.draw(pen, card, PullSheet.backFor(front));
    }
    PullSheet.marks(pen, {slots: ticket.cards, gutter: ticket.gutter});
    for (const card of ticket.cards) {
      ctx.fillStyle = "#233c3a";
      ctx.fillRect(card.x + 2, card.y + 2, 10, 10);
      ctx.fillStyle = "white";
      ctx.font = "bold 7px sans-serif";
      ctx.fillText(card.pile, card.x + 4.5, card.y + 9.5);
    }
    if (step.waste) hatch(step.waste);
    ctx.restore();
    ctx.lineWidth = 0.4;
    ctx.strokeStyle = "#676b61";
    ctx.strokeRect(piece.x, piece.y, piece.width, piece.height);
    ctx.strokeStyle = "#006961";
    pen.path(step.fence, {width: 2.8});
    ctx.strokeStyle = "#fffdf6";
    pen.path(step.blade, {width: 2.4});
    ctx.strokeStyle = "#a5311d";
    ctx.setLineDash([4, 1.5]);
    pen.path(step.blade, {width: 1.5});
    ctx.setLineDash([]);
    art.setAttribute("aria-label", step.title + " on a " + mm(piece.width) + " by " + mm(piece.height) +
      " mm piece. " + step.reference + " at the gauge, blade " + mm(step.gauge) + " mm away.");
  }

  function drawPiles() {
    el("cut-piles").replaceChildren(...ticket.cards.map(card => {
      const front = sheet.fronts[card.frontIndex];
      const figure = document.createElement("figure"), image = document.createElement("canvas");
      image.width = 300;
      image.height = 200;
      image.getContext("2d").drawImage(picture(front.run), 0, 0, image.width, image.height);
      image.setAttribute("aria-hidden", "true");
      const caption = document.createElement("figcaption"), name = document.createElement("strong");
      name.textContent = "Pile " + card.pile + " · " + card.title;
      caption.append(name, document.createTextNode("Back credit · " + card.credit));
      figure.append(image, caption);
      return figure;
    }));
  }

  function show() {
    const step = ticket.steps[index], count = ticket.steps.length;
    el("cut-working").hidden = !step;
    el("cut-piles").hidden = Boolean(step);
    el("cut-position").textContent = step ? "Cut " + (index + 1) + " of " + count : count + " cuts complete";
    el("cut-operation").textContent = step?.title || "Two finished piles";
    el("cut-gauge").hidden = !step;
    el("cut-gauge").textContent = step ? "Set " + mm(step.gauge) + " mm · " + step.reference + " against the gauge." : "";
    el("cut-outcome").textContent = step ? step.notes.join(" ") : "Check one card from each pile. Both should measure 150 × 100 mm.";
    if (step) drawStep(step);
    else drawPiles();
    face.disabled = index > 0;
    el("cut-corner-fields").disabled = index > 0;
    el("previous-cut").disabled = index === 0;
    el("next-cut").textContent = step ? "Mark cut done" : "Start another stack";
    Array.from(el("cut-order").children).forEach((item, i) => {
      if (i === index) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
      item.classList.toggle("done", i < index);
    });
  }

  function prepare(pair, side, measured) {
    const next = PullCuts.plan(pair, side, measured);
    sheet = pair;
    ticket = next;
    face.value = side;
    index = 0;
    el("cut-message").textContent = "";
    el("cut-left").value = mm(ticket.frontTrim.x);
    el("cut-top").value = mm(ticket.frontTrim.y);
    el("cut-corner-message").textContent = (ticket.measured ? "Measured front trim" : "Layout front trim") +
      " · " + mm(ticket.frontTrim.x) + " mm from left and " + mm(ticket.frontTrim.y) + " mm from top.";
    el("cut-layout").textContent = ticket.paper.name + " · " + ticket.turn + "-edge turn · " + mm(ticket.gutter) + " mm gutter";
    el("cut-order").replaceChildren(...ticket.steps.map(step => {
      const item = document.createElement("li"), gauge = document.createElement("b");
      gauge.textContent = mm(step.gauge) + " mm";
      item.append(document.createTextNode(step.title), gauge);
      return item;
    }));
    el("cut-pair").replaceChildren(...ticket.cards.map((card, i) => {
      const item = document.createElement("li");
      item.textContent = (i ? "Bottom" : "Top") + " · Pile " + card.pile + " · " + card.title;
      return item;
    }));
    show();
  }

  function open(pair, parent, side) {
    prepare(pair, side);
    origin = parent;
    el("cut-calibration").open = false;
    el("leave-cut").textContent = origin === "run" ? "Return to press run" : "Return to press sheet";
    setView("cut");
    el("cut-title").focus();
  }

  face.onchange = () => {
    try { prepare(sheet, face.value, ticket.measured ? ticket.frontTrim : undefined); }
    catch (error) {
      face.value = ticket.face;
      el("cut-message").textContent = error.message;
    }
  };
  el("cut-calibrate").onsubmit = event => {
    event.preventDefault();
    try { prepare(sheet, face.value, {x: el("cut-left").valueAsNumber, y: el("cut-top").valueAsNumber}); }
    catch (error) { el("cut-corner-message").textContent = error.message; }
  };
  el("cut-use-layout").onclick = () => prepare(sheet, face.value);
  el("previous-cut").onclick = () => { index--; show(); };
  el("next-cut").onclick = () => { index = index < ticket.steps.length ? index + 1 : 0; show(); };
  el("leave-cut").onclick = () => {
    setView(origin);
    el(origin === "run" ? "cut-run" : "cut-sheet").focus();
  };
  el("download-cut").onclick = () => {
    const name = ticket.cards.map(card => card.title).join(" and ");
    download(new Blob([PullCuts.pdf(ticket)], {type: "application/pdf"}), name, "-" + ticket.face + "-cuts.pdf");
    el("cut-message").textContent = "Downloaded all six cuts with " + (ticket.face === "back" ? "backs" : "fronts") + " up.";
  };
  return {open, get origin() { return origin; }};
}
