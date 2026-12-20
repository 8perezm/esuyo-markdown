// Runs the real app in a headless browser, with the Rust backend replaced by an
// in-memory disk, so tests can open, edit and save files and read the result.
//
// Needs Node 22+ and an installed Edge or Chrome (or set BROWSER to one).

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const FOLDER = "C:/notes";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
    const windows = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA]
        .filter(Boolean)
        .flatMap((root) => [`${root}/Microsoft/Edge/Application/msedge.exe`, `${root}/Google/Chrome/Application/chrome.exe`]);
    const candidates = [
        process.env.BROWSER,
        ...windows,
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/microsoft-edge",
    ];
    const found = candidates.find((file) => file && fs.existsSync(file));
    if (!found) throw new Error("No Edge or Chrome found; set BROWSER to its path");
    return found;
}

/** Stands in for Tauri. Runs inside the page, before the app's own scripts. */
function fakeBackend(folder, files, extraSettings, { outside = {}, launch = [], pictures = [], saveAs = null }) {
    const disk = new Map(Object.entries(files).map(([name, text]) => [`${folder}/${name}`, text]));
    for (const [file, text] of Object.entries(outside)) disk.set(file, text);
    let waiting = [...launch];
    const inFolder = () => [...disk.keys()].filter((file) => file.startsWith(`${folder}/`)).sort();
    const writes = [];
    const calls = [];
    // One red pixel, standing for every picture on the disk.
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const images = new Set(pictures.map((name) => `${folder}/${name}`));
    const saved = [];
    const asked = [];
    const copied = [];
    let settings = {
        recent_folders: [folder],
        folder_tabs: {},
        theme: "light",
        locale: "en",
        use_gitignore: true,
        file_view: "list",
        restore_tabs: true,
        folder_closed: false,
        auto_save: false,
        auto_save_mode: "after_delay",
        open_in_mode: "read",
        show_formatting_bar: true,
        zoom_level: 100,
        default_zoom: 100,
        markdown_bullet: "-",
        markdown_emphasis: "*",
        markdown_heading_style: "atx",
        // Already shown today for the fake version, so the popover does not
        // cover the app in tests that are not about it.
        show_welcome_popover: true,
        welcome_popover_last_shown: (() => { const d = new Date(); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })(),
        welcome_popover_version: "0.0.0",
        ...extraSettings,
    };
    const normalize = (file) => file.replaceAll("\\", "/");
    const commands = {
        get_settings: () => structuredClone(settings),
        save_settings: (args) => { settings = structuredClone(args.settings); },
        take_launch_files: () => waiting.splice(0),
        // The real search is tested in Rust; this only has its shape.
        search_files: ({ query }) => {
            const needle = query.toLowerCase();
            const found = inFolder().map((file) => {
                let before = 0;
                const hits = [];
                disk.get(file).split(/\r?\n/).forEach((text, i) => {
                    const count = text.toLowerCase().split(needle).length - 1;
                    if (!count) return;
                    hits.push({ line: i + 1, text, ordinal: before });
                    before += count;
                });
                return { path: file, relative_path: file.slice(folder.length + 1), hits };
            });
            return { files: found.filter((file) => file.hits.length), truncated: false };
        },
        scan_md_files: (args) => {
            calls.push({ command: "scan_md_files", args });
            return inFolder().map((file) => ({
                name: file.split("/").pop().replace(/\.(md|markdown)$/i, ""),
                path: file,
                relative_path: file.slice(folder.length + 1),
                modified: 0,
            }));
        },
        scan_dirs: () => [],
        start_watching: (args) => { calls.push({ command: "start_watching", args }); },
        revalidate_folder_scan: (args) => { calls.push({ command: "revalidate_folder_scan", args }); },
        read_file: ({ filePath }) => {
            const text = disk.get(normalize(filePath));
            if (text === undefined) throw `File not found: ${filePath}`;
            return text;
        },
        write_file: ({ filePath, content }) => {
            disk.set(normalize(filePath), content);
            const file = normalize(filePath);
            writes.push({ file: file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : file, content });
        },
        read_image: ({ path }) => {
            asked.push(path);
            if (!images.has(path)) throw `File not found: ${path}`;
            return png.slice().buffer;
        },
        save_image: (bytes, { headers }) => {
            const document = decodeURIComponent(headers["x-document"]);
            const wanted = decodeURIComponent(headers["x-name"]);
            const parent = document.slice(0, document.lastIndexOf("/"));
            const [stem, extension] = [wanted.slice(0, wanted.lastIndexOf(".")), wanted.slice(wanted.lastIndexOf(".") + 1)];
            let name = wanted;
            for (let n = 2; images.has(`${parent}/${name}`); n++) name = `${stem}-${n}.${extension}`;
            images.add(`${parent}/${name}`);
            saved.push({ file: `${parent}/${name}`, bytes: bytes.length });
            return name;
        },
        rename_file: ({ from, to }) => {
            const text = disk.get(normalize(from));
            if (text === undefined) throw `File not found: ${from}`;
            disk.delete(normalize(from));
            disk.set(normalize(to), text);
        },
        // What the user picks in the save dialog.
        pick_save_file: () => saveAs,
        // The real copying is tested in Rust; this only records what was asked.
        copy_images: (args) => { copied.push(args); return []; },
        get_app_version: () => "0.0.0",
        trash_restore_supported: () => false,
    };
    let callbacks = 0;
    window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
        transformCallback: () => ++callbacks,
        unregisterCallback: () => {},
        invoke: async (command, args, options) => {
            window.__started = true;
            if (commands[command]) return commands[command](args, options);
            if (command === "plugin:window|is_decorated") return true;
            if (command === "plugin:event|listen") return ++callbacks;
            return null;
        },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    window.__disk = {
        writes,
        calls,
        saved,
        asked,
        copied,
        read: (name) => disk.get(`${folder}/${name}`),
        settings: () => structuredClone(settings),
        /** As if another window of the app had saved them. */
        setSettings: (changes) => Object.assign(settings, changes),
        /** A change made by another program. */
        change: (name, text) => disk.set(`${folder}/${name}`, text),
    };
}

