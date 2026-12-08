// Mermaid diagrams: drawn as images when reading, left alone when editing.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApp } from "./harness.mjs";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const fence = (...source) => ["```mermaid", ...source, "```"].join("\n");
const FLOW = fence("flowchart LR", "  A[Start] --> B[End]");

const settled = (count) => app.until(
    (n) => document.querySelectorAll("#rendered-content-inner .md-diagram img, #rendered-content-inner .diagram-error").length === n,
    "the diagrams", count,
);
const drawings = () => app.run(() => [...document.querySelectorAll("#rendered-content-inner .md-diagram img")].map(
    (img) => ({ svg: decodeURIComponent(img.src.slice(img.src.indexOf(",") + 1)), width: img.naturalWidth }),
));
/** Nothing Mermaid uses while drawing may stay in the page. */
const leftovers = () => app.run(() => document.querySelectorAll("body [id*='mermaid-drawing']").length);

describe("diagrams", () => {
    test("are drawn as pictures", async () => {
        await app.open({ "doc.md": `# Flow\n\n${FLOW}\n\n${fence("sequenceDiagram", "  Ann->>Ben: Hello")}\n` }, "doc.md");
        await settled(2);
        const [flow, sequence] = await drawings();
        assert.ok(flow.svg.startsWith("<svg") && flow.width > 50, "no drawing");
        assert.match(flow.svg, /Start/);
        assert.match(sequence.svg, /Hello/);
        assert.equal(await leftovers(), 0);
    });

    test("keep their source, with a note, when they cannot be drawn", async () => {
        await app.open({ "doc.md": `${fence("flowchart LR", "  A[unclosed")}\n\n${FLOW}\n` }, "doc.md");
        await settled(2);
        assert.equal(await app.run(() => document.querySelector(".md-diagram code")?.textContent.includes("A[unclosed")), true);
        assert.deepEqual(await app.run(() => [...document.querySelectorAll(".diagram-error")].map((p) => p.textContent)), ["This diagram couldn’t be drawn."]);
        assert.equal((await drawings()).length, 1);
        assert.equal(await leftovers(), 0);
    });

    test("cannot loosen the safety settings or restyle the app", async () => {
        const source = fence(
            `%%{init: {"securityLevel": "loose", "themeCSS": "body { display: none }"}}%%`,
            "flowchart LR",
            `  A["<img src=x onerror='window.__ran=1'>"] --> B`,
            `  click A call alert()`,
        );
        await app.open({ "doc.md": `${source}\n` }, "doc.md");
        await settled(1);
        await app.sleep(300);
        assert.equal(await app.run(() => window.__ran ?? null), null);
        assert.notEqual(await app.run(() => getComputedStyle(document.body).display), "none");
        const [drawing] = await drawings();
        assert.doesNotMatch(drawing?.svg ?? "", /onerror|display: none/);
    });

    test("follow the theme", async () => {
        await app.open({ "doc.md": `${FLOW}\n` }, "doc.md");
        await settled(1);
        const [light] = await drawings();
        await app.run(() => document.querySelector('[data-theme-opt="dark"]').click());
        await app.until(() => document.documentElement.dataset.theme === "dark" && document.querySelector(".md-diagram").dataset.theme === "dark", "the dark drawing");
        await app.sleep(1500);
        const [dark] = await drawings();
        assert.notEqual(dark.svg.replace(/mermaid-drawing-\d+/g, ""), light.svg.replace(/mermaid-drawing-\d+/g, ""));
    });

    test("stay as written when the text beside them is edited", async () => {
        const source = `Before.\n\n${FLOW}\n\nAfter.\n`;
        await app.open({ "doc.md": source }, "doc.md");
        await app.mode("edit");
        await app.typeAfter("After.", " Typed.");
        await app.save();
        assert.deepEqual((await app.writes()).map((w) => w.content), [source.replace("After.", "After. Typed.")]);
    });

    test("keep their language when their own source is edited", async () => {
        await app.open({ "doc.md": `${FLOW}\n` }, "doc.md");
        await app.mode("edit");
        await app.typeAfter("B[End]", " --> C");
        await app.save();
        assert.deepEqual((await app.writes()).map((w) => w.content), [`${FLOW.replace("B[End]", "B[End] --> C")}\n`], `notices: ${await app.bars()}`);
    });
});
