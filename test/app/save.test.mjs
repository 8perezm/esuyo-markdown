// Saving must change only what was edited. Run with `npm test`.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startApp } from "./harness.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SAMPLES = JSON.parse(fs.readFileSync(path.join(REPO, "store-assets/scripts/sample-names.json"), "utf8"));
const TYPED = " Typed.";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

/** Opens `source` in Edit mode, types after `anchor`, saves; returns the file written. */
async function editAndSave(source, anchor, settings) {
    await app.open({ "doc.md": source }, "doc.md", settings);
    await app.mode("edit");
    await app.typeAfter(anchor, TYPED);
    await app.save();
    const writes = await app.writes();
    assert.equal(writes.length, 1, `expected one write, got ${writes.length}; notices: ${await app.bars()}`);
    return writes[0].content;
}

/** The edit, and nothing else: `source` with the typed text after `anchor`. */
async function onlyTheEdit(source, anchor) {
    assert.ok(source.includes(anchor), `fixture is missing ${anchor}`);
    assert.equal(await editAndSave(source, anchor), source.replace(anchor, () => anchor + TYPED));
}

const lines = (...parts) => `${parts.join("\n")}\n`;

const MIXED = lines(
    "---",
    "title: Trip notes",
    "tags: [a, b]",
    "---",
    "",
    "# Trip notes",
    "",
    "<!-- keep this comment -->",
    "",
    "Opening paragraph.",
    "",
    "Second paragraph with **bold**, *italic*, `code` and a [link][ref].",
    "",
    "***",
    "",
    "Setext heading",
    "--------------",
    "",
    "* starred item",
    "* another one",
    "",
    "~~~",
    "tilde fence",
    "~~~",
    "",
    "Term with H<sub>2</sub>O and a footnote[^1].",
    "",
    "> [!NOTE]",
    "> Alert text.",
    "",
    "|Left|Right|",
    "|:---|----:|",
    "|a   |    b|",
    "",
    "Closing paragraph.",
    "",
    "[ref]: https://example.com/ \"Example\"",
    "[^1]: The footnote.",
);

describe("only the edited text changes", () => {
    test("in a document full of other constructs", () => onlyTheEdit(MIXED, "Opening paragraph."));

    test("at the end of the same document", () => onlyTheEdit(MIXED, "Closing paragraph."));

    test("with Windows line endings", () => onlyTheEdit(MIXED.replaceAll("\n", "\r\n"), "Opening paragraph."));

    test("with a byte order mark", () => onlyTheEdit(`﻿${MIXED}`, "Opening paragraph."));

    test("without a final newline", () => onlyTheEdit("# Title\n\nLast words.", "Last words."));

    test("in a table cell", () => onlyTheEdit(lines(
        "Before.",
        "",
        "| City | Country |",
        "| --- | --- |",
        "| Cairo | Egypt |",
        "| Lima | Peru |",
        "",
        "After.",
    ), "Egypt"));

    test("in a task list, keeping the ticks", () => onlyTheEdit(lines(
        "- [x] Pack the bags",
        "- [ ] Book the train",
        "- [ ] Water the plants",
    ), "Book the train"));

    test("in a nested list", () => onlyTheEdit(lines(
        "- First",
        "  - Inner one",
        "  - Inner two",
        "- Last",
    ), "Inner one"));

    test("in a numbered list", () => onlyTheEdit(lines(
        "1. First",
        "2. Second",
        "3. Third",
    ), "Second"));

    test("in a numbered list that starts at 3", () => onlyTheEdit(lines(
        "3. Third",
        "4. Fourth",
        "5. Fifth",
    ), "Fourth"));

    test("on the first line of a list that starts at 0", () => onlyTheEdit(lines(
        "0. Zeroth",
        "1. First",
    ), "Zeroth"));

    test("in a list that continues after a paragraph", () => onlyTheEdit(lines(
        "1. One",
        "2. Two",
        "",
        "In between.",
        "",
        "3. Three",
        "4. Four",
    ), "Four"));

    test("in a nested list that starts at 5", () => onlyTheEdit(lines(
        "7. Outer",
        "   5. Inner five",
        "   6. Inner six",
        "8. Last",
    ), "Inner six"));

    test("after a hard line break", () => onlyTheEdit(lines(
        "**Population:** 9 million  ",
        "**Language:** English  ",
        "**Currency:** Pound",
        "",
        "---",
    ), "Pound"));

    test("inside a code block", () => onlyTheEdit(lines(
        "```js",
        "const a = 1;",
        "const b  =  2; // spaces",
        "```",
    ), "const a = 1;"));

    test("in a quotation", () => onlyTheEdit(lines("> A wise saying.", "", "Then prose."), "A wise saying."));

    test("in Source mode, keeping Windows line endings", async () => {
        const source = "# Title\r\n\r\nSome text.\r\n";
        await app.open({ "doc.md": source }, "doc.md");
        await app.mode("source");
        await app.run(() => {
            const box = document.querySelector("textarea.source-editor-pane");
            box.value = box.value.replace("Some text.", "Other text.");
            box.dispatchEvent(new Event("input", { bubbles: true }));
            box.focus();
        });
        await app.save();
        assert.deepEqual((await app.writes()).map((w) => w.content), ["# Title\r\n\r\nOther text.\r\n"]);
    });
});

