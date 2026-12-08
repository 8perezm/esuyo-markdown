// Regenerates every app screenshot and the six Microsoft Store upload images.
//
//   images/*.png                  README screenshots   1500 x 1000
//   store-assets/screenshots/*    raw app captures     2400 x 1350
//   store-assets/upload/en/*      Store listing images 1920 x 1080
//   store-assets/upload/<lang>/*  the same, translated
//
// Needs Node 22+, Windows, and the app running under `npx tauri dev` with the
// WebView debugging port open. See store-assets/docs/store-imagery.md.
//
//   node store-assets/scripts/capture.mjs            everything
//   node store-assets/scripts/capture.mjs slides     upload images only
//   node store-assets/scripts/capture.mjs locales    translated upload images
//   node store-assets/scripts/capture.mjs locales de ja     only these languages

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = process.env.CDP_PORT || "9333";
const APP = "http://localhost:1420/";
const DRIVE = process.env.CAPTURE_DRIVE || "X:";
const STAGE = path.join(os.tmpdir(), "esuyo-capture");
const [mode, ...requested] = process.argv.slice(2);
const slidesOnly = mode === "slides";
const SLIDE_TEXT = JSON.parse(fs.readFileSync(path.join(REPO, "store-assets/promotional/source/slides.i18n.json"), "utf8"));
// Folder name, file names and search words of the sample documents in each language.
const SAMPLES = JSON.parse(fs.readFileSync(path.join(REPO, "store-assets/scripts/sample-names.json"), "utf8"));
const RTL_LOCALES = ["ar", "he", "fa", "ur"];
let locale = "en";

/** The current language's name for an English sample file. */
const localName = (file) => SAMPLES[locale].files[file] || file;
const localDir = (dir) => path.posix.dirname(localName(`${dir}/index.md`));
const folderPath = () => `${DRIVE}\\${SAMPLES[locale].root}`;

const STORE = { width: 1200, height: 675, scale: 2, dir: "store-assets/screenshots" };
const README = { width: 1200, height: 800, scale: 1.25, dir: "images" };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── DevTools protocol ───────────────────────────────────────────────────────

async function connect() {
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    const target = targets.find((t) => t.type === "page" && t.url.startsWith(APP));
    if (!target) throw new Error(`No app page on port ${PORT}`);
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = () => reject(new Error("Could not open the DevTools socket"));
    });
    const waiting = new Map();
    let nextId = 0;
    socket.onmessage = (event) => {
        const message = JSON.parse(event.data);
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
    return { send, close: () => socket.close() };
}

let cdp;

async function run(fn, ...args) {
    const expression = `(${fn})(...${JSON.stringify(args)})`;
    const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
}

async function click(selector, wait = 500) {
    await run((s) => {
        const el = document.querySelector(s);
        if (!el) throw new Error(`Missing ${s}`);
        el.click();
    }, selector);
    await sleep(wait);
}

const KEYS = { Enter: 13, Escape: 27, ",": 188, p: 80, h: 72 };
const CODES = { Enter: "Enter", Escape: "Escape", ",": "Comma", p: "KeyP", h: "KeyH" };

async function press(key, { ctrl = false, shift = false } = {}, wait = 500) {
    const event = {
        key: shift && key.length === 1 ? key.toUpperCase() : key,
        code: CODES[key],
        windowsVirtualKeyCode: KEYS[key],
        modifiers: (ctrl ? 2 : 0) | (shift ? 8 : 0),
    };
    await cdp.send("Input.dispatchKeyEvent", { type: key === "Enter" ? "keyDown" : "rawKeyDown", ...event, ...(key === "Enter" ? { text: "\r" } : {}) });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    await sleep(wait);
}

async function type(text, wait = 400) {
    await cdp.send("Input.insertText", { text });
    await sleep(wait);
}

async function viewport({ width, height, scale }) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
    await sleep(500);
}

