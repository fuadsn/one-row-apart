"use strict";
(() => {
    const $ = id => document.getElementById(id);
    const tabs = [...document.querySelectorAll("[data-view]")];
    let book = nightPost();
    let trail = [PennyBook.start(book)];
    let pageNumber = 2;
    let dirty = false;
    let sheetText;
    let openRequest = 0;

    function element(tag, text, className) {
        const node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        if (className) node.className = className;
        return node;
    }

    function action(label, handler) {
        const button = element("button", label);
        button.addEventListener("click", handler);
        return button;
    }

    function tell(text) { $("message").textContent = text; }
    function page() { return book.pages[pageNumber - 2]; }

    function changed() {
        dirty = true;
        trail = [PennyBook.start(book)];
        tell("");
    }

    function visit(nextTrail) {
        trail = nextTrail;
        read();
        $("passage-title").focus();
    }

    function read() {
        const position = trail[trail.length - 1];
        const passage = book.pages[position.page - 2];
        $("cover-title").textContent = book.title || "Untitled book";
        $("cover-byline").textContent = book.byline;
        $("cover-setup").textContent = `Start with a coin ${book.startSide} up. Turn it over only when a choice says to.`;
        $("page-number").textContent = "Page " + position.page;
        $("coin").textContent = "Coin · " + position.side;
        $("passage-title").textContent = passage.title || "Untitled passage";
        $("passage-body").textContent = passage.body;
        const controls = $("reading-choices");
        controls.replaceChildren();
        for (const [index, choice] of passage.choices.entries()) {
            const button = action("", () => visit([...trail, PennyBook.follow(book, position, index)]));
            button.className = "route-choice";
            button.append(element("span", "→ " + choice.to, "destination"),
                          element("span", choice.label || "Untitled choice"));
            const rule = PennyBook.coinRule(choice);
            if (rule) button.append(element("small", rule));
            button.disabled = !PennyBook.available(choice, position.side);
            controls.append(button);
        }
        if (!passage.choices.length) controls.append(element("p", "The end", "endmark"));
        else if (!passage.choices.some(choice => PennyBook.available(choice, position.side))) {
            controls.append(element("p", "No choice opens with this coin. Retrace a step or revise this passage."));
        }
        $("trail").textContent = trail.map(step => step.page).join(" → ");
        $("back").disabled = $("restart").disabled = trail.length === 1;
    }

    function labelField(text, control) {
        const label = element("label", text);
        label.append(control);
        return label;
    }

    function select(options, value, update) {
        const control = element("select");
        for (const [id, label] of options) control.add(new Option(label, id));
        control.value = value;
        control.onchange = () => { update(control.value); changed(); };
        return control;
    }

    function choiceCard(choice, index) {
        const fieldset = element("fieldset", undefined, "choice-card");
        fieldset.append(element("legend", "Choice " + (index + 1)));
        const label = element("input");
        label.maxLength = PennyBook.limits.label;
        label.value = choice.label;
        label.oninput = () => { choice.label = label.value; changed(); };
        const numbers = book.pages.map((_, i) => [i + 2, "Page " + (i + 2)]);
        const dest = select(numbers, choice.to, n => { choice.to = Number(n); });
        const gate = select([["either", "Either side"], ["heads", "Heads only"], ["tails", "Tails only"]],
                            choice.when, side => { choice.when = side; });
        const fields = element("div", undefined, "route-fields");
        fields.append(labelField("Go to", dest), labelField("Available with", gate));
        const turn = element("input");
        turn.type = "checkbox";
        turn.checked = choice.turn;
        turn.onchange = () => { choice.turn = turn.checked; changed(); };
        const turnLabel = element("label", undefined, "turn-check");
        turnLabel.append(turn, "Turn the coin over");
        fieldset.append(labelField("Choice text", label), fields, turnLabel, action("Remove choice", () => {
            page().choices.splice(index, 1);
            changed();
            writeChoices();
            $("add-choice").focus();
        }));
        return fieldset;
    }

    function writeChoices() {
        const list = $("edit-choices");
        list.replaceChildren(...page().choices.map(choiceCard));
        if (!page().choices.length) list.append(element("p", "This page is an ending.", "note"));
        $("add-choice").disabled = page().choices.length >= 2;
    }

    function write() {
        $("book-title").value = book.title;
        $("byline").value = book.byline;
        $("start-side").value = book.startSide;
        $("edit-page").replaceChildren(...book.pages.map((p, i) => new Option(pageLabel(i + 2), i + 2)));
        $("edit-page").value = pageNumber;
        $("edit-title").value = page().title;
        $("edit-body").value = page().body;
        writeChoices();
    }

    function pageLabel(n) { return `Page ${n} · ${book.pages[n - 2].title || "Untitled"}`; }

    function editField(id, field, target) {
        const control = $(id);
        control.maxLength = PennyBook.limits[field];
        control.oninput = () => {
            target()[field] = control.value;
            if (id === "edit-title") $("edit-page").selectedOptions[0].text = pageLabel(pageNumber);
            changed();
        };
    }

    function displayProof(result, issues) {
        const ready = issues.length === 0;
        const positions = result.positions === 1 ? "position" : "positions";
        const endings = result.endings.length === 1 ? "page" : "pages";
        const summary = `${result.positions} reachable coin ${positions} · ${result.endings.length} ending ${endings}.`;
        $("proof-summary").textContent = (ready ? "Ready to print. " : "Revise before printing. ") + summary;
        $("issues").replaceChildren(...issues.map(issue => {
            const item = element("li");
            item.append(action("Page " + issue.page, () => {
                if (issue.page > 1) pageNumber = issue.page;
                show("write");
                $(issue.page === 1 ? "book-title" : "edit-title").focus();
            }), " " + issue.message);
            if (issue.path.length) item.append(element("div", issue.path.join(" → ")));
            return item;
        }));
        $("print-sheet").disabled = $("download-sheet").disabled = !ready;
    }

    function proof() {
        const paper = $("stock").value;
        const {width, height} = PennyPress.stocks[paper];
        const result = PennyBook.review(book);
        const sheet = PennyPress.impose(book, paper);
        const issues = [...result.issues];
        for (const n of sheet.overflow) {
            issues.push({page: n, message: "The text exceeds the folded page. Shorten it to fit this paper.", path: []});
        }
        $("paper-format").textContent = `@page { size: ${width}mm ${height}mm; margin: 0; }`;
        // The press escapes all authored text before setting it into the sheet.
        $("sheet-port").innerHTML = sheet.svg;
        sheetText = sheet.html;
        document.body.classList.toggle("unprintable", issues.length > 0);
        displayProof(result, issues);
    }

    function show(view) {
        for (const tab of tabs) {
            const active = tab.dataset.view === view;
            $(tab.dataset.view).hidden = !active;
            tab.setAttribute("aria-pressed", String(active));
        }
        tell("");
        if (view === "read") read();
        if (view === "write") write();
        if (view === "print") proof();
    }

    function download(content, name, type) {
        const url = URL.createObjectURL(new Blob([content], {type}));
        const anchor = element("a");
        anchor.href = url;
        anchor.download = name;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function filename() {
        return book.title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "pocket-book";
    }

    function replaceBook(next) {
        if (dirty && !window.confirm("Replace your unsaved draft?")) return false;
        book = next;
        trail = [PennyBook.start(book)];
        pageNumber = 2;
        dirty = false;
        show("write");
        return true;
    }

    for (const tab of tabs) tab.onclick = () => show(tab.dataset.view);
    $("back").onclick = () => visit(trail.slice(0, -1));
    $("restart").onclick = () => visit([PennyBook.start(book)]);
    for (const [id, field] of [["book-title", "title"], ["byline", "byline"]]) editField(id, field, () => book);
    editField("edit-title", "title", page);
    editField("edit-body", "body", page);
    $("start-side").onchange = () => { book.startSide = $("start-side").value; changed(); };
    $("edit-page").onchange = () => { pageNumber = Number($("edit-page").value); write(); };
    $("add-choice").onclick = () => {
        page().choices.push({label: "", to: pageNumber === 8 ? 2 : pageNumber + 1, when: "either", turn: false});
        changed();
        writeChoices();
        $("edit-choices").lastElementChild.querySelector("input").focus();
    };
    $("new").onclick = () => { openRequest++; if (replaceBook(PennyBook.blank())) $("book-title").focus(); };
    $("save").onclick = () => {
        download(JSON.stringify(book, null, 2) + "\n", filename() + ".pennyfold.json", "application/json");
        dirty = false;
        tell("Draft downloaded.");
    };
    $("open").onclick = () => $("draft-file").click();
    $("draft-file").onchange = async event => {
        const [file] = event.target.files;
        event.target.value = "";
        if (!file) return;
        const request = ++openRequest;
        try {
            if (file.size > 65536) throw new Error("Choose a draft smaller than 64 KiB.");
            const next = PennyBook.open(await file.text());
            if (request === openRequest && replaceBook(next)) tell("Draft opened.");
        } catch (error) {
            if (request === openRequest) tell("Could not open the draft. " + error.message);
        }
    };
    window.addEventListener("beforeunload", event => {
        if (dirty) { event.preventDefault(); event.returnValue = ""; }
    });
    $("stock").onchange = proof;
    window.addEventListener("beforeprint", proof);
    $("print-sheet").onclick = () => window.print();
    $("download-sheet").onclick = () => {
        download(sheetText, filename() + "-" + $("stock").value + ".html", "text/html;charset=utf-8");
        tell("Print sheet downloaded. Open it in a browser and print one-sided at 100%.");
    };
    read();
})();
