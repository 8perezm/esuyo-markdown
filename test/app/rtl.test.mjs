// Right-to-left documents: each block runs its own way on screen, and saving
// writes nothing about direction into the file.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApp } from "./harness.mjs";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const lines = (...parts) => `${parts.join("\n")}\n`;

const HEBREW = lines("# שלום עולם", "", "פסקה בעברית.", "", "An English paragraph.");

const ARABIC = lines(
    "# مرحبا بالعالم",
    "",
    "هذه فقرة باللغة العربية مع `code` و **خط عريض**.",
    "",
    "English paragraph in between.",
    "",
    "- العنصر الأول",
    "- العنصر الثاني",
    "  - عنصر متداخل",
    "- English item",
    "",
    "1. أولا",
    "2. ثانيا",
    "",
    "- [ ] مهمة",
    "- [x] مهمة منجزة",
    "",
    "> اقتباس قصير.",
    "",
    "> [!TIP]",
    "> نصيحة مفيدة.",
    "",
    "| المدينة | البلد |",
    "| --- | --- |",
    "| القاهرة | مصر |",
    "",
    "```js",
    "const a = 1; // تعليق",
    "```",
    "",
    "`npm` هو مدير الحزم.",
    "",
    "نص مع علامة ‏ مخفية.",
);

/** The direction each block holding `text` is shown in. */
const shown = (root, ...texts) => app.run((selector, wanted) => wanted.map((text) => {
    const all = [...document.querySelector(selector).querySelectorAll("p, li, h1, td, th, blockquote, pre, .ql-code-block")];
    const block = all.reverse().find((el) => el.textContent.includes(text));
    return block ? getComputedStyle(block).direction : `no block with ${text}`;
}), root, texts);

const TEXTS = ["مرحبا", "هذه", "English paragraph", "العنصر الأول", "عنصر متداخل", "English item", "ثانيا", "مهمة منجزة", "اقتباس", "نصيحة", "القاهرة", "const a", "هو مدير"];
const WANTED = ["rtl", "rtl", "ltr", "rtl", "rtl", "ltr", "rtl", "rtl", "rtl", "rtl", "rtl", "ltr", "rtl"];

describe("reading", () => {
    test("each block runs the way of its own text", async () => {
        await app.open({ "doc.md": ARABIC }, "doc.md");
        assert.deepEqual(await shown("#rendered-content-inner", ...TEXTS), WANTED);
    });

    test("lists, quotes and tables are mirrored", async () => {
        await app.open({ "doc.md": ARABIC }, "doc.md");
        const box = await app.run(() => {
            const root = document.querySelector("#rendered-content-inner");
            const style = (selector) => getComputedStyle(root.querySelector(selector));
            const cells = [...root.querySelectorAll("th")].map((th) => th.getBoundingClientRect().left);
            return {
                list: [style("ul").paddingLeft, style("ul").paddingRight !== "0px"],
                quote: [style("blockquote").borderLeftWidth, style("blockquote").borderRightWidth],
                firstColumnOnTheRight: cells[0] > cells[1],
            };
        });
        assert.deepEqual(box, { list: ["0px", true], quote: ["0px", "4px"], firstColumnOnTheRight: true });
    });

    test("a left-to-right document is left alone", async () => {
        await app.open({ "doc.md": lines("# Title", "", "Text.", "", "- one", "", "| a |", "| --- |", "| 1 |") }, "doc.md");
        assert.equal(await app.run(() => document.querySelectorAll("#rendered-content-inner [dir]").length), 0);
        assert.equal(await app.run(() => document.querySelector("#rendered-content-inner").dir), "ltr");
    });

    test("a column aligned in the Markdown keeps that side", async () => {
        await app.open({ "doc.md": lines("| مدينة | عدد |", "| :--- | ---: |", "| القاهرة | 10 |") }, "doc.md");
        assert.deepEqual(
            await app.run(() => [...document.querySelectorAll("#rendered-content-inner td")].map((td) => getComputedStyle(td).textAlign.replace("-webkit-", ""))),
            ["left", "right"],
        );
    });
});