async function save(file, size) {
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    const png = Buffer.from(data, "base64");
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    const expected = [Math.round(size.width * size.scale), Math.round(size.height * size.scale)];
    if (width !== expected[0] || height !== expected[1]) throw new Error(`${file} is ${width}x${height}, expected ${expected.join("x")}`);
    fs.mkdirSync(path.dirname(path.join(REPO, file)), { recursive: true });
    fs.writeFileSync(path.join(REPO, file), png);
    console.log(`${file}  ${width}x${height}`);
}

// ── Staged sample folder ────────────────────────────────────────────────────

/**
 * Copies each language's sample documents, so captures never touch the real ones.
 * All languages are staged at once, because the app keeps watching the folder it
 * last had open.
 */
function stageSample(languages) {
    fs.rmSync(STAGE, { recursive: true, force: true });
    const english = execFileSync("git", ["ls-files", "-z", "sample/en"], { cwd: REPO }).toString().split("\0")
        .filter(Boolean).map((file) => file.slice("sample/en/".length));
    for (const lang of languages) {
        for (const file of english) {
            const name = SAMPLES[lang].files[file] || file;
            const target = path.join(STAGE, SAMPLES[lang].root, name);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.copyFileSync(path.join(REPO, "sample", lang, name), target);
        }
    }
    if (fs.existsSync(`${DRIVE}\\`)) throw new Error(`${DRIVE} is in use; set CAPTURE_DRIVE to a free letter`);
    execFileSync("subst", [DRIVE, STAGE]);
    // The app only opens folders chosen in its dialogs, so record the staged drive
    // as chosen, in the capture copy's own data folder.
    const { identifier } = JSON.parse(fs.readFileSync(path.join(REPO, "store-assets/scripts/capture.conf.json"), "utf8"));
    const data = path.join(process.env.APPDATA, identifier);
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(path.join(data, "access.json"), JSON.stringify({ folders: [`${DRIVE}/`] }));
}

function unstageSample() {
    execFileSync("subst", [DRIVE, "/d"]);
    fs.rmSync(STAGE, { recursive: true, force: true });
}

// ── App states ──────────────────────────────────────────────────────────────

const readSettings = () => run(() => window.__TAURI_INTERNALS__.invoke("get_settings"));
const writeSettings = (settings) => run((s) => window.__TAURI_INTERNALS__.invoke("save_settings", { settings: s }), settings);

async function start(base, extra = {}) {
    await writeSettings({
        ...base,
        recent_folders: [folderPath(), `${folderPath()}\\${localDir("europe")}`, `${folderPath()}\\${localDir("asia")}`],
        folder_tabs: {}, folder_closed: false, locale, theme: "light",
        file_view: "tree", file_sort: "name", sidebar_width: 264, tree_show_all_dirs: false,
        auto_save: true, restore_tabs: false, show_formatting_bar: true,
        zoom_level: 100, default_zoom: 100, page_width: "medium", open_in_mode: "read",
        default_font: "Inter", header_font: "Merriweather", code_font: "JetBrains Mono",
        ...extra,
    });
    await cdp.send("Page.reload");
    await sleep(1800);
    // Open the folder from the start page, which can take a while to be drawn.
    await run(async () => {
        for (let i = 0; i < 100; i++) {
            const button = document.querySelector("#start-recent-list button");
            if (button?.offsetParent) return button.click();
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error("The start page did not list the sample folder");
    });
    await sleep(1200);
    while (await run(() => !!document.querySelector(".tab-close"))) await click(".tab-close", 300);
}

/** Opens a sample file, given by its English path, through quick open. */
async function open(file) {
    const name = localName(file);
    const stem = path.posix.basename(name, ".md");
    await press("p", { ctrl: true }, 300);
    await type(name);
    await press("Enter", {}, 700);
    const tab = await run(() => document.querySelector(".tab-item.active .tab-name")?.textContent || "");
    if (!tab.startsWith(stem)) throw new Error(`Opened "${tab}" instead of ${name}`);
}

const setMode = (mode) => click(`#mode-switch [data-mode="${mode}"]`, 700);

async function scrollSidebarToTop() {
    await run(() => document.querySelectorAll("#file-tree, #file-list").forEach((el) => { el.scrollTop = 0; }));
}

async function tidy({ keepFocus = false } = {}) {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 600 });
    await run((keep) => {
        document.body.classList.remove("window-inactive");
        document.querySelectorAll(".notify").forEach((el) => el.remove());
        if (!keep) document.activeElement?.blur();
    }, keepFocus);
    await sleep(600);
}

