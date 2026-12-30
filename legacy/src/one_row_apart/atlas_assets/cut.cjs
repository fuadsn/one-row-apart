"use strict";

const fs = require("node:fs");
const Terrain = require("./terrain.js");
const Patterns = require("./patterns.js");

try {
  const {source, filename, settings} = JSON.parse(fs.readFileSync(0, "utf8"));
  const design = Terrain.open(source, filename);
  const model = Terrain.build({...design, ...settings});
  process.stdout.write(Patterns.pdf(model));
} catch (error) {
  process.stderr.write(error.message + "\n");
  process.exitCode = 2;
}
