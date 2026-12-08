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

    test("Ctrl+W closes the tab, though Hebrew has a mark on that key", async () => {
        await app.open({ "doc.md": "Text.\n" }, "doc.md");
        await press("'", "KeyW");
        await app.until(() => !document.querySelector(".tab-item"), "the tab to close");
    });
});
