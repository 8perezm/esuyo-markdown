// Pictures stored with a document, callouts, and Back and Forward.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { FOLDER, startApp } from "./harness.mjs";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const text = (selector) => app.run((s) => document.querySelector(s)?.textContent.trim() ?? null, selector);
const all = (selector) => app.run((s) => [...document.querySelectorAll(s)].map((el) => el.textContent.trim()), selector);
const click = (selector) => app.run((s) => document.querySelector(s).click(), selector);
const active = () => text(".tab-item.active .tab-name");
const asked = () => app.run(() => [...new Set(window.__disk.asked)]);
const loaded = (selector) => app.until(
    (s) => [...document.querySelectorAll(s)].some((img) => img.src.startsWith("blob:") && img.complete && img.naturalWidth > 0),
    `a picture in ${selector}`, selector,
);

/** Pastes (or drops) a picture file into whatever matches `selector`. */
const give = (selector, how, name = "image.png") => app.run((s, kind, fileName) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], fileName, { type: "image/png" }));
    const target = document.querySelector(s);
    const box = target.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, clientX: box.left + 5, clientY: box.top + 5 };
    if (kind === "paste") target.dispatchEvent(new ClipboardEvent("paste", { ...at, clipboardData: data }));
    else target.dispatchEvent(new DragEvent("drop", { ...at, dataTransfer: data }));
}, selector, how, name);

const picture = "# Pictures\n\nBefore.\n\n![A cat](img/my%20cat.png)\n\n<img src=\"../notes/img/b.png\" width=\"20\">\n\nAfter.\n";
const onDisk = { pictures: ["sub/img/my cat.png", "notes/img/b.png"] };

describe("pictures stored with a document", () => {
    const open = () => app.open({ "sub/doc.md": picture }, "sub/doc.md", {}, onDisk);

    test("are shown in Read mode", async () => {
        await open();
        await loaded("#rendered-content-inner img[alt='A cat']");
        assert.deepEqual((await asked()).sort(), [`${FOLDER}/notes/img/b.png`, `${FOLDER}/sub/img/my cat.png`]);
    });

    test("are shown in Edit mode, which leaves the file alone", async () => {
        await open();
        await app.mode("edit");
        await loaded(".ql-editor img");
        await app.sleep(300);
        assert.equal(await app.run(() => document.querySelectorAll(".tab-item.dirty").length), 0);
        await app.save();
        const writes = await app.writes();
        assert.ok(writes.every((w) => w.content === picture), JSON.stringify(writes));
    });

    test("keep their paths when the text beside them is edited", async () => {
        await open();
        await app.mode("edit");
        await app.typeAfter("Before.", " Typed.");
        await app.save();
        assert.deepEqual(await app.writes(), [{ file: "sub/doc.md", content: picture.replace("Before.", "Before. Typed.") }]);
    });

    test("keep their path when their own line is edited", async () => {
        const source = "Look: ![A cat](img/my%20cat.png) here.\n";
        await app.open({ "sub/doc.md": source }, "sub/doc.md", {}, onDisk);
        await app.mode("edit");
        await app.typeAfter("here.", " Typed.");
        await app.save();
        assert.deepEqual(await app.writes(), [{ file: "sub/doc.md", content: "Look: ![A cat](img/my%20cat.png) here. Typed.\n" }]);
    });

    test("show a missing one as broken, not as a request to the app", async () => {
        await app.open({ "a.md": "![gone](nowhere.png)\n" }, "a.md");
        await app.until(() => document.querySelector("#rendered-content-inner img").getAttribute("src") === "data:,", "the fallback");
        assert.equal(await app.run(() => performance.getEntriesByType("resource").some((r) => r.name.includes("nowhere"))), false);
    });
});

