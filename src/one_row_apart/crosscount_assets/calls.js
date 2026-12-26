"use strict";

const CrosscountCalls = (() => {
  const {format} = typeof module !== "undefined" && module.exports ? require("./score.js") : Crosscount;

  function escape(text) {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
               .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  }

  function walk(dx, dy, counts) {
    const directions = [];
    if (dx) directions.push(`${format(Math.abs(dx))} m toward the ${dx > 0 ? "right" : "left"} tape`);
    if (dy) directions.push(`${format(Math.abs(dy))} m toward the ${dy > 0 ? "back" : "front"} tape`);
    const beats = `${counts} ${counts === 1 ? "count" : "counts"}`;
    if (!directions.length) return `Hold this mark for ${beats}.`;
    return `Over ${beats}, travel ${directions.join(" and ")}.`;
  }

  function track(score, dancer) {
    if (!Number.isInteger(dancer) || dancer < 0 || dancer >= score.cast.length) throw new Error("Choose a dancer.");
    return score.formations.map((form, i) => {
      const [x, y] = form.marks[dancer];
      const previous = i ? score.formations[i - 1] : form;
      const [fromX, fromY] = previous.marks[dancer];
      return {count: form.count, name: form.name, x, y, fromX, fromY,
        instruction: i ? walk(x - fromX, y - fromY, form.count - previous.count) : "Take this mark before the first count."};
    });
  }

  function miniature(score, call) {
    const left = x => format(100 * x / score.width, 5) + "%";
    const bottom = y => format(100 * y / score.depth, 5) + "%";
    const dx = call.x - call.fromX, dy = call.y - call.fromY;
    const angle = -Math.atan2(dy, dx) * 180 / Math.PI;
    const start = `left:${left(call.fromX)};bottom:${bottom(call.fromY)}`;
    return `<div class="map-box" aria-hidden="true"><div class="map" style="width:min(100%, ${160 * score.width / score.depth}px);aspect-ratio:${score.width}/${score.depth}">
      <i class="line" style="${start};width:${left(Math.hypot(dx, dy))};transform:rotate(${angle}deg)"></i>
      <i class="origin" style="${start}"></i><i class="dot" style="left:${left(call.x)};bottom:${bottom(call.y)}"></i>
      </div><small>Front tape · audience</small></div>`;
  }

  const styles = `
    * { box-sizing:border-box } body { margin:0 auto; max-width:38rem; padding:1.2rem; background:#f7f5f0; color:#262334;
      font:1rem/1.45 system-ui,sans-serif; overflow-wrap:anywhere } header { border-top:6px solid #414039; padding-top:1rem }
    h1,h2,p { margin:0 0 .4rem } h1 { font-size:2.3rem; line-height:1.1 } h2 { line-height:1.15 }
    .source,.count,small { font:.8rem/1.4 ui-monospace,monospace } .source { margin-bottom:.55rem }
    .orientation { color:#514e5a } article { border:1px solid #cec9c1; border-radius:6px; background:white;
      padding:1rem; margin:1rem 0; break-inside:avoid } .count { display:block; margin-bottom:.4rem; color:#715044 }
    .mark { font-weight:650; margin-top:.6rem } .map-box { display:grid; justify-items:center; margin:1rem 0 .7rem; gap:.35rem }
    .map { position:relative; border:1px solid #928a8c; border-bottom:3px solid #302d3a; background-color:#f5f2ec;
      background-image:linear-gradient(90deg,transparent 49.6%,#cdc9c2 50%,transparent 50.4%) }
    .line,.dot,.origin { position:absolute } .line { height:0; border-top:2px dashed #5b5770; transform-origin:0 50% }
    .dot,.origin { width:12px; height:12px; border-radius:50%; transform:translate(-50%,50%); border:2px solid #302d3a }
    .dot { background:#302d3a } .origin { background:white } nav { display:flex; gap:.5rem; flex-wrap:wrap; align-items:center }
    button { background:white; color:inherit; font:inherit; border:1px solid #837c87; border-radius:5px; padding:.55rem .8rem }
    button:disabled { opacity:.45 } button:focus-visible { outline:3px solid #316c71 } [hidden] { display:none }
    .walking article:not(.current) { display:none } #progress { margin-left:auto; font: .85rem ui-monospace,monospace }
    @media print { body { max-width:none; padding:0; background:white; font-size:10pt } header { border-top-width:2px }
      nav { display:none } main { display:block; columns:2; column-gap:1rem }
      article,.walking article:not(.current) { display:inline-block; width:100%; margin:.4rem 0; padding:.7rem }
      .map-box { margin:.5rem 0 } .map { max-width:70% } .dot { print-color-adjust:exact } }
  `;

  function card(score, dancer) {
    const calls = track(score, dancer);
    const who = escape(score.cast[dancer]), title = escape(score.title);
    const articles = calls.map(call => `<article>
      <span class="count">Count ${call.count}</span><h2>${escape(call.name)}</h2>${miniature(score, call)}
      <p class="mark">${format(call.x)} m from left · ${format(call.y)} m from front</p><p>${call.instruction}</p>
    </article>`).join("\n");
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${who} · ${title} · Crosscount</title><style>${styles}</style></head><body>
      <header><p class="source">Crosscount / Dancer's call card</p><h1>${who}</h1><p>${title} · ${score.tempo} counts/min</p>
      <p class="orientation">${score.width} × ${score.depth} m floor. Read left and right from the audience, facing the stage.
      Walk from the open dot to the filled dot, arriving on the count shown.</p></header>
      <main>${articles}</main><nav aria-label="Walk the calls" hidden><button id="back">Previous call</button><button id="next">Next call</button>
      <button id="print">Print all calls</button><span id="progress" role="status"></span></nav>
      <script>
      const calls = [...document.querySelectorAll("article")];
      const back = document.getElementById("back"), next = document.getElementById("next");
      let index = 0;
      function show(i) {
        index = Math.min(calls.length - 1, Math.max(0, i));
        calls.forEach((call, n) => call.classList.toggle("current", n === index));
        back.disabled = index === 0;
        next.disabled = index === calls.length - 1;
        document.getElementById("progress").textContent = "Call " + (index + 1) + " of " + calls.length;
      }
      back.onclick = () => show(index - 1);
      next.onclick = () => show(index + 1);
      document.getElementById("print").onclick = () => window.print();
      document.addEventListener("keydown", event => {
        if (event.key === "ArrowRight") show(index + 1);
        if (event.key === "ArrowLeft") show(index - 1);
      });
      show(0);
      document.querySelector("nav").hidden = false;
      document.body.classList.add("walking");
      </script></body></html>
`;
  }

  return {track, card};
})();

if (typeof module !== "undefined" && module.exports) module.exports = CrosscountCalls;
