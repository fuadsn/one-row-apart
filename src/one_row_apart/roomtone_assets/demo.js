"use strict";

function roomtoneDemo() {
  const local = typeof module !== "undefined";
  const audio = local ? require("./audio.js") : RoomtoneAudio;
  const project = local ? require("./project.js") : RoomtoneProject;
  const voice = local ? require("./announcement.pcm.js") : RoomtoneVoice;
  const speech = audio.readWave(Uint8Array.from(atob(voice), c => c.charCodeAt(0)));
  const turn = 2 * Math.PI;

  function ring(t, hz) {
    if (t < 0) return 0;
    const attack = Math.min(1, t * 150);
    return attack * Math.exp(-4 * t) * (Math.sin(turn * hz * t) + 0.4 * Math.sin(turn * hz * 2.71 * t));
  }

  const bell = new Int16Array(audio.RATE * 2.4);
  for (let i = 0; i < bell.length; i++) {
    const t = i / audio.RATE;
    bell[i] = Math.round(12500 * (ring(t - 0.04, 740) + ring(t - 1.12, 622)));
  }
  const motor = new Int16Array(audio.RATE * 2);
  for (let i = 0; i < motor.length; i++) {
    const t = i / audio.RATE;
    const pulse = 0.7 + 0.3 * Math.sin(turn * 3.5 * t);
    motor[i] = Math.round(8400 * pulse * (Math.sin(turn * 61 * t) + 0.35 * Math.sin(turn * 122 * t)));
  }
  const split = Math.round(audio.RATE * 1.05);
  return project.revise(project.empty("The last ferry"), {
    sources: [{name: "Pier bell", pcm: bell}, {name: "Pier announcement", pcm: speech},
      {name: "Idling engine", pcm: motor}],
    cuts: [{source: 0, start: 0, end: split}, {source: 1, start: 0, end: speech.length},
      {source: 0, start: split, end: bell.length}],
    fadeMs: 120, bed: 2, bedLevel: 24,
  });
}

if (typeof module !== "undefined") module.exports = roomtoneDemo;