describe("adding a picture", () => {
    const open = () => app.open({ "My notes.md": "Start.\n" }, "My notes.md");

    test("by pasting in Edit mode saves a file and links to it", async () => {
        await open();
        await app.mode("edit");
        await app.typeAfter("Start.", " ");
        await give(".ql-editor", "paste");
        await loaded(".ql-editor img");
        await app.save();
        assert.deepEqual(await app.run(() => window.__disk.saved), [{ file: `${FOLDER}/My notes-image.png`, bytes: 4 }]);
        const [{ content }] = await app.writes();
        assert.match(content, /!\[\]\(My%20notes-image\.png\)/);
        assert.doesNotMatch(content, /data:|blob:/);
    });

    test("by pasting in Source mode", async () => {
        await open();
        await app.mode("source");
        await app.run(() => {
            const box = document.querySelector("textarea.source-editor-pane");
            box.focus();
            box.setSelectionRange(box.value.length, box.value.length);
        });
        await give("textarea.source-editor-pane", "paste");
        await app.until(() => document.querySelector("textarea.source-editor-pane").value.includes("!["), "the link");
        await app.save();
        assert.deepEqual(await app.writes(), [{ file: "My notes.md", content: "Start.\n![](My%20notes-image.png)" }]);
    });

    test("by dropping a file keeps its name", async () => {
        await open();
        await app.mode("source");
        await give("textarea.source-editor-pane", "drop", "Holiday (1).png");
        await app.until(() => document.querySelector("textarea.source-editor-pane").value.includes("!["), "the link");
        const value = await app.run(() => document.querySelector("textarea.source-editor-pane").value);
        assert.match(value, /!\[\]\(Holiday%20%281%29\.png\)/);
    });
});

describe("callouts", () => {
    const source = [
        "> [!NOTE]\n> Remember this.",
        "> [!warning]\n>\n> Careful.",
        "> [!TIP]\n> - one\n> - two",
        "> [!NOTE] not alone on its line",
        "> An ordinary quote.",
        "```\n> [!NOTE]\n```",
    ].join("\n\n") + "\n";

    test("are drawn as titled boxes", async () => {
        await app.open({ "a.md": source }, "a.md");
        assert.deepEqual(await all(".callout-title"), ["Note", "Warning", "Tip"]);
        assert.equal(await text(".callout-note p:not(.callout-title)"), "Remember this.");
        const quotes = await all("#rendered-content-inner blockquote:not(.callout)");
        assert.deepEqual(quotes, ["[!NOTE] not alone on its line", "An ordinary quote."]);
    });

    test("keep their marker when edited", async () => {
        const note = "> [!note]\n> Remember this.\n";
        await app.open({ "a.md": note }, "a.md");
        await app.mode("edit");
        await app.typeAfter("Remember this.", " Typed.");
        await app.save();
        assert.deepEqual(await app.writes(), [{ file: "a.md", content: "> [!note]\n> Remember this. Typed.\n" }]);
    });
});

describe("Back and Forward", () => {
    const filler = Array.from({ length: 80 }, (_, i) => `Line ${i}.`).join("\n\n");
    const files = {
        "a.md": `# A\n\n[To B](b.md)\n\n[Down](#the-end)\n\n${filler}\n\n## The end\n\n${filler}\n`,
        "b.md": "# B\n",
    };
    const open = () => app.open(files, "a.md");
    const key = (name) => app.run((k) => document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", { key: k, altKey: true, bubbles: true, cancelable: true }),
    ), name);
    const disabled = (id) => app.run((i) => document.getElementById(i).disabled, id);
    const shows = (name) => app.until(
        (n) => document.querySelector("#rendered-content-inner h1")?.textContent === n, `${name} to show`, name,
    );
    const scrolled = () => app.run(() => document.getElementById("rendered-content").scrollTop);

    test("start with nowhere to go", async () => {
        await open();
        assert.equal(await disabled("nav-back"), true);
        assert.equal(await disabled("nav-forward"), true);
    });

    test("return across documents", async () => {
        await open();
        await click("#rendered-content-inner a[href='b.md']");
        await shows("B");
        await click("#nav-back");
        await shows("A");
        assert.equal(await disabled("nav-forward"), false);
        await key("ArrowRight");
        await shows("B");
    });

    test("return to the place left by a link within a document", async () => {
        await open();
        assert.equal(await scrolled(), 0);
        await click("#rendered-content-inner a[href='#the-end']");
        await app.until(() => document.getElementById("rendered-content").scrollTop > 500, "the jump");
        await key("ArrowLeft");
        await app.until(() => document.getElementById("rendered-content").scrollTop < 20, "the top again");
        await key("ArrowRight");
        await app.until(() => document.getElementById("rendered-content").scrollTop > 500, "the jump again");
    });

    test("reopen a closed tab", async () => {
        await open();
        await click("#rendered-content-inner a[href='b.md']");
        await shows("B");
        await app.run(() => [...document.querySelectorAll(".tab-item")].find((t) => t.querySelector(".tab-name").textContent === "a.md").querySelector(".tab-close").click());
        await click("#nav-back");
        await shows("A");
        assert.equal(await active(), "a.md");
    });
});
