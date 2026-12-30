"use strict";

const Slip = (() => {
  function esc(text) {
    return String(text).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  }

  function stationName(clinic, id) {
    return clinic.stations.find(station => station.id === id)?.name || "Front desk";
  }

  const STATUS = {waiting:"Waiting", bench:"At bench", fixed:"Fixed", parts:"Needs part", advice:"Advice given", ended:"Could not fix"};
  function render(item, clinic) {
    const status = STATUS[item.status] || item.status;
    const station = stationName(clinic, item.station);
    const note = item.note ? `<p class="note"><span>Note</span>${esc(item.note)}</p>` : "";
    const fixer = item.fixer ? `<p><span>Fixer</span>${esc(item.fixer)}</p>` : "";
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(item.id)} · ${esc(clinic.name)}</title>
<style>
  :root { --ink:#1f2a24; --paper:#fffdfa; --line:#cfc7b8; --soft:#6a6a5f; --mint:#e8f2ea; }
  body { margin:0; background:#f3efe7; color:var(--ink); font:16px/1.4 "Iowan Old Style","Palatino",serif; padding:20px; }
  .slip { max-width:680px; margin:0 auto; background:var(--paper); border:1px solid var(--line); padding:24px; box-shadow:0 8px 24px rgba(0,0,0,.06); }
  .head { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; border-bottom:2px solid var(--ink); padding-bottom:12px; margin-bottom:16px; }
  .eyebrow { margin:0; font:12px/1.2 ui-monospace,monospace; letter-spacing:.08em; text-transform:uppercase; color:var(--soft); }
  h1 { margin:4px 0 0; font-size:32px; line-height:1; }
  .ticket { font:700 28px/1 ui-monospace,monospace; background:var(--mint); border:1px solid #b9d2c0; padding:10px 12px; border-radius:6px; }
  .meta { margin:0 0 16px; color:var(--soft); }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:10px 18px; margin:0; }
  p { margin:0; }
  span { display:block; font:11px/1.2 ui-monospace,monospace; letter-spacing:.05em; text-transform:uppercase; color:var(--soft); margin-bottom:3px; }
  .problem, .note { margin-top:14px; padding-top:12px; border-top:1px dashed var(--line); }
  .status { display:inline-block; margin-top:14px; padding:6px 10px; border:1px solid #8aa893; border-radius:999px; font:13px/1 ui-monospace,monospace; }
  .foot { margin-top:18px; color:var(--soft); font-size:14px; }
  @media print { body { background:white; padding:0; } .slip { box-shadow:none; border:1px solid #999; } }
</style>
</head>
<body>
  <main class="slip">
    <div class="head">
      <div>
        <p class="eyebrow">Repair café item slip</p>
        <h1>${esc(item.item)}</h1>
      </div>
      <div class="ticket">${esc(item.id)}</div>
    </div>
    <p class="meta">${esc(clinic.name)} · ${esc(clinic.date)}</p>
    <div class="grid">
      <p><span>Owner</span>${esc(item.owner)}</p>
      <p><span>Bench</span>${esc(station)}</p>
      ${fixer}
      <p><span>Checked in by</span>${esc(item.checked || "front desk")}</p>
    </div>
    <p class="problem"><span>Problem</span>${esc(item.issue)}</p>
    ${note}
    <p class="status">${esc(status)}</p>
    <p class="foot">Keep this slip with the item. The board keeps the live status.</p>
  </main>
</body>
</html>`;
  }

  return {render, stationName};
})();

if (typeof module !== "undefined") module.exports = Slip;
