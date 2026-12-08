// Renaming a file updates the links to it, and the outline lists who links here.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApp } from "./harness.mjs";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const lines = (...parts) => `${parts.join("\n")}\n`;
const read = (name) => app.run((n) => window.__disk.read(n) ?? null, name);
const all = (selector) => app.run((s) => [...document.querySelectorAll(s)].map((el) => el.textContent.trim()), selector);
const notices = () => app.run(() => [...document.querySelectorAll(".notify")].map(
    (n) => [n.querySelector("strong")?.textContent, n.textContent],
));

/** Renames a file the way a user would: F2 on its row, type, Enter. */
async function rename(file, newName) {
    await app.run((name) => {
        const row = [...document.querySelectorAll("#file-list .file-item, .tree-file")]
            .find((el) => el.querySelector(".file-label, .tree-label")?.textContent.replace(/\.md$/, "") === name);
        row.focus();
        row.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", code: "F2", bubbles: true, cancelable: true }));
    }, file.replace(/\.md$/, ""));
    await app.until(() => !!document.querySelector(".rename-row-input"), "the name box");
    await app.run((name) => {
        const input = document.querySelector(".rename-row-input");
        input.value = name;
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    }, newName);
    await app.until((name) => window.__disk.read(name) !== undefined, "the new name", newName);
    await app.sleep(500);
}

const INDEX = lines(
    "# Index",
    "",
    "See [the setup](setup.md), [again](./setup.md#install \"Install\") and [ref][s].",
    "",
    "Not these: `[code](setup.md)`, \\[text](setup.md), [other](other-setup.md).",
    "",
    "```",
    "[fenced](setup.md)",
    "```",
    "",
    "    [indented](setup.md)",
    "",
    "<a href=\"setup.md\">in HTML</a>",
    "",
    "[s]: setup.md",
);

describe("renaming a file", () => {
    test("points the links to it at the new name, and nothing else", async () => {
        const files = {
            "index.md": INDEX,
            "setup.md": "# Setup\n\n[top](setup.md#setup)\n",
            "sub/page.md": "[up](../setup.md) [root](/setup.md) [mine](setup.md)\r\n",
            "sub/setup.md": "# Another\n",
        };
        await app.open(files, "index.md");
        await rename("setup.md", "Install guide.md");

        const renamed = "Install%20guide.md";
        assert.equal(await read("index.md"), INDEX
            .replace("[the setup](setup.md)", `[the setup](${renamed})`)
            .replace("./setup.md#install", `./${renamed}#install`)
            .replace('href="setup.md"', `href="${renamed}"`)
            .replace("[s]: setup.md", `[s]: ${renamed}`));
        assert.equal(await read("Install guide.md"), `# Setup\n\n[top](${renamed}#setup)\n`);
        // The link to the other setup.md, in its own folder, stays.
        assert.equal(await read("sub/page.md"), `[up](../${renamed}) [root](/${renamed}) [mine](setup.md)\r\n`);

        const [[title, text]] = await notices();
        assert.equal(title, "Updated links in other files");
        assert.match(text, /index\.md.*sub\/page\.md|sub\/page\.md.*index\.md/);
        // The open document shows its new text.
        await app.until(() => !!document.querySelector("#rendered-content-inner a[href^='Install%20guide']"), "the reloaded page");
    });

    test("leaves a file with unsaved edits alone, and says so", async () => {
        await app.open({ "index.md": "[s](setup.md)\n\nWords.\n", "setup.md": "# Setup\n" }, "index.md");
        await app.mode("edit");
        await app.typeAfter("Words.", " Typed.");
        await rename("setup.md", "new.md");
        assert.equal(await read("index.md"), "[s](setup.md)\n\nWords.\n");
        assert.deepEqual((await notices()).map(([title]) => title), ["Links in some files weren’t updated"]);
    });

    test("an unedited file open in Edit mode keeps the new link", async () => {
        await app.open({ "index.md": "[s](setup.md)\n\nWords.\n", "setup.md": "# Setup\n" }, "index.md");
        await app.mode("edit");
        await app.sleep(500);
        await rename("setup.md", "new.md");
        await app.until(() => !!document.querySelector(".ql-editor a[href='new.md']"), "the editor to reload");
        await app.typeAfter("Words.", " Typed.");
        await app.save();
        assert.equal(await read("index.md"), "[s](new.md)\n\nWords. Typed.\n");
    });

    test("says nothing when no file links to it", async () => {
        await app.open({ "index.md": "# Index\n", "setup.md": "# Setup\n" }, "index.md");
        await rename("setup.md", "new.md");
        assert.deepEqual(await notices(), []);
        assert.equal(await read("index.md"), "# Index\n");
    });
});

describe("linked from", () => {
    const outline = () => app.run(() => document.querySelector("#sb-tab-outline").click());
    const listed = async (count) => {
        await app.until((n) => document.querySelectorAll(".backlinks .backlink, .backlinks-none").length === n, "the list", count);
        return all(".backlinks .backlink, .backlinks-none");
    };

    test("lists the files that link here, and opens them", async () => {
        await app.open({
            "target.md": "# Target\n",
            "a.md": "[t](target.md)\n",
            "sub/b.md": "[t](../target.md#target)\n",
            "c.md": "`[t](target.md)` target.md\n",
        }, "target.md");
        await outline();
        assert.deepEqual(await listed(2), ["a.md", "sub/b.md"]);
        assert.deepEqual(await all(".backlinks-title"), ["Linked from"]);
        await app.run(() => document.querySelector(".backlinks .backlink").click());
        await app.until(() => document.querySelector(".tab-item.active .tab-name")?.textContent === "a.md", "the linking file");
        assert.deepEqual(await listed(1), ["No files link here"]);
    });

    test("follows a save", async () => {
        await app.open({ "a.md": "# A\n", "b.md": "# B\n" }, "a.md");
        await outline();
        assert.deepEqual(await listed(1), ["No files link here"]);
        const show = async (name) => {
            await app.run(() => document.querySelector("#sb-tab-files").click());
            await app.run((n) => [...document.querySelectorAll("#file-list .file-item, .tree-file")]
                .find((el) => el.textContent.trim().replace(/\.md$/, "") === n).click(), name);
            await app.until((n) => document.querySelector(".tab-item.active .tab-name")?.textContent === `${n}.md`, name, name);
        };
        await show("b");
        await app.mode("source");
        await app.run(() => {
            const box = document.querySelector("textarea.source-editor-pane");
            box.focus();
            box.setSelectionRange(box.value.length, box.value.length);
        });
        await app.type("\n[a](a.md)\n");
        await app.save();
        await show("a");
        await outline();
        assert.deepEqual(await listed(1), ["b.md"]);
    });

    test("is not offered for a file opened on its own", async () => {
        const loose = "C:/elsewhere/Loose.md";
        await app.open({ "a.md": "# A\n" }, loose, {}, { outside: { [loose]: "# Loose\n" }, launch: [loose] });
        await outline();
        await app.sleep(500);
        assert.equal(await app.run(() => document.querySelectorAll(".backlinks").length), 0);
    });
});
