"use strict";

function openScanLoupe(prefix, points, mark, outlineCrosses = false) {
  const overview = document.getElementById(prefix + "-overview");
  const loupe = document.getElementById(prefix + "-loupe");
  const zoomControl = document.getElementById(prefix + "-zoom");
  const thumbnail = document.createElement("canvas");
  let sheet, width, height, aim;

  function draw() {
    if (!sheet) return;
    const zoom = Number(zoomControl.value);
    const w = loupe.width / zoom, h = loupe.height / zoom;
    const left = aim[0] - w / 2, top = aim[1] - h / 2;
    const small = overview.getContext("2d");
    small.drawImage(thumbnail, 0, 0);
    const scaleX = overview.width / width, scaleY = overview.height / height;
    const marked = points();
    for (const [stroke, width] of [["#fff", 5], ["#233c3a", 2]]) {
      small.strokeStyle = stroke;
      small.lineWidth = width;
      small.strokeRect(left * scaleX, top * scaleY, w * scaleX, h * scaleY);
      if (outlineCrosses) {
        small.beginPath();
        for (const [x, y] of marked) {
          small.moveTo(x * scaleX + 6, y * scaleY);
          small.arc(x * scaleX, y * scaleY, 6, 0, 2 * Math.PI);
        }
        small.stroke();
      }
    }
    const pen = loupe.getContext("2d");
    pen.fillStyle = "#deded3";
    pen.fillRect(0, 0, loupe.width, loupe.height);
    pen.imageSmoothingEnabled = false;
    pen.drawImage(sheet, left, top, w, h, 0, 0, loupe.width, loupe.height);
    pen.beginPath();
    for (const [x, y] of marked) {
      const u = (x - left) * zoom, v = (y - top) * zoom;
      pen.moveTo(u + 7, v);
      pen.arc(u, v, 7, 0, 2 * Math.PI);
    }
    // Leave the intersection clear so the printed mark is visible under the sight.
    const cx = loupe.width / 2, cy = loupe.height / 2;
    for (const sign of [-1, 1]) {
      pen.moveTo(cx + sign * 12, cy);
      pen.lineTo(cx + sign * 22, cy);
      pen.moveTo(cx, cy + sign * 12);
      pen.lineTo(cx, cy + sign * 22);
    }
    pen.lineWidth = 3;
    pen.strokeStyle = "#fff";
    pen.stroke();
    pen.lineWidth = 1;
    pen.strokeStyle = "#203330";
    pen.stroke();
  }

  function load(image) {
    sheet = image;
    width = sheet.naturalWidth || sheet.width;
    height = sheet.naturalHeight || sheet.height;
    const scale = Math.min(1, 800 / Math.max(width, height));
    overview.width = thumbnail.width = Math.max(1, Math.round(width * scale));
    overview.height = thumbnail.height = Math.max(1, Math.round(height * scale));
    const pen = thumbnail.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, thumbnail.width, thumbnail.height);
    pen.drawImage(sheet, 0, 0, thumbnail.width, thumbnail.height);
    aim = [width / 2, height / 2];
    draw();
  }

  function inside(x, y) {
    return [Math.max(0, Math.min(width - 1, x)), Math.max(0, Math.min(height - 1, y))];
  }
  function location(canvas, event) {
    const box = canvas.getBoundingClientRect();
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
  }
  overview.onclick = event => {
    const [x, y] = location(overview, event);
    aim = inside(x * width, y * height);
    draw();
  };
  loupe.onclick = event => {
    const [x, y] = location(loupe, event);
    const zoom = Number(zoomControl.value);
    mark(...inside(aim[0] + (x - 0.5) * loupe.width / zoom, aim[1] + (y - 0.5) * loupe.height / zoom));
  };
  loupe.onkeydown = event => {
    const arrows = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    if (event.key === "Enter") mark(...aim);
    else if (arrows[event.key]) {
      const [dx, dy] = arrows[event.key];
      const step = event.shiftKey ? 20 : 1;
      aim = inside(aim[0] + dx * step, aim[1] + dy * step);
      draw();
    } else return;
    event.preventDefault();
  };
  zoomControl.onchange = draw;

  function readPatch(x, y) {
    // Read the native scan before the sight, zoom and preview scaling are drawn.
    const left = Math.max(0, Math.floor(x) - 2), top = Math.max(0, Math.floor(y) - 2);
    const crop = document.createElement("canvas");
    crop.width = Math.min(width, Math.floor(x) + 3) - left;
    crop.height = Math.min(height, Math.floor(y) + 3) - top;
    const ctx = crop.getContext("2d");
    ctx.drawImage(sheet, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return ctx.getImageData(0, 0, crop.width, crop.height).data;
  }

  return {load, readPatch, markCentre() { mark(...aim); }, clear() { sheet = null; },
    sight(label, point) {
      if (point) aim = inside(...point);
      loupe.setAttribute("aria-label", label);
      draw();
    }};
}
