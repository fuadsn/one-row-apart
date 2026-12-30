/* Original cut-paper animation, built from the same eight poses on every opening. */
"use strict";

const StillturnStarter = (reel => {
  const {WIDTH, HEIGHT} = reel;

  function pigment(hex) {
    const n = parseInt(hex, 16);
    return [n >> 16, (n >> 8) & 255, n & 255, 255];
  }

  // Fill a cutout one horizontal strip at a time. This also renders the sample
  // in the headless film tests, without a canvas or installed fonts.
  function cut(pixels, points, ink) {
    const color = pigment(ink);
    const ys = points.map(p => p[1]);
    const top = Math.max(0, Math.ceil(Math.min(...ys) - 0.5));
    const bottom = Math.min(HEIGHT, Math.ceil(Math.max(...ys) - 0.5));
    for (let y = top; y < bottom; y++) {
      const scan = y + 0.5;
      const edges = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= scan && y2 > scan) || (y2 <= scan && y1 > scan)) {
          edges.push(x1 + (scan - y1) * (x2 - x1) / (y2 - y1));
        }
      }
      edges.sort((a, b) => a - b);
      for (let i = 0; i + 1 < edges.length; i += 2) {
        const left = Math.max(0, Math.ceil(edges[i] - 0.5));
        const right = Math.min(WIDTH, Math.ceil(edges[i + 1] - 0.5));
        for (let x = left; x < right; x++) pixels.set(color, (y * WIDTH + x) * 4);
      }
    }
  }

  function scenery() {
    const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
    const paper = (points, ink) => cut(pixels, points, ink);
    const rect = (x, y, w, h, ink) => paper([[x,y], [x+w,y], [x+w,y+h], [x,y+h]], ink);
    rect(0, 0, WIDTH, HEIGHT, "b0d0ce");
    const sun = Array.from({length: 80}, (_, i) => {
      const a = i * Math.PI / 40;
      return [349 + 47 * Math.cos(a), 78 + 47 * Math.sin(a)];
    });
    paper(sun, "fbd185");
    paper([[-5,72],[30,71],[42,62],[74,62],[82,66],[98,67],[106,71],[134,72],[123,76],[-5,77]], "e4e4c9");
    paper([[285,114],[306,111],[322,106],[352,106],[366,111],[396,111],[407,115],[324,117]], "f2e5c3");
    paper([[0,186],[55,155],[77,160],[129,127],[185,161],[222,141],[291,176],[330,160],
      [372,180],[432,140],[480,159],[480,320],[0,320]], "86a7a1");
    paper([[0,184],[45,190],[88,178],[144,194],[193,163],[254,188],[311,154],[355,172],
      [406,151],[480,179],[480,320],[0,320]], "688d87");

    function house(x, y, width, peak, wall, roof) {
      rect(x, y, width, HEIGHT - y, wall);
      rect(x + width * 0.63, y - 26, 9, 28, roof);
      paper([[x-5,y+2],[x+width*0.42,y-peak],[x+width+5,y+2]], roof);
      rect(x + 8, y + 12, 8, 11, "eccb92");
      rect(x + width - 18, y + 12, 7, 11, "eccb92");
    }
    house(-16, 228, 77, 30, "c28363", "926347");
    house(64, 214, 63, 37, "e3b884", "ac6754");
    house(129, 231, 81, 26, "c59772", "976859");
    house(222, 211, 68, 31, "d69f76", "955b4c");
    house(298, 223, 65, 40, "e1bc89", "ac6b55");
    house(376, 210, 84, 35, "c18569", "865b50");
    house(463, 219, 51, 28, "e2bb90", "a16655");

    // A clock tower and the dark roofs nearest the camera.
    rect(159, 193, 29, 78, "456c66");
    paper([[155,194],[173,165],[192,194]], "345650");
    rect(172, 156, 2, 12, "345650");
    rect(169, 202, 9, 10, "e5cb92");
    paper([[-3,272],[45,241],[91,269],[135,252],[175,273],[226,243],[277,271],
      [334,249],[380,264],[431,238],[485,253],[485,320],[-3,320]], "456a63");
    rect(37, 234, 10, 20, "456a63");
    rect(204, 235, 10, 26, "456a63");
    paper([[-5,297],[71,270],[146,302],[222,280],[290,299],[365,273],[428,287],
      [485,272],[485,320],[-5,320]], "2e504e");
    for (const x of [18, 29, 79, 178, 211, 254, 321, 374, 402, 459]) {
      rect(x, 287 + (x % 11), 5, 9, "caaa79");
    }
    return pixels;
  }

  function plane(pixels, x, y, degrees) {
    const angle = degrees * Math.PI / 180;
    const place = ([a, b], offset) => [
      x + a * Math.cos(angle) - b * Math.sin(angle) + offset,
      y + a * Math.sin(angle) + b * Math.cos(angle) + offset
    ];
    const tail = [-61,-26], nose = [67,-14], crease = [-25,7], flap = [-14,33], tip = [-50,16];
    const face = (points, ink, offset = 0) => cut(pixels, points.map(p => place(p, offset)), ink);
    face([tail,nose,flap,crease,tip], "849b8c", 5);
    face([tail,nose,crease], "fff0d4");
    face([tail,crease,tip], "d26446");
    face([crease,nose,flap], "ec7854");
    face([crease,flap,[-12,17],nose], "b35342");
  }

  function film() {
    const set = scenery();
    const poses = [[88,116,-8], [127,103,-11], [173,90,-13], [224,79,-10],
      [271,72,-5], [319,72,1], [366,81,7], [404,96,12]];
    const holds = [2, 1, 1, 1, 1, 1, 1, 4];
    const frames = poses.map(([x,y,angle], i) => {
      const pixels = set.slice();
      plane(pixels, x, y, angle);
      return reel.frame(pixels, holds[i]);
    });
    return reel.append(reel.create("Air Mail", 8), frames);
  }

  return {film};
})(typeof module !== "undefined" ? require("./reel.js") : StillturnReel);

if (typeof module !== "undefined") module.exports = StillturnStarter;
