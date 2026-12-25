// A pocket book has a cover and seven numbered passages. Page 2 is always the entrance.
"use strict";
const PennyBook = (() => {
    const format = "pennyfold/1";
    const sides = ["heads", "tails"];
    const conditions = ["either", ...sides];
    const limits = {title: 80, byline: 64, body: 800, label: 80};

    function blankPage() {
        return {title: "", body: "", choices: []};
    }

    function blank() {
        return {format, title: "", byline: "", startSide: "heads",
                pages: Array.from({length: 7}, blankPage)};
    }

    function readText(value, field) {
        if (typeof value !== "string" || value.length > limits[field] ||
            /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) {
            throw new Error(`Invalid ${field}. Use up to ${limits[field]} characters.`);
        }
        return value.replace(/\r\n?/g, "\n");
    }

    function readPage(page, index) {
        if (!page || !Array.isArray(page.choices) || page.choices.length > 2) {
            throw new Error(`Page ${index + 2} must have zero, one or two choices.`);
        }
        const choices = page.choices.map(choice => {
            if (!choice || !Number.isInteger(choice.to) || choice.to < 2 || choice.to > 8 ||
                !conditions.includes(choice.when) || typeof choice.turn !== "boolean") {
                throw new Error(`Invalid route on page ${index + 2}. Check its page number and coin rule.`);
            }
            return {label: readText(choice.label, "label"), to: choice.to, when: choice.when, turn: choice.turn};
        });
        return {title: readText(page.title, "title"), body: readText(page.body, "body"), choices};
    }

    function open(source) {
        const book = JSON.parse(source);
        if (book?.format !== format || !sides.includes(book.startSide) ||
            !Array.isArray(book.pages) || book.pages.length !== 7) {
            throw new Error("Open a Pennyfold draft with seven passages and a starting coin side.");
        }
        return {format, title: readText(book.title, "title"), byline: readText(book.byline, "byline"),
                startSide: book.startSide, pages: book.pages.map(readPage)};
    }

    function start(book) {
        return {page: 2, side: book.startSide};
    }

    function available(choice, side) {
        return choice.when === "either" || choice.when === side;
    }

    function follow(book, position, index) {
        const choice = book.pages[position.page - 2].choices[index];
        if (!choice || !available(choice, position.side)) throw new Error("That choice is closed.");
        let side = position.side;
        if (choice.turn) side = side === "heads" ? "tails" : "heads";
        return {page: choice.to, side};
    }

    function coinRule(choice) {
        const instructions = [];
        if (choice.when !== "either") instructions.push(`${choice.when} only`);
        if (choice.turn) instructions.push("turn coin over");
        return instructions.join(" · ");
    }

    function key(position) {
        return `${position.page} ${position.side}`;
    }

    // Traverse the book exactly as a reader can. Keep the first (shortest) route to each state.
    function review(book) {
        const first = start(book);
        const queue = [{position: first, path: [key(first)]}];
        const visited = new Set([key(first)]);
        const parents = new Map();
        const backward = [];
        const endings = new Set();
        const used = new Set();
        const issues = [];
        const issue = (page, message, path = []) => issues.push({page, message, path});

        for (const {position, path} of queue) {
            const {page, side} = position;
            const choices = book.pages[page - 2].choices;
            if (!choices.length) {
                backward.push(key(position));
                endings.add(page);
            }
            choices.forEach((choice, index) => {
                if (!available(choice, side)) return;
                used.add(`${page}/${index}`);
                const next = follow(book, position, index);
                const dest = key(next);
                if (!parents.has(dest)) parents.set(dest, []);
                parents.get(dest).push(key(position));
                if (!visited.has(dest)) {
                    visited.add(dest);
                    queue.push({position: next, path: [...path, dest]});
                }
            });
        }

        // Walking backwards from endings also catches closed loops with legal choices.
        const escapable = new Set(backward);
        for (const state of backward) {
            for (const parent of parents.get(state) || []) {
                if (escapable.has(parent)) continue;
                escapable.add(parent);
                backward.push(parent);
            }
        }
        for (const {position, path} of queue) {
            if (!escapable.has(key(position))) {
                issue(position.page, `With ${position.side} showing, no route reaches an ending.`, path);
            }
        }
        if (!book.title.trim()) issue(1, "Give the book a cover title.");
        book.pages.forEach((passage, index) => {
            const page = index + 2;
            if (!passage.title.trim() || !passage.body.trim()) issue(page, "Fill in the passage title and text.");
            const reachable = sides.some(side => visited.has(key({page, side})));
            if (!reachable) issue(page, "No reader can reach this page.");
            passage.choices.forEach((choice, slot) => {
                if (!choice.label.trim()) issue(page, `Give choice ${slot + 1} a label.`);
                if (reachable && !used.has(`${page}/${slot}`)) {
                    issue(page, `Choice ${slot + 1} needs ${choice.when}, which never reaches this page.`);
                }
            });
        });
        return {positions: visited.size, endings: [...endings].sort((a, b) => a - b), issues};
    }

    return {blank, open, start, available, follow, coinRule, review, limits};
})();
if (typeof module !== "undefined") module.exports = PennyBook;
