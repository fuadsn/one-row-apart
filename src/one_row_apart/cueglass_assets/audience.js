/* A fresh about:blank window inherits the booth's origin, including when run from disk. */
"use strict";

const CueAudience = (() => {
  function open(template, onClose) {
    const screen = window.open("", "_blank", "popup,width=1080,height=620");
    if (!screen) return null;
    const doc = screen.document;
    doc.title = "Cueglass audience";
    doc.body.replaceChildren(doc.importNode(template.content, true));
    const frame = doc.querySelector("main");
    const words = doc.getElementById("words");
    const first = doc.getElementById("first");
    const second = doc.getElementById("second");

    function fit() {
      const width = frame.clientWidth;
      const height = frame.clientHeight;
      if (!width || !height || !first.textContent) return;
      let high = Math.max(1, Math.floor(Math.min(width * .085, height * .22)));
      let low = 1;
      while (low < high) {
        const size = Math.ceil((low + high) / 2);
        words.style.fontSize = size + "px";
        if (words.scrollWidth <= width && words.getBoundingClientRect().height <= height) low = size;
        else high = size - 1;
      }
      words.style.fontSize = low + "px";
    }

    function show({primary, secondary}) {
      if (screen.closed || (first.textContent === primary && second.textContent === secondary)) return;
      first.textContent = primary;
      second.textContent = secondary;
      fit();
    }

    function fullscreen() {
      const change = doc.fullscreenElement ? doc.exitFullscreen() : doc.documentElement.requestFullscreen?.();
      change?.catch(() => {}); // The window still projects when the browser declines full screen.
    }

    screen.addEventListener("resize", fit);
    screen.addEventListener("dblclick", fullscreen);
    screen.addEventListener("keydown", event => {
      if (event.key.toLowerCase() === "f" && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        fullscreen();
      }
    });
    screen.addEventListener("pagehide", () => onClose(screen), {once: true});
    return {screen, show};
  }

  return {open};
})();
