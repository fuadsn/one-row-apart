"use strict";

(() => {
  const R = StillturnReel;
  const el = id => document.getElementById(id);
  const stage = el("stage").getContext("2d");
  const video = el("feed");
  const strip = el("strip");
  const images = new WeakMap();
  let film = StillturnStarter.film();
  let saved = film;
  let selected = 0;
  let previous = null;
  let stripFrames = null;
  let busy = false;
  let playing = false;
  let playStart = 0;
  let shown = -1;
  let animation = 0;
  let camera = "off";
  let stream = null;
  let cameraRequest = 0;

  function notice(message = "", error = false) {
    el("notice").textContent = message;
    el("notice").classList.toggle("error", error);
  }

  function canvas(width = R.WIDTH, height = R.HEIGHT) {
    const element = document.createElement("canvas");
    element.width = width;
    element.height = height;
    return element;
  }

  function picture(shot) {
    if (!images.has(shot.pixels)) {
      const image = canvas();
      const data = new Uint8ClampedArray(shot.pixels.buffer, shot.pixels.byteOffset, shot.pixels.byteLength);
      image.getContext("2d").putImageData(new ImageData(data, R.WIDTH, R.HEIGHT), 0, 0);
      images.set(shot.pixels, image);
    }
    return images.get(shot.pixels);
  }

  function fitImage(ctx, source) {
    const rect = R.fit(source.videoWidth || source.width, source.videoHeight || source.height);
    ctx.fillStyle = "#192524";
    ctx.fillRect(0, 0, R.WIDTH, R.HEIGHT);
    ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h);
  }

  function photograph(source) {
    // Capture from the source, so a monitor overlay can never enter the film.
    const ctx = canvas().getContext("2d", {willReadFrequently: true});
    fitImage(ctx, source);
    return R.frame(ctx.getImageData(0, 0, R.WIDTH, R.HEIGHT).data);
  }

  function ghost(shot) {
    if (!shot || !el("onion").checked) return;
    stage.save();
    stage.globalAlpha = 0.35;
    stage.drawImage(picture(shot), 0, 0);
    stage.restore();
  }

  function paint(index) {
    if (camera === "live" && video.videoWidth) {
      fitImage(stage, video);
      ghost(film.frames.at(-1));
    } else if (film.frames[index]) {
      stage.clearRect(0, 0, R.WIDTH, R.HEIGHT);
      stage.drawImage(picture(film.frames[index]), 0, 0);
      if (!playing) ghost(film.frames[index - 1]);
    } else {
      stage.fillStyle = "#192524";
      stage.fillRect(0, 0, R.WIDTH, R.HEIGHT);
    }
  }

  function count(index) {
    if (camera === "live") return `Next frame ${film.frames.length + 1}`;
    if (index < 0) return "No frames yet";
    return `Frame ${String(index + 1).padStart(2, "0")} / ${String(film.frames.length).padStart(2, "0")}`;
  }

  function buildStrip() {
    if (stripFrames === film.frames) return;
    const fragment = document.createDocumentFragment();
    film.frames.forEach((shot, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "thumb";
      button.dataset.frame = i;
      button.setAttribute("aria-label", `Frame ${i + 1}, ${shot.hold} ${shot.hold === 1 ? "tick" : "ticks"}`);
      const thumbnail = canvas(120, 80);
      thumbnail.getContext("2d").drawImage(picture(shot), 0, 0, 120, 80);
      const caption = document.createElement("span");
      caption.textContent = String(i + 1).padStart(2, "0");
      const hold = document.createElement("small");
      hold.textContent = `×${shot.hold}`;
      caption.append(hold);
      button.append(thumbnail, caption);
      fragment.append(button);
    });
    strip.replaceChildren(fragment);
    stripFrames = film.frames;
  }

  function render() {
    const length = film.frames.length;
    const ticks = R.ticks(film);
    const editing = !busy && !playing && camera === "off";
    const hasFrame = selected >= 0;
    el("title").value = film.title;
    el("fps").value = film.fps;
    el("hold").value = hasFrame ? film.frames[selected].hold : "";
    const duration = (ticks / film.fps).toFixed(2);
    el("stats").textContent = `${length} ${length === 1 ? "frame" : "frames"} · ${ticks} ${ticks === 1 ? "tick" : "ticks"} · ${duration} s`;
    el("mode").textContent = playing ? "Screening" : camera === "live" ? "Live camera" : "Frame viewer";
    el("play-label").textContent = playing ? "Stop loop" : "Play loop";
    el("play-symbol").textContent = playing ? "■" : "▶";
    el("camera").textContent = {off: "Start camera", starting: "Cancel camera", live: "Stop camera"}[camera];
    el("new").disabled = el("open").disabled = busy;
    el("save").disabled = busy || !length;
    el("photos").disabled = busy || length >= R.MAX_FRAMES;
    el("camera").disabled = busy || (length >= R.MAX_FRAMES && camera === "off");
    el("shutter").hidden = camera !== "live";
    el("shutter").disabled = camera !== "live" || length >= R.MAX_FRAMES;
    el("play").disabled = busy || !length;
    el("empty").hidden = length > 0 || camera === "live";
    el("title").disabled = el("fps").disabled = !editing;
    el("earlier").disabled = !editing || selected <= 0;
    el("later").disabled = !editing || !hasFrame || selected >= length - 1;
    el("hold").disabled = el("remove").disabled = !editing || !hasFrame;
    el("undo").disabled = !editing || previous === null;
    el("onion").disabled = busy || playing;
    buildStrip();
    Array.from(strip.children).forEach((button, i) => {
      button.disabled = busy;
      button.setAttribute("aria-pressed", String(i === selected));
      button.classList.toggle("is-playing", playing && i === shown);
    });
    const index = playing ? shown : selected;
    el("counter").textContent = count(index);
    paint(index);
  }

  function revealSelected() {
    const item = strip.children[selected];
    if (!item) return;
    const left = item.offsetLeft - strip.scrollLeft;
    if (left < 4) strip.scrollLeft += left - 4;
    else if (left + item.offsetWidth + 4 > strip.clientWidth) {
      strip.scrollLeft += left + item.offsetWidth + 4 - strip.clientWidth;
    }
  }

  function commit(next, index = selected) {
    previous = {film, selected};
    film = next;
    selected = index;
    notice();
    render();
    revealSelected();
  }

  function stopMotion() {
    cancelAnimationFrame(animation);
    playing = false;
    cameraRequest++;
    camera = "off";
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    video.pause();
    video.srcObject = null;
  }

  function advance(now) {
    if (playing) {
      const index = R.frameAtTick(film, (now - playStart) * film.fps / 1000);
      if (index !== shown) {
        strip.children[shown]?.classList.remove("is-playing");
        strip.children[index].classList.add("is-playing");
        shown = index;
        el("counter").textContent = count(index);
        paint(index);
      }
    } else if (camera === "live") {
      paint(selected);
    } else {
      return;
    }
    animation = requestAnimationFrame(advance);
  }

  el("play").onclick = () => {
    const start = !playing;
    stopMotion();
    if (start) {
      playing = true;
      shown = 0;
      playStart = performance.now();
      animation = requestAnimationFrame(advance);
    }
    render();
  };

  el("camera").onclick = async () => {
    const start = camera === "off";
    stopMotion();
    if (!start) { render(); notice(); return; }
    const request = cameraRequest;
    camera = "starting";
    render();
    notice("Waiting for the camera…");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error();
      const incoming = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: {ideal: "environment"}, width: {ideal: R.WIDTH}, height: {ideal: R.HEIGHT}},
        audio: false
      });
      if (request !== cameraRequest) {
        incoming.getTracks().forEach(track => track.stop());
        return;
      }
      stream = incoming;
      stream.getVideoTracks()[0].addEventListener("ended", () => {
        if (request === cameraRequest) { stopMotion(); render(); notice("The camera disconnected."); }
      });
      video.srcObject = stream;
      await video.play();
      if (request !== cameraRequest) return;
      camera = "live";
      notice("Move the set, then take a frame.");
      render();
      animation = requestAnimationFrame(advance);
    } catch {
      if (request !== cameraRequest) return;
      stopMotion();
      render();
      notice("The camera could not start. Allow camera access or choose Add photos.", true);
    }
  };

  el("shutter").onclick = () => {
    try {
      const next = R.append(film, [photograph(video)]);
      if (next.frames.length === R.MAX_FRAMES) stopMotion();
      commit(next, next.frames.length - 1);
      notice(`Took frame ${selected + 1}.`);
    } catch (error) { notice(error.message, true); }
  };
  el("onion").onchange = () => paint(selected);
  strip.onclick = event => {
    const button = event.target.closest("button[data-frame]");
    if (!button || busy) return;
    stopMotion();
    selected = Number(button.dataset.frame);
    render();
    notice();
  };

  function edit(action) {
    try { action(); }
    catch (error) { render(); notice(error.message, true); }
  }
  el("title").onchange = () => edit(() => {
    const {title} = R.create(el("title").value, film.fps);
    if (title !== film.title) commit({...film, title});
    else render();
  });
  el("fps").onchange = () => edit(() => {
    const {fps} = R.create(film.title, el("fps").valueAsNumber);
    if (fps !== film.fps) commit({...film, fps});
  });
  el("hold").onchange = () => edit(() => commit(R.expose(film, selected, el("hold").valueAsNumber)));
  el("earlier").onclick = () => commit(R.move(film, selected, selected - 1), selected - 1);
  el("later").onclick = () => commit(R.move(film, selected, selected + 1), selected + 1);
  el("remove").onclick = () => {
    const next = R.remove(film, selected);
    commit(next, Math.min(selected, next.frames.length - 1));
  };
  el("undo").onclick = () => {
    ({film, selected} = previous);
    previous = null;
    render();
    revealSelected();
    notice("Undid the last edit.");
  };

  async function work(message, action) {
    if (busy) return;
    stopMotion();
    busy = true;
    render();
    notice(message);
    try { await action(); }
    catch (error) { notice(error.message, true); }
    finally { busy = false; render(); }
  }

  function replace(next) {
    if (film !== saved && !window.confirm("Replace this film and discard its unsaved edits?")) return false;
    stopMotion();
    film = saved = next;
    previous = null;
    selected = film.frames.length ? 0 : -1;
    el("onion").checked = false;
    render();
    strip.scrollLeft = 0;
    return true;
  }

  el("new").onclick = () => {
    if (replace(R.create())) notice("Ready for your first pose.");
  };
  el("photos").onclick = () => el("photo-file").click();
  el("photo-file").onchange = event => {
    const files = Array.from(event.target.files);
    event.target.value = "";
    if (!files.length) return;
    work("Adding photos…", async () => {
      R.spaceFor(film, files.length);
      const shots = [];
      for (const file of files) {
        if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name} exceeds the 20 MiB photo limit.`);
        let bitmap;
        try {
          bitmap = await createImageBitmap(file);
          shots.push(photograph(bitmap));
        } catch {
          throw new Error(`Could not read ${file.name}. Choose a JPEG, PNG or WebP photo.`);
        } finally { bitmap?.close(); }
      }
      const next = R.append(film, shots);
      commit(next, next.frames.length - 1);
      notice(`Added ${shots.length} ${shots.length === 1 ? "photo" : "photos"}.`);
    });
  };

  el("save").onclick = () => work("Developing the film…", async () => {
    const bytes = await StillturnPNG.encode(film);
    const url = URL.createObjectURL(new Blob([bytes], {type: "image/png"}));
    const link = document.createElement("a");
    const name = film.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
    link.download = (name || "stillturn") + ".png";
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    saved = film;
    notice(`Downloaded ${link.download}. Open it to screen or edit the film.`);
  });
  el("open").onclick = () => el("film-file").click();
  el("film-file").onchange = event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    work("Opening film…", async () => {
      if (file.size > StillturnPNG.FILE_LIMIT) throw new Error("Choose a film of at most 64 MiB.");
      const next = await StillturnPNG.decode(new Uint8Array(await file.arrayBuffer()));
      notice(replace(next) ? `Opened ${next.title}.` : "Kept the current film.");
    });
  };

  function leaveSet() {
    if (!playing && camera === "off") return;
    stopMotion();
    render();
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) leaveSet(); });
  window.addEventListener("pagehide", leaveSet);
  window.addEventListener("beforeunload", event => {
    if (film !== saved) { event.preventDefault(); event.returnValue = true; }
  });
  render();
})();
