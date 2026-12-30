"use strict";

(() => {
  const el = id => document.getElementById(id);
  const source = el("source");
  const editor = el("script-editor");
  const booth = new Cueglass.Booth(CueScript.parse(source.value));
  const cueNumber = index => String(index + 1).padStart(2, "0");
  const cueRows = [];
  let audience = null;
  let takeCount = 0;
  let timer;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function buildOrder() {
    el("show-title").textContent = booth.show.title;
    const {scenes, cues} = booth.show;
    el("show-count").textContent = scenes.length + (scenes.length === 1 ? " scene" : " scenes") +
      " · " + cues.length + (cues.length === 1 ? " cue" : " cues");
    const fragment = document.createDocumentFragment();
    cueRows.length = 0;
    let list;
    for (const [index, cue] of cues.entries()) {
      if (index === 0 || cues[index - 1].scene !== cue.scene) {
        const heading = node("h4", "scene-heading", scenes[cue.scene]);
        heading.dir = "auto";
        list = node("ol", "scene-cues");
        list.start = index + 1;
        fragment.append(heading, list);
      }
      const row = node("button", "cue-row");
      const note = node("span", "", cue.trigger);
      note.dir = "auto";
      const flag = node("span", "cue-flag");
      row.append(node("span", "cue-index", cueNumber(index)), note, flag);
      row.addEventListener("click", () => { booth.arm(index); render(); });
      const item = node("li");
      item.append(row);
      list.append(item);
      cueRows.push({row, flag});
    }
    el("cue-list").replaceChildren(fragment);
    el("cue-list").scrollTop = 0;
  }

  function render() {
    const ready = booth.standby !== null;
    const number = ready ? cueNumber(booth.standby) : "";
    const cue = ready ? booth.show.cues[booth.standby] : null;
    const preview = Cueglass.captionFor(cue, booth.mode);
    el("standby-number").textContent = ready ? "Cue " + number : "End of script";
    el("standby-trigger").textContent = ready ? cue.trigger : "Choose a cue in the running order to call it again.";
    el("standby-first").textContent = preview.primary;
    el("standby-second").textContent = preview.secondary;
    el("go").disabled = !ready;
    el("go-label").textContent = ready ? "GO · Cue " + number : "GO";
    el("blackout").disabled = booth.live === null;
    el("black-label").textContent = booth.black && booth.live !== null ? "Restore" : "Blackout";
    const output = booth.output;
    el("monitor-first").textContent = output.primary;
    el("monitor-second").textContent = output.secondary;
    el("dark-mark").hidden = !booth.black;
    el("air-state").textContent = booth.black ? "Screen dark" : "On air · Cue " + cueNumber(booth.live);
    el("air-state").classList.toggle("on-air", !booth.black);
    audience?.show(output);
    for (const [index, {row, flag}] of cueRows.entries()) {
      const selected = index === booth.standby;
      const live = !booth.black && index === booth.live;
      row.setAttribute("aria-pressed", String(selected));
      row.classList.toggle("is-ready", selected);
      row.classList.toggle("is-live", live);
      flag.textContent = [live && "LIVE", selected && "STBY"].filter(Boolean).join(" / ");
    }
    el("edit-script").disabled = Boolean(booth.take);
    el("record-label").textContent = booth.take ? "Finish take" : "Start take";
    el("record").classList.toggle("recording", Boolean(booth.take));
  }

  function go() {
    booth.go();
    render();
  }

  function blackout() {
    booth.toggleBlack();
    render();
  }

  el("go").addEventListener("click", go);
  el("blackout").addEventListener("click", blackout);
  el("language").addEventListener("change", event => { booth.setMode(event.target.value); render(); });
  document.addEventListener("keydown", event => {
    if (editor.open || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
        event.target.isContentEditable || event.target.closest?.("input, select, textarea")) return;
    const key = event.key.toLowerCase();
    if (!["g", "b", "arrowup", "arrowdown"].includes(key)) return;
    event.preventDefault();
    if (event.repeat || event.isComposing) return;
    if (key === "g") go();
    else if (key === "b") blackout();
    else {
      booth.step(key === "arrowup" ? -1 : 1);
      render();
      if (booth.standby !== null) {
        cueRows[booth.standby].row.scrollIntoView({block: "nearest"});
      }
    }
  });

  function disconnected(screen) {
    if (audience?.screen !== screen) return;
    audience = null;
    el("open-screen").firstChild.textContent = "Open audience window ";
    el("screen-status").textContent = "Audience window closed. Open it again to show the current output.";
  }

  el("open-screen").addEventListener("click", () => {
    if (audience) {
      if (!audience.screen.closed) {
        audience.screen.focus();
        return;
      }
      disconnected(audience.screen);
    }
    audience = CueAudience.open(el("projection"), disconnected);
    if (!audience) {
      el("screen-status").textContent = "The browser blocked the audience window. Allow pop-ups for this page and open it again.";
      return;
    }
    audience.show(booth.output);
    el("open-screen").firstChild.textContent = "Focus audience window ";
    el("screen-status").textContent = "Audience window open. Move it to the projector, double-click for full screen, then return here to call.";
  });
  window.addEventListener("focus", () => {
    if (audience?.screen.closed) disconnected(audience.screen);
  });
  window.addEventListener("pagehide", () => {
    if (!audience) return;
    const {screen} = audience;
    disconnected(screen);
    screen.close();
  });

  function filename(title) {
    return title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 80).replace(/^-+|-+$/g, "") || "show";
  }

  function download(name, body, type) {
    const url = URL.createObjectURL(new Blob([body], {type}));
    const link = node("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function addTake(take) {
    const number = ++takeCount;
    const label = "Take " + number + " · " + take.title;
    const filenameVtt = filename(take.title) + "-take-" + String(number).padStart(2, "0") + ".vtt";
    const item = node("div", "take");
    const details = node("div");
    const n = take.captions.length;
    details.append(node("strong", "", label), node("p", "take-meta", Cueglass.timestamp(take.duration) +
      " · " + n + (n === 1 ? " caption" : " captions")));
    const save = node("button", "", "Download VTT");
    save.setAttribute("aria-label", "Download VTT for " + label);
    save.addEventListener("click", () => download(filenameVtt, Cueglass.webVTT(take), "text/vtt;charset=utf-8"));
    item.append(details, save);
    el("takes").prepend(item);
  }

  el("record").addEventListener("click", () => {
    if (booth.take) {
      const take = booth.finishTake();
      clearInterval(timer);
      el("take-clock").textContent = Cueglass.timestamp(take.duration).slice(0, -4);
      addTake(take);
      el("notice").textContent = "Screen dark. Download the finished take before closing the booth.";
    } else {
      booth.startTake();
      const tick = () => { el("take-clock").textContent = Cueglass.timestamp(booth.elapsed).slice(0, -4); };
      tick();
      timer = setInterval(tick, 250);
      el("notice").textContent = "Timing the audience output. Finish the take at the end of the performance.";
    }
    render();
  });

  el("edit-script").addEventListener("click", () => {
    el("script-message").textContent = "";
    editor.showModal();
  });
  el("apply-script").addEventListener("click", () => {
    try {
      const show = CueScript.parse(source.value);
      booth.load(show);
      buildOrder();
      render();
      editor.close();
      el("notice").textContent = show.title + " is ready. Cue 01 is on standby.";
    } catch (error) {
      el("script-message").textContent = error.message;
    }
  });
  el("save-script").addEventListener("click", () => {
    try {
      const show = CueScript.parse(source.value);
      download(filename(show.title) + ".cue.txt", source.value, "text/plain;charset=utf-8");
      el("script-message").textContent = "Script ready to take to another booth.";
    } catch (error) {
      el("script-message").textContent = error.message;
    }
  });

  let readVersion = 0;
  function cancelRead() {
    readVersion++;
    el("apply-script").disabled = false;
    el("save-script").disabled = false;
  }
  source.addEventListener("input", cancelRead);
  editor.addEventListener("close", cancelRead);
  el("read-script").addEventListener("click", () => el("script-file").click());
  el("script-file").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    const version = ++readVersion;
    el("apply-script").disabled = true;
    el("save-script").disabled = true;
    try {
      if (file.size > CueScript.maxSize) throw new Error("Use a cue script of at most 512 KiB.");
      const bytes = await file.arrayBuffer();
      if (version !== readVersion) return;
      const draft = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
      source.value = draft;
      CueScript.parse(draft);
      el("script-message").textContent = file.name + " is ready to apply.";
    } catch (error) {
      if (version === readVersion) el("script-message").textContent = error.message;
    } finally {
      if (version === readVersion) cancelRead();
    }
  });

  buildOrder();
  render();
})();