/** Starts the dev server and the browser. */
export async function startApp() {
    const server = await createServer({
        root: REPO,
        configFile: path.join(REPO, "vite.config.js"),
        logLevel: "error",
        server: { port: 5391, strictPort: false, hmr: false, watch: null },
    });
    await server.listen();
    const url = server.resolvedUrls.local[0];

    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "esuyo-test-"));
    const browser = spawn(findBrowser(), [
        "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
        "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1200,900",
        // A headless page must not have its timers slowed down.
        "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
        "about:blank",
    ], { stdio: "ignore" });

    const portFile = path.join(profile, "DevToolsActivePort");
    for (let i = 0; i < 200 && !fs.existsSync(portFile); i++) await sleep(100);
    const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
    let target;
    for (let i = 0; i < 100 && !target; i++) {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        target = targets.find((t) => t.type === "page");
        if (!target) await sleep(100);
    }

    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = () => reject(new Error("Could not connect to the browser"));
    });
    const waiting = new Map();
    const errors = [];
    let nextId = 0;
    socket.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.method === "Runtime.exceptionThrown") {
            const details = message.params.exceptionDetails;
            errors.push(details.exception?.description || details.text);
        }
        const pending = waiting.get(message.id);
        if (!pending) return;
        waiting.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        waiting.set(++nextId, { resolve, reject });
        socket.send(JSON.stringify({ id: nextId, method, params }));
    });
    await send("Page.enable");
    await send("Runtime.enable");

    /** Runs a function in the page. */
    async function run(fn, ...args) {
        const expression = `(${fn})(...${JSON.stringify(args)})`;
        const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
        return result.value;
    }

    // Generous, because a busy machine can be several times slower.
    async function until(fn, what, ...args) {
        const end = Date.now() + 90000;
        while (Date.now() < end) {
            if (await run(fn, ...args)) return;
            await sleep(50);
        }
        throw new Error(`Timed out waiting for ${what}. Page errors: ${errors.join("; ") || "none"}`);
    }

    let injected = null;

    /** Loads the page. False when it finished loading but the app never ran. */
    async function load() {
        errors.length = 0;
        await send("Page.navigate", { url: "about:blank" });
        await send("Page.navigate", { url });
        await until(() => location.protocol === "http:" && document.readyState === "complete", "the page to load");
        for (let i = 0; i < 100; i++) {
            if (await run(() => !!window.__started)) return true;
            await sleep(100);
        }
        return false;
    }

    /**
     * Loads the app afresh with these files on its disk, and opens one.
     * `outside` adds files elsewhere, by full path; `launch` names files the
     * operating system asked the app to open.
     */
    async function open(files, file, settings = {}, system = {}) {
        if (injected) await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: injected });
        const tabs = { [FOLDER]: { tabs: [`${FOLDER}/${file}`], active: `${FOLDER}/${file}` } };
        const source = `if (location.protocol === "http:") (${fakeBackend})(${JSON.stringify(FOLDER)}, ${JSON.stringify(files)}, ${JSON.stringify({ folder_tabs: tabs, ...settings })}, ${JSON.stringify(system)});`;
        injected = (await send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier;
        // Now and then the browser fails to fetch some scripts from the test
        // server and the app never runs. The cause is not known.
        for (let attempt = 1; !(await load()); attempt++) {
            if (attempt === 3) throw new Error(`The app did not start. Page errors: ${errors.join("; ") || "none"}`);
            console.warn("The app did not start; loading it again");
        }
        await until(
            (name) => document.querySelector(".tab-item.active .tab-name")?.textContent === name,
            `${file} to open`, file.split("/").pop(),
        );
        // The tab appears before its text has been read and rendered.
        await until(() => !!document.querySelector("#rendered-content-inner > *"), `${file} to render`);
    }

    async function mode(name) {
        await run((n) => document.querySelector(`[data-mode="${n}"]`).click(), name);
        const selector = { read: "#rendered-content-inner > *", edit: ".ql-editor", source: "textarea.source-editor-pane" }[name];
        await until((s) => !!document.querySelector(s)?.offsetParent, `${name} mode`, selector);
    }

    /**
     * Types at the end of the innermost editor line containing `text`, the way a
     * user would after clicking there.
     */
    async function typeAfter(text, typed) {
        await run((needle) => {
            const editor = document.querySelector(".ql-editor");
            const matches = [...editor.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, blockquote, td, .ql-code-block")]
                .filter((el) => el.textContent.includes(needle));
            const line = matches.find((el) => !matches.some((other) => other !== el && el.contains(other)));
            if (!line) throw new Error(`No editor line containing ${needle}`);
            editor.focus();
            const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
            let last = null;
            while (walker.nextNode()) if (walker.currentNode.data) last = walker.currentNode;
            getSelection().setBaseAndExtent(last, last.length, last, last.length);
        }, text);
        await sleep(60);
        await send("Input.insertText", { text: typed });
        await sleep(60);
    }

    const outcome = () => run(() => window.__disk.writes.length + document.querySelectorAll(".notify").length);

    /** Waits for a new write or notice, or long enough to say there is none. */
    async function settle(before, limit) {
        const end = Date.now() + limit;
        while (Date.now() < end && (await outcome()) === before) await sleep(50);
        await sleep(200);
    }

    /** Ctrl+S, then waits for the write or the warning. */
    async function save() {
        const before = await outcome();
        await run(() => document.activeElement.dispatchEvent(
            new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, bubbles: true, cancelable: true }),
        ));
        await settle(before, 3000);
    }

    /** For auto-save: waits until the app has written something. */
    const written = () => until(() => window.__disk.writes.length > 0, "a write");

    /** Clicks a button on the information bar, by its label. */
    async function answer(label) {
        await run((wanted) => {
            const button = [...document.querySelectorAll(".notify-actions button")].find((b) => b.textContent === wanted);
            if (!button) throw new Error(`No "${wanted}" button`);
            button.click();
        }, label);
        await sleep(500);
    }

    /** A Ctrl shortcut, from wherever the focus is. */
    const shortcut = (key, code, shift = false) => run((k, c, s) => document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", { key: k, code: c, ctrlKey: true, shiftKey: s, bubbles: true, cancelable: true }),
    ), key, code, shift);

    /** Types into whatever has the focus. */
    const type = (text) => send("Input.insertText", { text });

    /** A real click at a point, or a drag from it to another. */
    async function mouse(from, to = from) {
        const act = (type, point, buttons) => send("Input.dispatchMouseEvent", {
            type, ...point, buttons, clickCount: 1,
            button: buttons || type !== "mouseMoved" ? "left" : "none",
        });
        await act("mouseMoved", from, 0);
        await sleep(150);
        await act("mousePressed", from, 1);
        if (to !== from) await act("mouseMoved", to, 1);
        await act("mouseReleased", to, 0);
        await sleep(350);
    }

    /** A key press as the WebView gets it, with the character the layout types. */
    async function press(key, code, { shift = false } = {}) {
        const event = {
            key, code, modifiers: shift ? 10 : 2,
            windowsVirtualKeyCode: code.startsWith("Key") ? code.charCodeAt(3) : 0,
        };
        await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event });
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
        await sleep(200);
    }

    const writes = () => run(() => window.__disk.writes);
    const change = (name, text) => run((n, t) => window.__disk.change(n, t), name, text);
    const bars = () => run(() => [...document.querySelectorAll(".notify strong")].map((el) => el.textContent));

    async function stop() {
        socket.close();
        browser.kill();
        await server.close();
        await sleep(500);
        try {
            fs.rmSync(profile, { recursive: true, force: true });
        } catch { /* the browser may still hold a file; the OS cleans temp */ }
    }

    return { press, mouse, open, mode, typeAfter, save, written, answer, writes, change, bars, run, sleep, errors, stop, until, shortcut, type };
}