describe("editing", () => {
    test("the editor shows the same directions", async () => {
        await app.open({ "doc.md": ARABIC }, "doc.md");
        await app.mode("edit");
        assert.deepEqual(await shown(".ql-editor", ...TEXTS), WANTED);
    });

    test("opening, switching modes and saving changes nothing", async () => {
        await app.open({ "doc.md": ARABIC }, "doc.md");
        await app.mode("edit");
        await app.mode("source");
        assert.equal(await app.run(() => document.querySelector("textarea.source-editor-pane").value), ARABIC);
        await app.mode("read");
        assert.equal((await app.writes()).length, 0);
    });

    // Each of these is a different kind of block.
    for (const anchor of ["مرحبا بالعالم", "العنصر الثاني", "عنصر متداخل", "ثانيا", "مهمة منجزة", "اقتباس قصير.", "نصيحة مفيدة.", "القاهرة", "مدير الحزم."]) {
        test(`typing after "${anchor}" changes only that`, async () => {
            await app.open({ "doc.md": ARABIC }, "doc.md");
            await app.mode("edit");
            await app.typeAfter(anchor, " جديد");
            await app.save();
            const writes = await app.writes();
            assert.equal(writes.length, 1, `notices: ${await app.bars()}`);
            assert.equal(writes[0].content, ARABIC.replace(anchor, () => `${anchor} جديد`));
        });
    }

    test("a new line takes its direction from what is typed", async () => {
        await app.open({ "doc.md": HEBREW }, "doc.md");
        await app.mode("edit");
        await app.typeAfter("English paragraph.", "");
        await app.run(() => document.querySelector(".ql-editor").dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }),
        ));
        await app.sleep(60);
        await app.type("עוד שורה.");
        await app.sleep(100);
        assert.deepEqual(await shown(".ql-editor", "עוד שורה", "English paragraph"), ["rtl", "ltr"]);
        await app.save();
        assert.equal((await app.writes())[0].content, `${HEBREW}\nעוד שורה.\n`);
    });
});

describe("source", () => {
    test("each line takes its own direction", async () => {
        await app.open({ "doc.md": HEBREW }, "doc.md");
        await app.mode("source");
        assert.equal(await app.run(() => getComputedStyle(document.querySelector("textarea.source-editor-pane")).unicodeBidi), "plaintext");
    });
});

describe("a right-to-left interface", () => {
    const files = { "a.md": "An English document.\n", "europe/paris.md": "# Paris\n" };
    const arabic = { locale: "ar", file_view: "tree" };
    const key = (selector, name) => app.run((s, k) => {
        const element = document.querySelector(s);
        element.focus();
        element.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    }, selector, name);

    test("is mirrored, and an English document still reads from the left", async () => {
        await app.open(files, "a.md", arabic);
        assert.deepEqual(await app.run(() => ({
            page: document.documentElement.dir,
            sidebarOnTheRight: document.querySelector("#sidebar").getBoundingClientRect().left > 400,
            document: getComputedStyle(document.querySelector("#rendered-content-inner p")).direction,
        })), { page: "rtl", sidebarOnTheRight: true, document: "ltr" });
        await app.mode("source");
        assert.equal(await app.run(() => getComputedStyle(document.querySelector("textarea.source-editor-pane")).direction), "ltr");
        await app.mode("edit");
        assert.equal(await app.run(() => getComputedStyle(document.querySelector(".ql-editor p")).direction), "ltr");
    });

    test("stays left to right in English", async () => {
        await app.open(files, "a.md");
        assert.equal(await app.run(() => document.documentElement.dir), "ltr");
    });

    test("the sidebar toggle sits just after Help, 20px away, in both directions", async () => {
        const placement = () => app.run(() => {
            const toggle = document.querySelector("#sidebar-toggle").getBoundingClientRect();
            const buttons = [...document.querySelectorAll(".mb-btn")];
            const help = buttons[buttons.length - 1].getBoundingClientRect();
            const rtl = document.documentElement.dir === "rtl";
            return {
                afterHelp: rtl ? toggle.right < help.left : toggle.left > help.right,
                gap: Math.round(rtl ? help.left - toggle.right : toggle.left - help.right),
            };
        });
        await app.open(files, "a.md", arabic);
        assert.deepEqual(await placement(), { afterHelp: true, gap: 20 });
        await app.open(files, "a.md");
        assert.deepEqual(await placement(), { afterHelp: true, gap: 20 });
    });

    test("arrow keys follow the mirrored layout", async () => {
        await app.open(files, "a.md", arabic);
        const collapsed = () => app.run(() => document.querySelector(".tree-row.tree-dir").classList.contains("collapsed"));
        const first = await collapsed();
        await key(".tree-row.tree-dir", first ? "ArrowLeft" : "ArrowRight");
        assert.equal(await collapsed(), !first);

        const width = () => app.run(() => document.querySelector("#sidebar").offsetWidth);
        const before = await width();
        await key("#sidebar-splitter", "ArrowLeft");
        await app.sleep(300);
        assert.ok(await width() > before, "Left should widen a sidebar on the right");

        await key(".mb-btn", "ArrowLeft");
        assert.equal(await app.run(() => document.activeElement === document.querySelectorAll(".mb-btn")[1]), true);
    });

    test("a context menu stays inside the window", async () => {
        await app.open(files, "a.md", arabic);
        const box = await app.run(() => {
            const row = document.querySelector(".tree-row.tree-file");
            const rect = row.getBoundingClientRect();
            const x = innerWidth - 10;
            row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: rect.top + 5 }));
            const menu = document.querySelector(".popup-menu").getBoundingClientRect();
            return { opensLeftward: menu.right <= x + 1, inside: menu.left >= 0 && menu.right <= innerWidth };
        });
        assert.deepEqual(box, { opensLeftward: true, inside: true });
    });
});