async function shot(size, name, options) {
    await tidy(options);
    await save(`${size.dir}/${name}.png`, size);
}

async function openTabs(...files) {
    for (const file of files) await open(file);
}

// ── Captures ────────────────────────────────────────────────────────────────

async function captureStore(base) {
    await viewport(STORE);

    await start(base);
    await openTabs("europe/london.md", "europe/paris.md");
    await run(async () => {
        const visible = () => [...document.querySelectorAll(".md-diagram")].find((el) => el.offsetParent && el.querySelector("img"));
        for (let i = 0; i < 50 && !visible(); i++) await new Promise((resolve) => setTimeout(resolve, 200));
        if (!visible()) throw new Error("The diagram was not drawn");
        visible().previousElementSibling.scrollIntoView({ block: "start" });
    });
    await scrollSidebarToTop();
    await shot(STORE, "12-diagrams-math");

    await start(base);
    await shot(STORE, "11-start-page");
    await openTabs("europe/london.md", "asia/tokyo.md", "welcome.md");
    await scrollSidebarToTop();
    await shot(STORE, "01-welcome-library");

    await start(base);
    await openTabs("europe/paris.md", "asia/tokyo.md");
    await click('.sb-tab[data-pane="outline"]');
    await shot(STORE, "02-reading-view");
    await click('.sb-tab[data-pane="files"]', 200);

    await start(base);
    await openTabs("asia/southeast-asia/singapore.md", "asia/southeast-asia/bangkok.md");
    await scrollSidebarToTop();
    await shot(STORE, "03-nested-folder-tree");

    await start(base, { theme: "dark" });
    await openTabs("europe/london.md", "asia/seoul.md");
    await run(() => {
        const code = [...document.querySelectorAll("pre")].find((el) => el.offsetParent);
        code?.scrollIntoView({ block: "center" });
    });
    await shot(STORE, "04-dark-theme");

    await start(base);
    await openTabs("welcome.md", "asia/tokyo.md");
    await setMode("edit");
    await shot(STORE, "06-rich-text-editing");
    await setMode("source");
    await run(() => {
        const area = [...document.querySelectorAll("textarea.source-editor-pane")].find((el) => el.offsetParent);
        area.setSelectionRange(0, 0);
        area.scrollTop = 0;
    });
    await shot(STORE, "05-source-editing");
    await press("h", { ctrl: true });
    await type(SAMPLES[locale].find, 700);
    await shot(STORE, "09-find-replace", { keepFocus: true });

    await start(base, { file_view: "list" });
    await openTabs("europe/rome.md", "europe/paris.md");
    await scrollSidebarToTop();
    await shot(STORE, "07-flat-file-list");

    await start(base);
    await openTabs("welcome.md", "europe/vienna.md");
    await press("p", { ctrl: true }, 300);
    await type(SAMPLES[locale].query, 600);
    await shot(STORE, "08-quick-open", { keepFocus: true });
    await press("Escape");

    await press(",", { ctrl: true }, 900);
    await shot(STORE, "10-settings");
}

async function captureReadme(base) {
    await viewport(README);
    for (const theme of ["light", "dark"]) {
        await start(base, { theme });
        if (theme === "light") await shot(README, "welcome");
        await openTabs("europe/london.md", "asia/tokyo.md", "welcome.md");
        await shot(README, theme === "light" ? "normal-view" : "dark-mode");
    }
    await start(base);
    await openTabs("welcome.md", "asia/tokyo.md");
    await setMode("edit");
    await shot(README, "editing-mode");
    await setMode("source");
    await run(() => {
        const area = [...document.querySelectorAll("textarea.source-editor-pane")].find((el) => el.offsetParent);
        area.setSelectionRange(0, 0);
        area.scrollTop = 0;
    });
    await shot(README, "raw-source-editing");
    await press(",", { ctrl: true }, 900);
    await shot(README, "settings");
}

