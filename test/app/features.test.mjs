// Searching a folder, and opening a file from the file manager.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { FOLDER, startApp } from "./harness.mjs";

const LOOSE = "C:/elsewhere/Loose.md";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const text = (selector) => app.run((s) => document.querySelector(s)?.textContent.trim() ?? null, selector);
const all = (selector) => app.run((s) => [...document.querySelectorAll(s)].map((el) => el.textContent.trim()), selector);
const click = (selector) => app.run((s) => document.querySelector(s).click(), selector);

describe("search in all files", () => {
    const files = {
        "a.md": "# First\n\nNothing to see.\n",
        "b.md": "# Second\n\nThe heron stands.\n\nA second HERON flies.\n",
        "sub/c.md": "# Third\n\n<img src=x onerror=\"window.ran = true\"> heron\n",
    };

    async function search(query) {
        await app.open(files, "a.md");
        await app.shortcut("F", "KeyF", true);
        await app.until(() => document.activeElement?.id === "search-input", "the search box");
        await app.type(query);
        await app.until(() => !document.getElementById("search-summary").hidden, "results");
    }

    test("lists every match with its file and line", async () => {
        await search("heron");
        assert.deepEqual(await all(".search-file"), ["b.md", "sub/c.md"]);
        assert.deepEqual(await all(".search-line"), ["3", "5", "3"]);
        assert.equal(await text("#search-summary"), "Matches: 3, files: 2");
    });

    test("opens a result at that match", async () => {
        await search("heron");
        await app.run(() => document.querySelectorAll(".search-hit")[1].click());
        await app.until(() => document.getElementById("find-count").textContent !== "", "the find bar");
        assert.equal(await text(".tab-item.active .tab-name"), "b.md");
        assert.equal(await text("#find-count"), "2 of 2");
        // The results stay, for the next one.
        assert.equal((await all(".search-hit")).length, 3);
    });

    test("shows document text as text", async () => {
        await search("heron");
        assert.equal(await app.run(() => document.querySelectorAll("#search-results img").length), 0);
        assert.equal(await app.run(() => window.ran === true), false);
    });

    test("says when there is nothing", async () => {
        await search("walrus");
        assert.equal(await text("#search-summary"), "No results");
        assert.equal((await all(".search-hit")).length, 0);
    });
});

describe("a file opened from the file manager", () => {
    const system = { outside: { [LOOSE]: "# Loose\n\nOne line.\n" }, launch: [LOOSE] };
    const open = () => app.open({ "a.md": "# In the folder\n" }, LOOSE, {}, system);

    test("opens by itself, without the last folder", async () => {
        await open();
        assert.deepEqual(await all(".tab-item .tab-name"), ["Loose.md"]);
        assert.equal(await text("#rendered-content-inner h1"), "Loose");
        assert.equal((await all("#file-list .file-item")).length, 0);
    });

    test("saves back to where it came from", async () => {
        await open();
        await app.mode("edit");
        await app.typeAfter("One line.", " Typed.");
        await app.save();
        assert.deepEqual(await app.writes(), [{ file: LOOSE, content: "# Loose\n\nOne line. Typed.\n" }]);
    });

    test("leaves another window's folders alone", async () => {
        await open();
        const theirs = ["D:/opened/meanwhile", FOLDER];
        await app.run((folders) => window.__disk.setSettings({ recent_folders: folders }), theirs);
        // Anything that saves the settings.
        await click("#autosave-btn");
        await app.until(() => window.__disk.settings().auto_save === true, "the setting to be saved");
        assert.deepEqual(await app.run(() => window.__disk.settings().recent_folders), theirs);
    });
});
