// Numbered lists, links in a file opened on its own, pictures after Save As,
// and settings shared between windows.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { FOLDER, startApp } from "./harness.mjs";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const text = (selector) => app.run((s) => document.querySelector(s)?.textContent.trim() ?? null, selector);
const all = (selector) => app.run((s) => [...document.querySelectorAll(s)].map((el) => el.textContent.trim()), selector);
const click = (selector) => app.run((s) => document.querySelector(s).click(), selector);
const heading = (name) => app.until(
    (n) => document.querySelector("#rendered-content-inner h1")?.textContent === n, `${name} to show`, name,
);

/** Puts the caret at the end of the editor line holding `needle`, then presses keys. */
async function press(needle, ...keys) {
    await app.typeAfter(needle, "");
    for (const key of keys) {
        await app.run((k) => {
            const editor = document.querySelector(".ql-editor");
            editor.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
        }, key);
        await app.sleep(80);
    }
}

describe("numbering in Edit mode", () => {
    const numbers = () => app.run(() => [...document.querySelectorAll(".ql-editor li")].map((li) => li.style.counterSet.split(" ").slice(0, 2).join(" ")));

    test("shows where the list starts", async () => {
        await app.open({ "a.md": "3. Third\n4. Fourth\n" }, "a.md");
        await app.mode("edit");
        assert.deepEqual(await numbers(), ["list-0 3", ""]);
        // Looking is not editing.
        assert.equal(await app.run(() => document.querySelectorAll(".tab-item.dirty").length), 0);
    });

    test("carries on through an added item", async () => {
        await app.open({ "a.md": "3. Third\n4. Fourth\n" }, "a.md");
        await app.mode("edit");
        await press("Third", "Enter");
        await app.type("New");
        await app.sleep(80);
        await app.save();
        assert.deepEqual(await app.writes(), [{ file: "a.md", content: "3. Third\n4. New\n5. Fourth\n" }]);
    });

    test("an item indented under it counts from 1", async () => {
        await app.open({ "a.md": "3. Third\n" }, "a.md");
        await app.mode("edit");
        await press("Third", "Enter", "Tab");
        await app.type("Inner");
        await app.sleep(80);
        await app.save();
        const [{ content }] = await app.writes();
        assert.match(content, /^3\. Third\n +1\. Inner\n$/);
    });

    test("a later list of its own counts from 1", async () => {
        await app.open({ "a.md": "3. Third\n" }, "a.md");
        await app.mode("edit");
        // Enter on an empty item leaves the list.
        await press("Third", "Enter", "Enter");
        await app.type("Words.");
        await app.sleep(80);
        await press("Words.", "Enter");
        await app.run(() => document.querySelector(".ql-toolbar-pane button.ql-list[value='ordered'], button.ql-list[value='ordered']").click());
        await app.type("Fresh");
        await app.sleep(80);
        await app.save();
        const [{ content }] = await app.writes();
        assert.match(content, /^3\. Third\n\nWords\.\n\n1\. Fresh\n$/);
    });
});

describe("links in a file opened on its own", () => {
    const START = "C:/elsewhere/Start.md";
    const system = {
        outside: {
            [START]: "# Start\n\n[Next](sub/Next%20page.md)\n\n[Gone](gone.md)\n",
            "C:/elsewhere/sub/Next page.md": "# Next\n\n[Up](../Start.md)\n",
        },
        launch: [START],
    };
    const open = () => app.open({ "a.md": "# In the folder\n" }, START, {}, system);

    test("open the other file, and Back returns", async () => {
        await open();
        await click("#rendered-content-inner a[href='sub/Next%20page.md']");
        await heading("Next");
        assert.deepEqual(await all(".tab-item .tab-name"), ["Start.md", "Next page.md"]);
        await click("#nav-back");
        await heading("Start");
    });

    test("say when there is no such file", async () => {
        await open();
        await click("#rendered-content-inner a[href='gone.md']");
        await app.until(() => document.querySelector(".notify strong")?.textContent === "Couldn’t open gone.md.", "the notice");
        assert.deepEqual(await all(".tab-item .tab-name"), ["Start.md"]);
    });
});

describe("Save As to another folder", () => {
    const source = "![a](img/a%20b.png)\n\n![b](../shared.png)\n\n![c](https://example.invalid/c.png)\n";
    const saveAs = async (target) => {
        await app.open({ "sub/doc.md": source }, "sub/doc.md", {}, { saveAs: target });
        await app.shortcut("S", "KeyS", true);
        await app.until(() => window.__disk.writes.length > 0, "the new file");
        await app.sleep(400);
        return app.run(() => window.__disk.copied);
    };

    test("copies the pictures along, and says when one cannot come", async () => {
        const copied = await saveAs(`${FOLDER}/sub/deeper/doc.md`);
        assert.deepEqual(copied, [{ from: `${FOLDER}/sub/doc.md`, to: `${FOLDER}/sub/deeper/doc.md`, pictures: ["img/a b.png"] }]);
        assert.deepEqual(await app.bars(), ["Some pictures weren’t copied, so their links may not work"]);
    });

    test("has nothing to copy in the same folder", async () => {
        assert.deepEqual(await saveAs(`${FOLDER}/sub/copy.md`), []);
        assert.deepEqual(await app.bars(), []);
    });
});