describe("shortcuts on a Hebrew or Arabic keyboard", () => {
    const press = (key, code) => app.run((k, c) => document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", { key: k, code: c, ctrlKey: true, bubbles: true, cancelable: true }),
    ), key, code);

    for (const [layout, letter] of [["Hebrew", "ד"], ["Arabic", "س"]]) {
        test(`Ctrl+S saves with the ${layout} layout`, async () => {
            await app.open({ "doc.md": "Text.\n" }, "doc.md");
            await app.mode("edit");
            await app.typeAfter("Text.", " More.");
            await press(letter, "KeyS");
            await app.written();
            assert.equal((await app.writes())[0].content, "Text. More.\n");
        });
    }

    // The editor's own shortcuts, as real key presses. [letter typed, key]
    const arabicKeys = { b: ["لا", "KeyB"], k: ["ن", "KeyK"], z: ["ئ", "KeyZ"], y: ["غ", "KeyY"] };
    const select = (word) => app.run(async (wanted) => {
        const text = document.querySelector(".ql-editor p").firstChild;
        const at = text.textContent.indexOf(wanted);
        getSelection().setBaseAndExtent(text, at, text, at + wanted.length);
        await new Promise((resolve) => setTimeout(resolve, 100));
    }, word);

    async function openToEdit() {
        await app.open({ "doc.md": "Some text.\n" }, "doc.md");
        await app.mode("edit");
    }

    test("Ctrl+B makes the selection bold with the Arabic layout", async () => {
        await openToEdit();
        await select("text");
        await app.press(...arabicKeys.b);
        await app.save();
        assert.equal((await app.writes())[0].content, "Some **text**.\n");
    });

    test("Ctrl+K adds a link with the Arabic layout", async () => {
        await openToEdit();
        await select("text");
        await app.press(...arabicKeys.k);
        await app.until(() => document.querySelector(".ql-tooltip.ql-editing"), "the link box");
    });

    test("Ctrl+Z and Ctrl+Y undo and redo with the Arabic layout", async () => {
        await openToEdit();
        await app.typeAfter("Some text.", " More.");
        const text = () => app.run(() => document.querySelector(".ql-editor").textContent);
        await app.press(...arabicKeys.z);
        assert.equal(await text(), "Some text.");
        await app.press(...arabicKeys.y);
        assert.equal(await text(), "Some text. More.");
    });

    test("Ctrl+W closes the tab, though Hebrew has a mark on that key", async () => {
        await app.open({ "doc.md": "Text.\n" }, "doc.md");
        await press("'", "KeyW");
        await app.until(() => !document.querySelector(".tab-item"), "the tab to close");
    });
});

describe("table tools", () => {
    const table = (...rows) => rows.map((cells, i) => `| ${cells.join(" | ")} |\n${i ? "" : `|${" --- |".repeat(cells.length)}\n`}`).join("");
    const HEBREW_TABLE = [["א1", "א2", "א3"], ["ב1", "ב2", "ב3"]];
    const ENGLISH_TABLE = [["a1", "a2", "a3"], ["b1", "b2", "b3"]];

    /** The cell in the second row, counting columns as written. */
    const cell = (column) => app.run((n) => {
        const r = document.querySelectorAll(".ql-editor tr")[1].children[n].getBoundingClientRect();
        return { left: r.left, right: r.right, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, column);
    const middle = (selector, text) => app.run((s, wanted) => {
        const element = [...document.querySelectorAll(s)].find((el) => !wanted || el.textContent === wanted);
        const r = element.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, selector, text ?? null);

    async function openTable(rows) {
        await app.open({ "t.md": table(...rows) }, "t.md");
        await app.mode("edit");
    }

    // [side asked for, column the cursor is in, where the new one must be]
    const cases = [["left", 1, 2], ["right", 1, 1], ["left", 2, 3], ["right", 0, 0]];
    for (const [side, column, expected] of cases) {
        test(`"Insert column ${side}" adds it on that side of a mirrored table (column ${column + 1})`, async () => {
            await openTable(HEBREW_TABLE);
            const { x, y } = await cell(column);
            await app.mouse({ x, y });
            await app.mouse(await middle(".ql-table-menus-container [data-category=column]"));
            await app.mouse(await middle(".ql-table-menus-container li", `Insert column ${side}`));
            await app.save();
            const rows = HEBREW_TABLE.map((cells) => cells.toSpliced(expected, 0, ""));
            assert.equal((await app.writes())[0].content, table(...rows));
        });
    }

    for (const [kind, rows] of [["a mirrored", HEBREW_TABLE], ["an ordinary", ENGLISH_TABLE]]) {
        test(`a dragged column edge follows the pointer in ${kind} table`, async () => {
            await openTable(rows);
            const { right, y } = await cell(1);
            await app.mouse({ x: right - 2, y }, { x: right + 50, y });
            const moved = (await cell(1)).right;
            assert.ok(Math.abs(moved - (right + 50)) < 4, `edge at ${moved}, wanted ${right + 50}`);
        });
    }
});
