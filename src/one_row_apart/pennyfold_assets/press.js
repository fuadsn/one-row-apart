// Set the type in millimetres so the proof and the reader's printed copy have identical line breaks.
"use strict";
const PennyPress = (() => {
    const rules = typeof module === "undefined" ? PennyBook : require("./book.js");
    const stocks = {a4: {width: 297, height: 210}, letter: {width: 279.4, height: 215.9}};
    const rows = [[5, 4, 3, 2], [6, 7, 8, 1]];
    const margin = 6;
    const round = value => Number(value.toFixed(2));

    function escape(value) {
        return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
            .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
    }

    // Reserve two typewriter cells for wide glyphs, and none for combining marks.
    function cells(text) {
        let count = 0;
        for (const char of text) {
            if (/[\p{Mark}\u200d]/u.test(char)) continue;
            count += /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\uff01-\uff60]/u.test(char) ? 2 : 1;
        }
        return count;
    }

    function wrap(text, columns) {
        const lines = [];
        for (const paragraph of text.trim().split("\n")) {
            let line = "";
            for (const word of paragraph.trim().split(/\s+/)) {
                if (line && cells(line) + 1 + cells(word) > columns) {
                    lines.push(line);
                    line = "";
                }
                if (line) line += " ";
                for (const char of word) {
                    if (cells(line) + cells(char) > columns) {
                        lines.push(line);
                        line = "";
                    }
                    line += char;
                }
            }
            lines.push(line);
        }
        return lines;
    }

    // Each leaf has a block of story at the head and a separate block of choices at the foot.
    class TypeBlock {
        constructor(width) {
            this.width = width;
            this.height = 0;
            this.marks = [];
        }

        line() {
            this.marks.push(`<path d="M0 ${round(this.height)}h${round(this.width)}" stroke="#638073" stroke-width=".3"/>`);
            this.height += 2;
        }

        text(value, size, style = "") {
            const title = style === "title";
            const pitch = size * (title ? 0.53 : 0.60);
            const columns = Math.floor(this.width / pitch);
            const weight = style ? "bold" : "normal";
            const family = title ? "Georgia, serif" : "monospace";
            for (const line of wrap(value, columns)) {
                const baseline = round(this.height + size);
                if (line) this.marks.push(
                    `<text x="0" y="${baseline}" font-size="${size}" font-family="${family}" font-weight="${weight}" textLength="${round(cells(line) * pitch)}" lengthAdjust="spacingAndGlyphs">${escape(line)}</text>`
                );
                this.height += size * 1.35;
            }
        }

        at(top) {
            return `<g transform="translate(${margin} ${round(top)})">${this.marks.join("\n")}</g>`;
        }
    }

    function typeset(book, number, width, height) {
        const head = new TypeBlock(width - margin * 2);
        const foot = new TypeBlock(head.width);
        if (number === 1) {
            head.text("PENNYFOLD POCKET BOOKS", 2.65, "bold");
            head.line();
            head.height += 3;
            head.text(book.title, 7.2, "title");
            if (book.byline.trim()) {
                head.height += 1.5;
                head.text(book.byline, 3);
            }
            foot.line();
            foot.text("TO BEGIN", 2.7, "bold");
            foot.text(`Set a coin ${book.startSide} up. Start on page 2. Keep that side showing until a choice tells you to turn it over.`, 3.1);
        } else {
            const page = book.pages[number - 2];
            head.text("PAGE " + number, 2.75, "bold");
            head.line();
            head.text(page.title, 4.9, "title");
            head.height += 1;
            head.text(page.body, 3.35);
            for (const choice of page.choices) {
                foot.line();
                foot.text(`${choice.label} → p. ${choice.to}`, 3, "bold");
                const rule = rules.coinRule(choice);
                if (rule) foot.text(rule, 2.8);
                foot.height += .8;
            }
            if (!page.choices.length) {
                foot.line();
                foot.text("THE END", 2.9, "bold");
            }
        }
        const footTop = Math.max(margin + head.height + 2.5, height - margin - foot.height);
        return {marks: head.at(margin) + foot.at(footTop), overflow: footTop + foot.height > height - margin + .001};
    }

    function impose(book, paper) {
        if (!Object.hasOwn(stocks, paper)) throw new Error("Choose A4 or US Letter.");
        const {width, height} = stocks[paper];
        const w = width / 4, h = height / 2;
        const overflow = [];
        const panels = rows.flatMap((row, y) => row.map((number, col) => {
            const type = typeset(book, number, w, h);
            if (type.overflow) overflow.push(number);
            const transform = y === 0 ? `translate(${(col + 1) * w} ${h}) rotate(180)` : `translate(${col * w} ${h})`;
            return `<g data-page="${number}" transform="${transform}" clip-path="url(#leaf)">${type.marks}</g>`;
        }));
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">
<title>${escape(book.title)} · One-sheet pocket book</title>
<defs><clipPath id="leaf"><rect width="${w}" height="${h}"/></clipPath></defs>
<rect width="${width}" height="${height}" fill="white"/>
<g fill="#203b32">${panels.join("\n")}</g>
<path d="M${w} 0v${height} M${w*2} 0v${height} M${w*3} 0v${height} M0 ${h}h${width}" fill="none" stroke="#95a399" stroke-width=".22" stroke-dasharray="1.4 1.4"/>
<path id="cut" d="M${w} ${h}h${w*2}" fill="none" stroke="#203b32" stroke-width=".42"/>
<text x="${width/2}" y="${h+2.7}" text-anchor="middle" font-size="2" font-family="monospace">CUT THIS SOLID LINE</text>
</svg>`;
        const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escape(book.title)} · Pennyfold</title>
<style>
@page { size: ${width}mm ${height}mm; margin: 0; }
html, body { margin: 0; padding: 0; }
svg { display: block; width: 100%; max-width: ${width}mm; height: auto; }
@media print { svg { position: absolute; top: 0; left: 0; width: ${width}mm; height: ${height}mm; } }
</style></head><body>${svg}</body></html>`;
        return {svg, html, overflow};
    }

    return {stocks, impose};
})();
if (typeof module !== "undefined") module.exports = PennyPress;