/** Puts one language's text and screenshots into the slides page. */
function translateSlides(strings, lang, direction) {
    document.documentElement.lang = lang;
    document.documentElement.dir = direction;
    for (const el of document.querySelectorAll("[data-t]")) {
        if (!(el.dataset.t in strings)) throw new Error(`Missing ${el.dataset.t} for ${lang}`);
        el.innerHTML = strings[el.dataset.t];
    }
    for (const image of document.images) {
        image.src = image.getAttribute("src").replace("screenshots/", `screenshots/localized/${lang}/`);
    }
}

/** Shrinks translated text that would wrap or overflow. Returns what it shrank. */
function fitSlide(current) {
    const slide = document.querySelectorAll(".slide")[current];
    const closing = slide.id === "slide-5";
    const shrunk = [];
    const textWidth = (el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().width;
    };
    const fit = (elements, width, limit, name) => {
        elements.forEach((el) => { el.style.whiteSpace = "nowrap"; });
        const start = parseFloat(getComputedStyle(elements[0]).fontSize);
        let size = start;
        while (width() > limit && size > 10) {
            size -= 0.5;
            elements.forEach((el) => { el.style.fontSize = `${size}px`; });
        }
        if (size !== start) shrunk.push(`${name} ${start}>${size}`);
    };
    for (const el of slide.querySelectorAll(".eyebrow, h1, h2, .tagline, .shot-label")) {
        const limit = el.matches(".shot-label") ? 820 : closing ? 800 : 1700;
        fit([el], () => textWidth(el), limit, el.dataset.t || el.tagName);
    }
    const pills = [...slide.querySelectorAll(".pill")];
    if (pills.length) {
        pills[0].parentElement.style.flexWrap = "nowrap";
        const total = () => pills.reduce((sum, el) => sum + el.offsetWidth + 14, -14);
        fit(pills, total, closing ? 800 : 1700, "pills");
    }
    return shrunk;
}

async function renderSlides() {
    const size = { width: 1920, height: 1080, scale: 1 };
    await viewport(size);
    await cdp.send("Page.navigate", { url: `${APP}store-assets/promotional/source/slides.html` });
    await sleep(2000);
    const translated = locale !== "en";
    if (translated) await run(translateSlides, SLIDE_TEXT[locale], locale, RTL_LOCALES.includes(locale) ? "rtl" : "ltr");
    const out = `store-assets/upload/${locale}`;
    const names = ["01-hero", "02-reading", "03-browsing", "04-editing", "05-private", "06-diagrams-math"];
    for (const [index, name] of names.entries()) {
        await run(async (current) => {
            document.querySelectorAll(".slide").forEach((el, i) => { el.style.display = i === current ? "" : "none"; });
            await document.fonts.ready;
            await Promise.all([...document.images].map((image) => image.decode()));
        }, index);
        if (translated) {
            const shrunk = await run(fitSlide, index);
            if (shrunk.length) console.log(`  shrunk: ${shrunk.join(", ")}`);
        }
        await sleep(600);
        await save(`${out}/${name}.png`, size);
    }
    await cdp.send("Page.navigate", { url: APP });
    await sleep(2000);
}

cdp = await connect();
await cdp.send("Page.enable");
const original = await readSettings();
let staged = false;
try {
    if (mode === "locales") {
        const languages = requested.length ? requested : Object.keys(SLIDE_TEXT);
        const unknown = languages.filter((lang) => !SLIDE_TEXT[lang] || !SAMPLES[lang]);
        if (unknown.length) throw new Error(`No slide text or sample documents for ${unknown.join(", ")}`);
        stageSample(languages);
        staged = true;
        for (const lang of languages) {
            locale = lang;
            STORE.dir = `store-assets/screenshots/localized/${lang}`;
            await captureStore(original);
            await renderSlides();
        }
    } else {
        if (!slidesOnly) {
            stageSample(["en"]);
            staged = true;
            await captureStore(original);
            await captureReadme(original);
        }
        await renderSlides();
    }
} finally {
    await writeSettings(original);
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    if (staged) unstageSample();
    cdp.close();
}
