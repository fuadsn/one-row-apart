"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const book = require("../src/one_row_apart/pennyfold_assets/book.js");
const press = require("../src/one_row_apart/pennyfold_assets/press.js");
const nightPost = require("../src/one_row_apart/pennyfold_assets/night-post.js");

test("a fare changes which door opens on the same stairs", () => {
    const story = nightPost();
    const entrance = book.start(story);
    const stairs = book.follow(story, entrance, 0);
    assert.deepEqual(stairs, {page: 3, side: "heads"});
    assert.throws(() => book.follow(story, stairs, 1), /closed/);
    const tram = book.follow(story, entrance, 1);
    const paid = book.follow(story, tram, 0);
    assert.deepEqual(paid, {page: 3, side: "tails"});
    assert.throws(() => book.follow(story, paid, 0), /closed/);
    assert.deepEqual(book.follow(story, paid, 1), {page: 7, side: "tails"});
    assert.deepEqual(tram, {page: 4, side: "heads"});
    assert.deepEqual(book.review(story), {positions: 8, endings: [6, 7, 8], issues: []});
});

test("press checks find a state-specific trap and show the shortest way there", () => {
    const story = nightPost();
    story.pages[1].choices[1].when = "heads";
    const {issues} = book.review(story);
    assert.deepEqual(issues.filter(i => i.path.length), [{
        page: 3, message: "With tails showing, no route reaches an ending.",
        path: ["2 heads", "4 heads", "3 tails"],
    }]);
    assert.equal(issues.some(i => i.page === 3 && i.message.includes("With heads")), false);
});

test("a legal loop may be escapable, while a sealed loop strands its readers", () => {
    const story = nightPost();
    story.pages[1].choices[1].to = 3; // A tails reader can move forever but cannot leave.
    let result = book.review(story);
    assert.deepEqual(result.endings, [6, 8]);
    assert(result.issues.some(i => i.page === 7 && i.message.includes("No reader")));
    assert(result.issues.some(i => i.page === 3 && i.path.at(-1) === "3 tails"));
    story.pages[1].choices[1].turn = true; // The same loop now returns to the heads exit.
    result = book.review(story);
    assert.equal(result.issues.some(i => i.path.length), false);
    story.pages[1].choices[1].to = 7;
    assert.deepEqual(book.review(story).issues, []);
});

test("proof catches a printed choice no visitor can take even when its page is reachable", () => {
    const story = nightPost();
    story.pages[0].choices[0].when = "tails";
    const {issues} = book.review(story);
    assert(issues.some(i => i.page === 2 && i.message.includes("Choice 1 needs tails")));
    assert(issues.some(i => i.page === 5 && i.message.includes("No reader")));
});

test("an unfinished draft travels intact, but the press identifies the missing writing", () => {
    const draft = book.blank();
    draft.pages[0].body = "An envelope waits.";
    assert.equal(draft.pages[1].body, "");
    const copy = book.open(JSON.stringify(draft));
    assert.deepEqual(copy, draft);
    assert(book.review(copy).issues.some(i => i.page === 1));
    assert(book.review(copy).issues.some(i => i.page === 2));
    copy.startSide = "tails";
    assert.deepEqual(book.start(copy), {page: 2, side: "tails"});
});

test("an author can compose a new book with a tails entrance and a conditional turn at every door", () => {
    const story = book.blank();
    story.title = "Six doors to the garden";
    story.startSide = "tails";
    for (const [i, page] of story.pages.entries()) {
        page.title = i === 6 ? "The garden" : "Door " + (i + 1);
        page.body = i === 6 ? "Take a cutting home." : "Look through the keyhole.";
        if (i < 6) page.choices.push({label: "Open the door", to: i + 3,
                                     when: i % 2 ? "heads" : "tails", turn: true});
    }
    const copy = book.open(JSON.stringify(story));
    let reader = book.start(copy);
    for (let i = 0; i < 6; i++) reader = book.follow(copy, reader, 0);
    assert.deepEqual(reader, {page: 8, side: "tails"});
    assert.deepEqual(book.review(copy), {positions: 7, endings: [8], issues: []});
    const sheet = press.impose(copy, "a4");
    assert.deepEqual(sheet.overflow, []);
    assert(sheet.svg.includes("Set a coin tails up."));
    assert(sheet.svg.includes("tails only · turn coin over"));
});

test("opening a malformed or unsupported draft fails before replacement", () => {
    for (const damage of [
        s => { s.format = "pennyfold/2"; }, s => { s.pages.pop(); },
        s => { s.startSide = "edge"; }, s => { s.pages[1].choices.push(s.pages[0].choices[0]); },
        s => { s.pages[0].choices[0].to = 1; }, s => { s.pages[0].choices[0].to = "3"; },
        s => { s.pages[0].choices[0].when = null; }, s => { s.pages[0].choices[0].turn = 1; },
        s => { s.pages[0] = null; }, s => { s.pages[2].body = "x".repeat(801); },
    ]) {
        const story = nightPost();
        damage(story);
        assert.throws(() => book.open(JSON.stringify(story)));
    }
    assert.throws(() => book.open("{"));
});

test("type is checked against each actual stock and a too-long word is never dropped", () => {
    const story = nightPost();
    for (const stock of ["a4", "letter"]) assert.deepEqual(press.impose(story, stock).overflow, []);
    story.pages[3].body = "畑".repeat(300);
    const over = press.impose(story, "letter");
    assert.deepEqual(over.overflow, [5]);
    assert.equal(over.svg.match(/畑/g).length, 300);
    story.pages[3].body = "Atelier & marché <ouvert>";
    assert.deepEqual(press.impose(story, "letter").overflow, []);
    assert(press.impose(story, "letter").html.includes("Atelier &amp; marché &lt;ouvert&gt;"));
    assert.throws(() => press.impose(story, "tabloid"));
});