describe("saving holds back when it should", () => {
    test("opening and leaving Edit mode writes nothing", async () => {
        await app.open({ "doc.md": MIXED }, "doc.md", { auto_save: true });
        await app.mode("edit");
        await app.save();
        await app.mode("read");
        await app.save();
        await app.sleep(2000);
        assert.deepEqual(await app.writes(), []);
    });

    // The editor has no subscript, so rewriting this paragraph would lose it.
    const LOSSY = lines("Water is H<sub>2</sub>O, always.", "", "Other.");

    test("an edit that would lose formatting waits for an answer", async () => {
        await app.open({ "doc.md": LOSSY }, "doc.md", { auto_save: true });
        await app.mode("edit");
        await app.typeAfter("always.", TYPED);
        await app.sleep(2500); // Longer than the auto-save delay.
        await app.save();
        assert.deepEqual(await app.writes(), []);
        assert.ok((await app.bars()).length > 0, "no warning shown");
        await app.answer("Save anyway");
        assert.equal((await app.writes()).length, 1);
    });

    test("auto-save writes an ordinary edit", async () => {
        await app.open({ "doc.md": "Hello.\n" }, "doc.md", { auto_save: true });
        await app.mode("edit");
        await app.typeAfter("Hello.", TYPED);
        await app.written();
        assert.deepEqual((await app.writes()).map((w) => w.content), [`Hello.${TYPED}\n`]);
    });

    test("a file changed by another program is not overwritten", async () => {
        await app.open({ "doc.md": "Mine.\n" }, "doc.md");
        await app.mode("edit");
        await app.typeAfter("Mine.", TYPED);
        await app.change("doc.md", "Theirs.\n");
        await app.save();
        assert.deepEqual(await app.writes(), []);
        assert.equal(await app.run(() => window.__disk.read("doc.md")), "Theirs.\n");
        await app.answer("Keep mine");
        await app.save();
        assert.deepEqual((await app.writes()).map((w) => w.content), [`Mine.${TYPED}\n`]);
    });
});

// Real documents: type after the first long paragraph and expect one changed line.
describe("sample documents", () => {
    const listed = (folder) => fs.readdirSync(folder, { recursive: true })
        .map((name) => name.replaceAll("\\", "/"))
        .filter((name) => name.endsWith(".md"))
        .sort();
    const cases = [
        ...listed(path.join(REPO, "sample/en")).map((name) => ["en", name]),
        // One page in each other script and language.
        ...Object.keys(SAMPLES).filter((lang) => lang !== "en")
            .map((lang) => [lang, SAMPLES[lang].files["welcome.md"] || "welcome.md"]),
    ];

    for (const [lang, name] of cases) {
        test(`${lang}/${name}`, async () => {
            const source = fs.readFileSync(path.join(REPO, "sample", lang, name), "utf8");
            await app.open({ "doc.md": source }, "doc.md");
            await app.mode("edit");
            const anchor = await app.run(() => {
                const plain = [...document.querySelector(".ql-editor").children]
                    .filter((el) => el.tagName === "P" && !el.querySelector("br, .ql-hardbreak"))
                    .map((el) => el.textContent)
                    .filter((text) => text.trim().length >= 12);
                return plain[0] ?? null;
            });
            assert.ok(anchor, "no paragraph to edit");
            await app.typeAfter(anchor, TYPED);
            await app.save();
            const writes = await app.writes();
            assert.equal(writes.length, 1, `notices: ${await app.bars()}`);

            const was = source.split("\n");
            const now = writes[0].content.split("\n");
            assert.equal(now.length, was.length, "the number of lines changed");
            const changed = now.map((line, i) => i).filter((i) => now[i] !== was[i]);
            assert.equal(changed.length, 1, `changed lines: ${changed.map((i) => `\n${was[i]} -> ${now[i]}`)}`);
            assert.equal(now[changed[0]].replace(TYPED, ""), was[changed[0]]);
        });
    }
});

// Loading a file into the editor must not be an undo step.
describe("undo in Edit mode", () => {
    const source = lines("# Title", "", "Some text.", "", "| a | b |", "| --- | --- |", "| 1 | 2 |");
    const shown = () => app.run(() => document.querySelector(".ql-editor").textContent);
    const undo = async (times) => { for (let i = 0; i < times; i++) await app.press("z", "KeyZ"); };

    test("does nothing before anything is typed", async () => {
        await app.open({ "doc.md": source }, "doc.md");
        await app.mode("edit");
        const loaded = await shown();
        await undo(3);
        assert.equal(await shown(), loaded);
    });

    test("stops at the file as it was opened, however soon after typing starts", async () => {
        await app.open({ "doc.md": source }, "doc.md");
        await app.mode("edit");
        const loaded = await shown();
        await app.typeAfter("Some text.", TYPED);
        await undo(3);
        assert.equal(await shown(), loaded);
    });
});
