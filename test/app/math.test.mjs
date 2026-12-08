// Math: drawn when reading, and left exactly as written when editing.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApp } from "./harness.mjs";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const TYPED = " Typed.";
const lines = (...parts) => `${parts.join("\n")}\n`;

const formulas = () => app.until(() => !!document.querySelector("#rendered-content-inner .katex"), "math to be drawn");

/** The TeX of each formula drawn, with whether it stands on its own. */
const drawn = () => app.run(() => [...document.querySelectorAll("#rendered-content-inner .md-math")].map((el) => [
    el.querySelector("annotation")?.textContent.trim(),
    !!el.querySelector(".katex-display"),
]));

async function onlyTheEdit(source, anchor) {
    await app.open({ "doc.md": source }, "doc.md");
    await app.mode("edit");
    await app.typeAfter(anchor, TYPED);
    await app.save();
    const writes = await app.writes();
    assert.equal(writes.length, 1, `notices: ${await app.bars()}`);
    assert.equal(writes[0].content, source.replace(anchor, () => anchor + TYPED));
}

describe("reading", () => {
    test("draws formulas in a line and on their own", async () => {
        const matrix = String.raw`\begin{matrix} a & b \\ c & d \end{matrix}`;
        await app.open({ "doc.md": lines("Inline $a_1 + b_2$ here.", "", "$$", matrix, "$$", "", "```math", "E = mc^2", "```") }, "doc.md");
        await formulas();
        assert.deepEqual(await drawn(), [["a_1 + b_2", false], [matrix, true], ["E = mc^2", true]]);
    });

    test("lays a formula out along the line", async () => {
        await app.open({ "doc.md": String.raw`Euler: $e^{i\pi} + 1 = 0$ here.` + "\n" }, "doc.md");
        await formulas();
        const box = await app.run(() => {
            const { width, height } = document.querySelector("#rendered-content-inner .katex-html").getBoundingClientRect();
            return { width, height };
        });
        assert.ok(box.width > box.height * 3, `stacked: ${JSON.stringify(box)}`);
    });

    test("leaves prices, variables and code alone", async () => {
        const source = lines("It costs $5 to $10, or US$3.", "", "Set $HOME/$PATH.", "", "Use `$x$` and \\$y\\$.");
        await app.open({ "doc.md": source }, "doc.md");
        assert.deepEqual(await drawn(), []);
        assert.match(await app.run(() => document.querySelector("#rendered-content-inner").textContent), /\$5 to \$10.*\$HOME\/\$PATH.*\$x\$ and \$y\$/s);
    });

    test("does not let a formula add links or HTML", async () => {
        await app.open({ "doc.md": String.raw`$\href{https://example.invalid}{x} \htmlClass{evil}{y}$` + "\n" }, "doc.md");
        await formulas();
        assert.equal(await app.run(() => document.querySelectorAll("#rendered-content-inner a, #rendered-content-inner .evil").length), 0);
    });
});

describe("editing keeps math as written", () => {
    test("in the edited line", () => onlyTheEdit(lines(String.raw`Sum $\sum_{i=1}^{n} x_i * y_i$ and a here.`), "here."));

    test("in a formula with a matrix, beside the edited paragraph", () => onlyTheEdit(lines(
        "Before.",
        "",
        "$$",
        String.raw`\left[ a_1 \\ b_2 \right]`,
        "$$",
    ), "Before."));

    test("in a list item", () => onlyTheEdit(lines(String.raw`- Area $\pi r^2$ of a circle`, "- Other"), "of a circle"));

    /** Edits a formula of three lines, typing at the end of one of them. */
    async function typeInFormula(lineEnding, typed) {
        await app.open({ "doc.md": lines("$$", String.raw`a_1 + \alpha`, "$$") }, "doc.md");
        await app.mode("edit");
        await app.run((end) => {
            const editor = document.querySelector(".ql-editor");
            const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
            let found = null;
            while (walker.nextNode()) if (walker.currentNode.data.endsWith(end)) found = walker.currentNode;
            editor.focus();
            getSelection().setBaseAndExtent(found, found.length, found, found.length);
        }, lineEnding);
        await app.sleep(60);
        await app.type(typed);
        await app.sleep(60);
        await app.save();
        const writes = await app.writes();
        assert.equal(writes.length, 1, `notices: ${await app.bars()}`);
        return writes[0].content;
    }

    test("when the formula itself is edited", async () => {
        const content = await typeInFormula("alpha", String.raw` + \beta_2`);
        assert.equal(content, lines("$$", String.raw`a_1 + \alpha + \beta_2`, "$$"));
    });

    test("when words are typed after it", async () => {
        const content = await typeInFormula("$$", " Done.");
        assert.equal(content, lines("$$", String.raw`a_1 + \alpha`, "$$ Done."));
    });

    test("when a formula is typed", async () => {
        await app.open({ "doc.md": "Words.\n" }, "doc.md");
        await app.mode("edit");
        await app.typeAfter("Words.", " $a_1 + b_2$");
        await app.save();
        assert.deepEqual((await app.writes()).map((w) => w.content), ["Words. $a_1 + b_2$\n"]);
    });
});
