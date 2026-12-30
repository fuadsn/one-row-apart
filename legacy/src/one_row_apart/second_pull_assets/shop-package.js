"use strict";

const PullPackage = ((edition, sheets, recipes, plates) => {
  const FILE_LIMIT = 33 * 1024 * 1024;
  const PDF_LIMIT = 512 * 1024; // Two 600 × 400 fronts per drum, plus the sheet furniture.

  function acceptedBatches(ticket) {
    const numbers = [];
    ticket.batches.forEach((batch, i) => {
      if (batch.pull && batch.keep?.length === 2 && batch.keep.every(kept => kept === true)) numbers.push(i + 1);
    });
    return numbers;
  }

  function referenceBatch({sheet, ticket}, counts, number) {
    if (counts.remaining || ticket.pendingPull) throw new Error("Finish the order before packing it for another shop.");
    if (!sheet.fronts[0].job.settings.recipe) throw new Error("The approved fronts need a measured ink and stock recipe.");
    const choices = acceptedBatches(ticket);
    if (!choices.length) throw new Error("The run needs an inspected sheet with both cards kept as the reference pull.");
    const batch = number === undefined ? choices.at(-1) : number;
    if (!choices.includes(batch)) throw new Error("Choose a reference batch with both cards kept.");
    return batch;
  }

  // A stock substitution changes the impression of the two approved masks.
  // Separating the source photograph again would move marks on both masters.
  function onStock(sheet, value) {
    const recipe = recipes.read(value), tones = plates.palette({recipe});
    const fronts = sheet.fronts.map(({job, run, back}) => ({
      job: {...job, settings: {...job.settings, recipe}}, run: {...run, tones}, back: {...back},
    }));
    return {fronts, layout: {...sheet.layout, margins: {...sheet.layout.margins}}, pass: {...sheet.pass}};
  }

  async function packPdf(bytes) {
    return {length: bytes.length, deflate: await edition.compress(bytes)};
  }

  async function readPdf(file, pages) {
    if (!Number.isSafeInteger(file?.length) || file.length < 1 || file.length > PDF_LIMIT) {
      throw new Error("The shop package has an invalid master PDF size.");
    }
    const bytes = await edition.unpack(file.deflate, file.length, "master PDF", PDF_LIMIT * 2);
    const pdf = new TextDecoder().decode(bytes);
    if (!pdf.startsWith("%PDF-") || !pdf.endsWith("%%EOF\n") || !pdf.includes("\n<< /Type /Pages /Count " + pages + " /Kids [")) {
      throw new Error("The shop package needs two front master pages and one back master page.");
    }
    return bytes;
  }

  async function masters({fronts, layout, pass}) {
    return {drums: await packPdf(sheets.pdf(fronts, layout)), back: await packPdf(sheets.backPdf(fronts, layout, pass))};
  }

  async function readMasters(file) {
    return {drums: await readPdf(file?.drums, 2), back: await readPdf(file?.back, 1)};
  }

  return {FILE_LIMIT, acceptedBatches, referenceBatch, onStock, masters, readMasters};
})(typeof module !== "undefined" && module.exports ? require("./edition.js") : PullEdition,
   typeof module !== "undefined" && module.exports ? require("./press-sheet.js") : PullSheet,
   typeof module !== "undefined" && module.exports ? require("./ink-recipe.js") : PullRecipe,
   typeof module !== "undefined" && module.exports ? require("./separation.js") : SpotPlates);
if (typeof module !== "undefined" && module.exports) module.exports = PullPackage;