describe("a long path above the document", () => {
    test("shortens before it reaches the mode buttons", async () => {
        const file = `C:/${"a-rather-long-folder-name/".repeat(12)}Notes.md`;
        await app.open({ "a.md": "# A\n" }, file, {}, { outside: { [file]: "# Notes\n" }, launch: [file] });
        const box = await app.run(() => {
            const rect = (el) => el.getBoundingClientRect();
            const bar = document.querySelector("#breadcrumbs");
            const name = bar.querySelector(".crumb.last");
            return {
                text: bar.textContent,
                bar: rect(bar).right,
                name: [rect(name).right, rect(name).width, name.scrollWidth],
                buttons: rect(document.querySelector('[data-mode="read"]')).left,
            };
        });
        assert.equal(box.text, file);
        assert.ok(box.bar <= box.buttons, "the path bar reaches the buttons");
        const [right, width, needed] = box.name;
        assert.ok(right <= box.bar + 1 && width + 1 >= needed, `the file name is cut off: ${JSON.stringify(box)}`);
    });
});

describe("settings shared between windows", () => {
    const saved = () => app.run(() => window.__disk.settings());

    test("a window does not undo what another one saved", async () => {
        await app.open({ "a.md": "# A\n" }, "a.md", { theme: "light" });
        const theirs = { theme: "dark", default_font_size: 20, folder_tabs: { "D:/other": { tabs: ["D:/other/x.md"], active: null } }, recent_folders: [FOLDER, "D:/other"] };
        await app.run((changes) => {
            const current = window.__disk.settings();
            window.__disk.setSettings({ ...changes, folder_tabs: { ...current.folder_tabs, ...changes.folder_tabs } });
        }, theirs);
        await click("#autosave-btn");
        await app.until(() => window.__disk.settings().auto_save === true, "the setting to be saved");
        const now = await saved();
        assert.equal(now.theme, "dark");
        assert.equal(now.default_font_size, 20);
        assert.deepEqual(now.recent_folders, theirs.recent_folders);
        assert.deepEqual(now.folder_tabs["D:/other"], theirs.folder_tabs["D:/other"]);
        assert.deepEqual(now.folder_tabs[FOLDER].tabs, [`${FOLDER}/a.md`]);
    });

    test("this window's own change still wins", async () => {
        await app.open({ "a.md": "# A\n" }, "a.md");
        await app.run(() => window.__disk.setSettings({ auto_save: true }));
        await click("#autosave-btn");
        await app.sleep(500);
        await click("#autosave-btn");
        await app.until(() => window.__disk.settings().auto_save === false, "the setting to be saved");
        assert.equal(await text(".tab-item.active .tab-name"), "a.md");
    });
});

describe("hidden folders setting", () => {
    const lastHide = async (command) => app.run(
        (c) => window.__disk.calls.filter((x) => x.command === c).at(-1)?.args?.hideHiddenFolders,
        command,
    );

    test("defaults on, flows to scan and watcher, and toggles live", async () => {
        await app.open({ "a.md": "# A\n", ".hidden/b.md": "# B\n" }, "a.md");
        await app.until(
            () => window.__disk.calls.some((c) => c.command === "revalidate_folder_scan"),
            "the background revalidation",
        );
        assert.equal(await lastHide("scan_md_files"), true);
        assert.equal(await lastHide("start_watching"), true);
        assert.equal(await lastHide("revalidate_folder_scan"), true);

        await app.shortcut(",", "Comma");
        await app.until(
            () => !document.querySelector("#settings-page")?.classList.contains("hidden"),
            "settings to open",
        );
        assert.equal(await app.run(() => document.querySelector("#hide-hidden-checkbox")?.checked), true);

        await click("#hide-hidden-checkbox");
        await app.until(() => window.__disk.settings().hide_hidden_folders === false, "the setting to save off");
        await app.until(
            (c) => window.__disk.calls.filter((x) => x.command === c).at(-1)?.args?.hideHiddenFolders === false,
            "the watcher to restart off", "start_watching",
        );
        assert.equal(await lastHide("scan_md_files"), false);

        await click("#hide-hidden-checkbox");
        await app.until(() => window.__disk.settings().hide_hidden_folders === true, "the setting to save on");
        await app.until(
            (c) => window.__disk.calls.filter((x) => x.command === c).at(-1)?.args?.hideHiddenFolders === true,
            "the watcher to restart on", "start_watching",
        );
    });
});
