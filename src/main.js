import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openExternalUrl } from "@tauri-apps/plugin-shell";
import { Marked } from "marked";
import { markedHighlight } from "marked-highlight";
import hljs from "highlight.js";
import Quill from "quill";
import "quill/dist/quill.snow.css";
import QuillMarkdown from "quilljs-markdown";
import "quilljs-markdown/dist/quilljs-markdown-common-style.css";
import QuillTableBetter from "quill-table-better";
import "quill-table-better/dist/quill-table-better.css";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import {
    applyLocale,
    getLocale,
    isRtl,
    logicalKey,
    t,
    tp,
    LOCALES,
    SYSTEM_LOCALE,
} from "./i18n/index.js";
import { notify } from "./notify.js";
import { hydrateIcons, icon } from "./icons.js";
import { createSettingsPage } from "./settings-page.js";
import {
    createWelcomePopover,
    microsoftStoreUrl,
    MICROSOFT_STORE_REVIEW_URL,
    reconcileWelcomePopoverVersion,
} from "./welcome.js";
import { createCommands } from "./commands.js";
import { createMenuBar, createPopup, CONTEXT_MENUS } from "./menus.js";
import { createPalette } from "./palette.js";
import { createDiskGuard } from "./disk-guard.js";
import { bindEditorKeys, createKeyboard } from "./keyboard.js";
import { createFind } from "./find.js";
import { createSearchPane } from "./search-pane.js";
import { createTitleBar } from "./titlebar.js";
import { sanitizeHtml } from "./sanitize.js";
import { ADDABLE, createImages, picturesToCopy, registerEditorImage, resolveRelativePath } from "./images.js";
import { mergeSettings } from "./settings-merge.js";
import { keepMath, keepMathBlocks, mathExtensions, renderMath } from "./math.js";
import { renderDiagrams } from "./diagrams.js";
import { createBacklinks, retarget } from "./links.js";
import { decorateCallouts } from "./callouts.js";
import { applyDirections, forgetPastedDirection, removeDirections } from "./direction.js";
import { mirrorTableTools } from "./table-direction.js";
import { createNavHistory } from "./nav-history.js";
import {
    configureTurndown, createSourcePreserver, finishMarkdown, joinSplitBlocks,
    prepareEditorHtml, registerEditorFormats, restoreListStarts, restoreSpaces, showListStarts,
} from "./markdown-roundtrip.js";

// Translate the static shell right away using the OS locale, so the first
// paint is already localized. loadSettings() re-applies with the stored
// override once settings arrive.
applyLocale();
hydrateIcons();

Quill.register({ "modules/table-better": QuillTableBetter }, true);
registerEditorFormats(Quill);
registerEditorImage(Quill);

const images = createImages({ invoke });
// Counts renders, so work that finishes late can tell the page has moved on.
let renderGeneration = 0;
let contentReady = null;

// ── Markdown setup (do not replace: table and code-block round-trips depend
//    on these exact transformations) ──────────────────────────────────────────

const marked = new Marked(
    markedHighlight({
        langPrefix: "hljs language-",
        highlight(code, lang) {
            const language = hljs.getLanguage(lang) ? lang : "plaintext";
            return hljs.highlight(code, { language }).value;
        },
    })
);

function parseMarkdownForEditor(md) {
    const html = marked.parse(md);
    if (!/<th|<pre>|<br|type="checkbox"|<ol start|\[!/.test(html)) return html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("thead").forEach((thead) => {
        thead.querySelectorAll("th").forEach((th) => {
            const td = doc.createElement("td");
            for (const attr of th.attributes) td.setAttribute(attr.name, attr.value);
            td.innerHTML = th.innerHTML;
            th.replaceWith(td);
        });
        const table = thead.closest("table");
        let targetTbody = table && table.querySelector("tbody");
        if (targetTbody == null) {
            targetTbody = doc.createElement("tbody");
            thead.replaceWith(targetTbody);
        } else {
            while (thead.firstChild) {
                targetTbody.insertBefore(thead.firstChild, targetTbody.firstChild);
            }
            thead.remove();
        }
    });
    doc.querySelectorAll("pre > code").forEach((code) => {
        const pre = code.parentNode;
        if (pre.nodeName !== "PRE") return;
        const match = (code.getAttribute("class") || "").match(/language-(\S+)/);
        if (match) pre.setAttribute("data-language", match[1]);
    });
    prepareEditorHtml(doc);
    return doc.body.innerHTML;
}

marked.use({
    extensions: mathExtensions,
    renderer: {
        heading({ tokens, depth }) {
            const text = this.parser.parseInline(tokens);
            const id = text
                .toLowerCase()
                .replace(/<[^>]*>/g, "")
                .replace(/[^\w\s-]/g, "")
                .replace(/\s+/g, "-")
                .replace(/-+/g, "-")
                .trim();
            return `<h${depth} id="${id}">${text}</h${depth}>\n`;
        },
    },
});

const turndown = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
    strongDelimiter: "**",
    linkStyle: "inlined",
});
turndown.use(gfm);
configureTurndown(turndown);
keepMath(turndown);

// ── Fonts ───────────────────────────────────────────────────────────────────

const GOOGLE_FONTS = [
    { family: "Inter", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Roboto", category: "sans-serif", weights: "wght@400;500;700" },
    { family: "Open Sans", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Lato", category: "sans-serif", weights: "wght@400;700" },
    { family: "Montserrat", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Source Sans 3", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Nunito", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Poppins", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Noto Sans", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "DM Sans", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Plus Jakarta Sans", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Manrope", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Figtree", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Outfit", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Nunito Sans", category: "sans-serif", weights: "wght@400;500;600;700" },
    { family: "Merriweather", category: "serif", weights: "wght@400;700" },
    { family: "Lora", category: "serif", weights: "wght@400;500;600;700" },
    { family: "Source Serif 4", category: "serif", weights: "wght@400;500;600;700" },
    { family: "Playfair Display", category: "serif", weights: "wght@400;500;600;700" },
    { family: "EB Garamond", category: "serif", weights: "wght@400;500;600;700" },
    { family: "Spectral", category: "serif", weights: "wght@400;500;600;700" },
    { family: "Literata", category: "serif", weights: "wght@400;500;600;700" },
    { family: "Crimson Pro", category: "serif", weights: "wght@400;500;600;700" },
    { family: "PT Serif", category: "serif", weights: "wght@400;700" },
    { family: "JetBrains Mono", category: "monospace", weights: "wght@400;600" },
    { family: "Fira Code", category: "monospace", weights: "wght@400;500;600" },
    { family: "Source Code Pro", category: "monospace", weights: "wght@400;500;600;700" },
    { family: "IBM Plex Mono", category: "monospace", weights: "wght@400;500;600" },
    { family: "Space Mono", category: "monospace", weights: "wght@400;700" },
    { family: "DM Mono", category: "monospace", weights: "wght@400;500" },
    { family: "Inconsolata", category: "monospace", weights: "wght@400;500;600;700" },
    { family: "Victor Mono", category: "monospace", weights: "wght@400;500;600" },
];
const loadedFonts = new Set();
// These three are bundled as local WOFF2 (see src/fonts), so never fetch them.
const BUNDLED_FONTS = new Set(["Inter", "Merriweather", "JetBrains Mono"]);

function loadGoogleFont(family) {
    if (!family || BUNDLED_FONTS.has(family)) return;
    const key = family.toLowerCase().replace(/\s+/g, "-");
    if (loadedFonts.has(key)) return;
    loadedFonts.add(key);
    const font = GOOGLE_FONTS.find((f) => f.family === family);
    if (!font) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font.family)}:${font.weights}&display=swap`;
    link.addEventListener("error", () => {
        console.warn(`Font "${family}" could not be downloaded; using a system fallback.`);
    });
    document.head.appendChild(link);
}

// ── State ───────────────────────────────────────────────────────────────────

let currentFolder = null;
let currentFiles = [];
let currentFileIndex = -1;
let treeExpanded = null;
let treeExpandedAuto = true;
let treeDirs = null;
let treeDirsFolder = null;
let treeDirsLoading = null;
// Created once the commands exist; chrome updates may run before that.
let popup = null;
let find = null;
let searchPane = null;
let titleBar = null;
// The folder of the row last focused in the sidebar; "New file" goes there.
let selectedDirRel = null;
let untitledCount = 0;
let sidebarPane = "files";
let filterQuery = "";
let outlineSpy = null;
let outlineSpyFrame = 0;
let outlineRefreshTimer = null;
let lastSaveFailed = false;
let settingsFlushTimer = null;
let dirtyResolve = null;
let dirtyDialogOpen = false;
let closeDialogOpen = false;
let discardResolve = null;
let discardDialogOpen = false;

let settings = {
    recent_folders: [],
    theme: "system",
    use_gitignore: true,
    hide_hidden_folders: true,
    file_view: "list",
    tree_show_all_dirs: false,
    auto_save: true,
};

// Tabs own their identity, draft state and lazily created Quill pane.
let tabs = [];
let activeTabId = null;
let nextTabId = 1;
const autoSaveTimers = new Map();
const LOCAL_FONT_FALLBACKS = {
    Inter: "sans-serif",
    Merriweather: "Georgia, serif",
    "JetBrains Mono": "monospace",
};

// ── DOM references ──────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);
const app = $("app");
const sidebarToggle = $("sidebar-toggle");
const fileList = $("file-list");
const fileTree = $("file-tree");
const outlineList = $("outline-list");
const emptyState = $("empty-state");
const folderSwitch = $("folder-switch");
const folderSwitchName = $("folder-switch-name");
const startRecentList = $("start-recent-list");
const sidebarMoreBtn = $("sidebar-more-btn");
const collapseAllBtn = $("collapse-all-btn");
const sidebarSplitter = $("sidebar-splitter");
const sidebarFilter = $("sidebar-filter");
const sbTabFiles = $("sb-tab-files");
const sbTabOutline = $("sb-tab-outline");
const sbTabSearch = $("sb-tab-search");
const searchPaneEl = $("search-pane");
const welcome = $("welcome");
const markdownViewer = $("markdown-viewer");
const renderedContent = $("rendered-content");
const renderedContentInner = $("rendered-content-inner");
const breadcrumbs = $("breadcrumbs");
const modeSwitch = $("mode-switch");
const docMoreBtn = $("doc-more-btn");
const editorContainer = $("editor-container");
const loadingIndicator = $("loading-indicator");
const newFileBtn = $("new-file-btn");
const currentFolderBar = $("current-folder-bar");
const currentFolderName = $("current-folder-name");
const tabBar = $("tab-bar");
const dirtyOverlay = $("dirty-overlay");
const dirtyTitle = $("dirty-title");
const dirtyMessage = $("dirty-message");
const dirtyFileList = $("dirty-file-list");
const dirtySaveBtn = $("dirty-save-btn");
const dirtyDiscardBtn = $("dirty-discard-btn");
const dirtyCancelBtn = $("dirty-cancel-btn");
const discardOverlay = $("discard-overlay");
const discardTitle = $("discard-title");
const discardMessage = $("discard-message");
const discardKeepBtn = $("discard-keep-btn");
const discardConfirmBtn = $("discard-confirm-btn");
const revertOverlay = $("revert-overlay");
const revertTitle = $("revert-title");
const revertMessage = $("revert-message");
const revertCancelBtn = $("revert-cancel-btn");
const revertConfirmBtn = $("revert-confirm-btn");
const zoomVal = $("zoom-val");
const statusDoc = $("status-doc");
const readingTime = $("reading-time");
const saveStateEl = $("save-state");
const saveStateText = $("save-state-text");
const autosaveBtn = $("autosave-btn");
const cursorPos = $("cursor-pos");
const wordCount = $("word-count");
const lineEndings = $("line-endings");

// ── Tab model ───────────────────────────────────────────────────────────────

function getTabById(id) { return tabs.find((t) => t.id === id) || null; }
function getActiveTab() { return getTabById(activeTabId); }
function getTabByPath(path) {
    const normalized = normalizePath(path);
    return tabs.find((t) => t.normalizedPath === normalized) || null;
}
function getTabIndexInFiles(tab) {
    if (!tab) return -1;
    return currentFiles.findIndex((f) => normalizePath(f.path) === tab.normalizedPath);
}
function tabMode(tab) {
    if (!tab) return "none";
    if (!tab.isEditMode) return "read";
    return tab.isSourceMode ? "source" : "edit";
}

function syncCurrentFileFromTab() {
    currentFileIndex = getTabIndexInFiles(getActiveTab());
    updateActiveFile(currentFileIndex);
    if (currentFileIndex >= 0 && settings.file_view === "tree") revealTreeFile(currentFileIndex);
    updateDocumentChrome();
    updateStatusBar();
}

function createTab(file) {
    const tab = {
        id: nextTabId++,
        path: file.path,
        normalizedPath: normalizePath(file.path),
        fileName: basename(file.path),
        relativePath: file.relative_path,
        content: null,
        draftMarkdown: null,
        dirty: false,
        saving: false,
        savePromise: null,
        // Bumped on every edit, so a save only marks the tab clean when
        // nothing was typed while it was writing.
        revision: 0,
        // The editor's own rendering of the text it was opened with.
        editorBaseline: null,
        // Saved somewhere the folder scan does not list.
        unlisted: false,
        // Never saved: there is no file yet, and `path` is only a placeholder.
        untitled: false,
        saveErrorBar: null,
        // See markdown-roundtrip.js: what saving the editor's text would lose.
        preserver: null,
        editorRisks: [],
        carriedRisks: [],
        acceptedRisks: new Set(),
        lossBar: null,
        conflict: null,
        conflictBar: null,
        keptVersion: undefined,
        missing: false,
        isEditMode: false,
        isSourceMode: false,
        rawMarkdownContent: "",
        savedScrollRatio: 0,
        editorScrollRatio: 0,
        pane: null,
        quillEditor: null,
        quillMarkdown: null,
    };
    tabs.push(tab);
    renderTabBar();
    return tab;
}

function tabElement(id) {
    return tabBar.querySelector(`.tab-item[data-tab-id="${id}"]`);
}

function renderTabBar() {
    // Rebuilding the strip must not throw keyboard focus back to <body>.
    const focusedId = document.activeElement?.closest?.("#tab-bar .tab-item")?.dataset.tabId;
    buildTabBar();
    if (focusedId !== undefined) tabElement(focusedId)?.focus();
}

function buildTabBar() {
    tabBar.innerHTML = "";
    if (tabs.length === 0) {
        tabBar.classList.add("hidden");
        return;
    }
    tabBar.classList.remove("hidden");
    for (const tab of tabs) {
        const el = document.createElement("div");
        el.className = "tab-item" + (tab.id === activeTabId ? " active" : "") + (tab.dirty ? " dirty" : "");
        el.dataset.tabId = String(tab.id);
        el.setAttribute("role", "tab");
        el.setAttribute("aria-selected", String(tab.id === activeTabId));
        el.tabIndex = tab.id === activeTabId ? 0 : -1;
        el.title = tab.dirty ? t("tabs.unsavedTitle", { path: tab.relativePath }) : tab.relativePath;
        el.innerHTML = `
            <span class="tab-icon"></span>
            <span class="tab-name"></span>
            <span class="tab-dirty-dot" aria-hidden="true"></span>
            <button class="tab-close" tabindex="-1"></button>
        `;
        el.querySelector(".tab-icon").innerHTML = FILE_ICON_SVG;
        el.querySelector(".tab-name").textContent = tab.fileName;
        const close = el.querySelector(".tab-close");
        close.title = `${t("tabs.close")} (Ctrl+W)`;
        close.setAttribute("aria-label", t("tabs.close"));
        close.textContent = "×";
        el.addEventListener("click", () => activateTab(tab.id));
        el.addEventListener("auxclick", (e) => {
            if (e.button === 1) {
                e.preventDefault();
                closeTab(tab.id);
            }
        });
        el.addEventListener("contextmenu", (e) => openContextMenu("tab", e, el, { tab }));
        close.addEventListener("click", (e) => {
            e.stopPropagation();
            closeTab(tab.id);
        });
        tabBar.appendChild(el);
    }
    const add = document.createElement("button");
    add.type = "button";
    add.className = "icon-btn tab-new";
    add.title = commands.title("file.new");
    add.setAttribute("aria-label", t("menu.file.new"));
    add.innerHTML = icon("plus");
    add.addEventListener("click", () => createNewFile());
    tabBar.appendChild(add);
}

tabBar.addEventListener("keydown", (e) => {
    const el = e.target.closest(".tab-item");
    if (!el || el !== e.target || e.altKey) return;
    const tabsEls = Array.from(tabBar.querySelectorAll(".tab-item"));
    const index = tabsEls.indexOf(el);
    let next = null;
    const key = logicalKey(e.key);
    if (key === "ArrowRight") next = tabsEls[(index + 1) % tabsEls.length];
    else if (key === "ArrowLeft") next = tabsEls[(index - 1 + tabsEls.length) % tabsEls.length];
    else if (e.key === "Home") next = tabsEls[0];
    else if (e.key === "End") next = tabsEls[tabsEls.length - 1];
    if (next) {
        e.preventDefault();
        const id = Number(next.dataset.tabId);
        activateTab(id);
        tabElement(id)?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activateTab(Number(el.dataset.tabId));
    }
});

function scrollActiveTabIntoView() {
    const activeEl = tabBar.querySelector(".tab-item.active");
    if (activeEl) activeEl.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function captureRenderedScrollRatio() {
    if (renderedContent.scrollHeight <= renderedContent.clientHeight) return 0;
    return renderedContent.scrollTop / (renderedContent.scrollHeight - renderedContent.clientHeight);
}

function showTabPane(tab) {
    for (const t of tabs) {
        if (t.pane) t.pane.style.display = t.id === activeTabId && t.isEditMode ? "flex" : "none";
    }
}

function markTabDirty(tab) {
    if (!tab) return;
    tab.revision += 1;
    refreshOutlineSoon();
    find?.documentChanged();
    if (!tab.dirty) {
        tab.dirty = true;
        renderTabBar();
    }
    // Refresh on every edit, not just the clean→dirty transition, so the
    // word count and status stay current while typing.
    updateStatusBar();
    // Undone: nothing left to warn about.
    if (tab.lossBar && getTabMarkdown(tab) !== null && !pendingLosses(tab).length) {
        tab.lossBar.dismiss();
        tab.lossBar = null;
    }
    scheduleAutoSave(tab);
}

/** A textarea holds bare newlines; give a CRLF file its own endings back. */
function withLineEndings(tab, markdown) {
    if (!tab.content?.includes("\r\n")) return markdown;
    return markdown.replace(/\r\n?/g, "\n").replace(/\n/g, "\r\n");
}

/** Edited parts the rich-text editor cannot keep as written, not yet accepted. */
function pendingLosses(tab) {
    const editing = tab.isEditMode && !tab.isSourceMode ? tab.editorRisks : [];
    return [...new Set([...tab.carriedRisks, ...editing])].filter((risk) => !tab.acceptedRisks.has(risk));
}

/** The editor is going away: remember what its draft would lose. */
function carryLosses(tab) {
    if (tab.dirty) tab.carriedRisks = [...new Set([...tab.carriedRisks, ...tab.editorRisks])];
    tab.editorRisks = [];
}

/** The tab's text is being replaced from disk, so nothing is pending any more. */
function forgetLosses(tab) {
    tab.lossBar?.dismiss();
    tab.lossBar = null;
    tab.editorRisks = [];
    tab.carriedRisks = [];
    tab.acceptedRisks.clear();
}

function raiseLossWarning(tab) {
    if (tab.lossBar?.element.isConnected) return;
    tab.lossBar = notify({
        kind: "info",
        placement: "bar",
        timeout: 0,
        title: t("notify.formatLoss.title"),
        message: t("notify.formatLoss.message", { file: tab.fileName }),
        actions: [
            {
                label: t("notify.formatLoss.saveAnyway"),
                kind: "primary",
                onClick: async () => {
                    tab.lossBar = null;
                    if (!tabs.includes(tab)) return;
                    pendingLosses(tab).forEach((risk) => tab.acceptedRisks.add(risk));
                    await saveTabToDisk(tab, { explicit: true, alertOnError: true });
                },
            },
            {
                label: t("menu.file.revert"),
                onClick: async () => {
                    tab.lossBar = null;
                    if (!tabs.includes(tab)) return;
                    await revertTab(tab);
                    if (tabs.includes(tab) && tab.dirty) raiseLossWarning(tab);
                },
            },
        ],
    });
}

/** Current text of a tab, including drafts kept after switching to Read. */
function getTabMarkdown(tab) {
    if (!tab) return "";
    if (tab.draftMarkdown !== null && tab.draftMarkdown !== undefined) return tab.draftMarkdown;
    if (tab.isSourceMode && tab.pane) {
        const textarea = tab.pane.querySelector("textarea.source-editor-pane");
        if (textarea) return withLineEndings(tab, textarea.value);
    }
    if (!tab.isSourceMode && tab.quillEditor) return getEditorMarkdown(tab);
    return tab.rawMarkdownContent || tab.content || "";
}

function cancelAutoSave(tab) {
    clearTimeout(autoSaveTimers.get(tab.id));
    autoSaveTimers.delete(tab.id);
}

/** Waits for any write to this tab's file that is already under way. */
async function waitForSave(tab) {
    while (tab?.savePromise) await tab.savePromise;
}

/** Runs one write at a time per tab; `task` resolves to true on success. */
function runExclusiveSave(tab, task) {
    tab.saving = true;
    updateStatusBar();
    tab.savePromise = task().finally(() => {
        tab.savePromise = null;
        tab.saving = false;
        updateStatusBar();
    });
    return tab.savePromise;
}

/** Record a successful write. Text typed during the write keeps the tab dirty. */
function markTabSaved(tab, markdown, revision) {
    backlinks.update(tab.normalizedPath, markdown);
    if (sidebarPane === "outline") refreshOutlineSoon();
    tab.content = markdown;
    tab.missing = false;
    tab.saveErrorBar?.dismiss();
    tab.saveErrorBar = null;
    tab.lossBar?.dismiss();
    tab.lossBar = null;
    tab.carriedRisks = [];
    diskGuard.reset(tab);
    if (tab.revision === revision) {
        tab.dirty = false;
        tab.draftMarkdown = null;
        tab.rawMarkdownContent = "";
        tab.editorBaseline = markdown;
    } else {
        scheduleAutoSave(tab);
    }
    renderTabBar();
}

/**
 * Writes a tab to its file. Returns false, with the info bar showing, when the
 * file changed outside the app and the user has not answered yet.
 * `explicit` marks a save the user asked for.
 */
async function saveTabToDisk(tab, opts = {}) {
    if (!tab) return false;
    // Only a save the user asked for may open the Save As dialog.
    if (tab.untitled) return opts.explicit ? (await saveTabAs(tab)) === true : false;
    // Waited for inline, not through waitForSave(): the next write must be
    // claimed in the same tick, or two queued callers would both start one.
    while (tab.savePromise) await tab.savePromise;
    if (!tabs.includes(tab)) return false;
    cancelAutoSave(tab);
    lastSaveFailed = false;
    return runExclusiveSave(tab, async () => {
        try {
            const conflict = await diskGuard.findConflict(tab, { explicit: opts.explicit });
            if (conflict) {
                diskGuard.raise(tab, conflict);
                return false;
            }
            const wasMissing = tab.missing;
            const revision = tab.revision;
            const markdown = getTabMarkdown(tab);
            if (markdown !== tab.content && pendingLosses(tab).length) {
                raiseLossWarning(tab);
                return false;
            }
            await invoke("write_file", { filePath: tab.path, content: markdown });
            markTabSaved(tab, markdown, revision);
            // The watcher stays quiet about our own writes, so list a
            // recreated file again ourselves.
            if (wasMissing) setTimeout(rescanCurrentFolder, 0);
            return true;
        } catch (error) {
            lastSaveFailed = true;
            if (opts.alertOnError) notifySaveFailure(tab, error);
            else console.error("Failed to save file:", error);
            return false;
        }
    });
}

/** Removes a tab without asking. Callers settle unsaved changes first. */
function discardTab(tab) {
    cancelAutoSave(tab);
    diskGuard.reset(tab);
    forgetLosses(tab);
    destroyTabEditor(tab);
    const index = tabs.indexOf(tab);
    if (index >= 0) tabs.splice(index, 1);
    if (activeTabId === tab.id) activeTabId = null;
    return index;
}

async function activateTab(id, opts = {}) {
    const tab = getTabById(id);
    if (!tab) return;
    const previous = getActiveTab();
    if (previous && previous.id !== id) {
        if (previous.isEditMode) previous.editorScrollRatio = captureEditorScrollRatio(previous);
        else previous.savedScrollRatio = captureRenderedScrollRatio();
        navHistory.record(placeOf(previous));
    }
    if (previous !== tab) selectedDirRel = null;
    activeTabId = id;
    renderTabBar();
    scrollActiveTabIntoView();
    syncCurrentFileFromTab();

    if (tab.content === null && !tab.missing) {
        try {
            tab.content = await invoke("read_file", { filePath: tab.path });
        } catch (error) {
            console.error("Failed to read file:", error);
            tab.missing = true;
            tab.content = "";
        }
    }
    if (getActiveTab() !== tab) return;

    if (tab.isEditMode) {
        renderedContent.style.display = "none";
        editorContainer.classList.remove("hidden");
        editorContainer.style.display = "flex";
        showTabPane(tab);
    } else {
        showTabPane(null);
        editorContainer.classList.add("hidden");
        editorContainer.style.display = "none";
        renderedContent.style.display = "block";
        // A dirty tab still owns its text even when the file was removed outside
        // the app; keep showing the draft instead of "File no longer exists".
        const draft = getTabMarkdown(tab);
        const content = tab.missing && !draft && !tab.dirty
            ? `<div class="error">${t("viewer.fileMissing", { file: escapeHtml(tab.relativePath) })}</div>`
            : draft;
        renderMarkdown(content);
        // Another document starts at the top, not where the last one was.
        if (previous && previous !== tab) renderedContent.scrollTop = 0;
        restoreRenderedScrollPosition(tab.savedScrollRatio);
    }
    updateDocumentChrome();
    updateStatusBar();
    if (!opts.skipPersist) persistCurrentTabs();
}

async function openTabForIndex(index) {
    if (index < 0 || index >= currentFiles.length) return;
    const file = currentFiles[index];
    let tab = getTabByPath(file.path);
    const isNew = !tab;
    if (isNew) tab = createTab(file);
    else {
        tab.relativePath = file.relative_path;
        tab.fileName = basename(file.path);
        tab.missing = false;
    }
    await activateTab(tab.id);
    if (isNew && settings.open_in_mode === "edit") await setTabMode(tab, "edit");
}

async function closeTab(id) {
    const tab = getTabById(id);
    if (!tab) return;
    if (tab.dirty) {
        const result = await resolveDirty("close", [tab]);
        if (result.action !== "save" && result.action !== "discard") return;
    }
    if (!tabs.includes(tab)) return;
    const wasActive = activeTabId === id;
    const closedIndex = discardTab(tab);
    if (wasActive) {
        if (tabs.length > 0) {
            const next = tabs[Math.min(closedIndex, tabs.length - 1)];
            await activateTab(next.id);
        } else {
            showWelcomeState();
        }
    }
    renderTabBar();
    updateDocumentChrome();
    updateStatusBar();
    persistCurrentTabs();
}

function showWelcomeState() {
    activeTabId = null;
    currentFileIndex = -1;
    updateActiveFile(-1);
    welcome.classList.remove("hidden");
    markdownViewer.classList.add("hidden");
    loadingIndicator.classList.add("hidden");
    editorContainer.classList.add("hidden");
    renderRecentFolders();
    renderTabBar();
    updateDocumentChrome();
    updateStatusBar();
}

function updateDocumentChrome() {
    const tab = getActiveTab();
    breadcrumbs.innerHTML = "";
    updateWindowTitle();
    if (!tab) {
        outlineList.innerHTML = "";
        markdownViewer.classList.add("hidden");
        welcome.classList.remove("hidden");
        find?.close();
        return;
    }
    welcome.classList.add("hidden");
    markdownViewer.classList.remove("hidden");
    modeSwitch.querySelectorAll("button").forEach((b) => {
        const selected = b.dataset.mode === tabMode(tab);
        b.setAttribute("aria-checked", String(selected));
        b.tabIndex = selected ? 0 : -1;
    });
    renderBreadcrumbs(tab);
    applySpellcheck();
    applyFormattingBar();
    buildOutline();
    find?.documentChanged();
}

function renderBreadcrumbs(tab) {
    const addCrumb = (label, click) => {
        const crumb = document.createElement(click ? "button" : "span");
        if (click) {
            crumb.type = "button";
            crumb.addEventListener("click", click);
        }
        crumb.className = "crumb" + (click ? "" : " last");
        crumb.textContent = label;
        breadcrumbs.appendChild(crumb);
    };
    const addSeparator = () => {
        const sep = document.createElement("span");
        sep.className = "sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "›";
        breadcrumbs.appendChild(sep);
    };
    const inFolder = currentFiles.some((f) => normalizePath(f.path) === tab.normalizedPath);
    if (!inFolder) {
        // A full path in two parts, so a long one shortens before the file name.
        const path = tab.relativePath;
        const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
        if (cut) {
            addCrumb(path.slice(0, cut));
            breadcrumbs.lastChild.className = "crumb folder";
            breadcrumbs.lastChild.title = path;
        }
        addCrumb(path.slice(cut));
        return;
    }
    const parts = normalizeRelPath(tab.relativePath).split("/").filter(Boolean);
    addCrumb(basename(currentFolder || ""), () => showFolderInSidebar(""));
    parts.forEach((part, i) => {
        addSeparator();
        const isFile = i === parts.length - 1;
        addCrumb(part, isFile ? null : () => showFolderInSidebar(parts.slice(0, i + 1).join("/")));
    });
}

function updateWindowTitle() {
    const tab = getActiveTab();
    let title = t("app.title");
    if (settingsPage?.isOpen()) title = `${t("settings.title")} — ${title}`;
    else if (tab) title = `${tab.fileName} — ${title}`;
    titleBar?.setTitle(title);
    document.title = title;
}

async function restoreTabsForFolder() {
    const entry = settings.folder_tabs && settings.folder_tabs[normalizePath(currentFolder)];
    if (!entry || !Array.isArray(entry.tabs) || settings.restore_tabs === false) return;
    const byPath = new Map(currentFiles.map((f) => [normalizePath(f.path), f]));
    for (const path of entry.tabs) {
        const file = byPath.get(normalizePath(path));
        if (file && !getTabByPath(file.path)) createTab(file);
    }
    const savedActive = entry.active ? getTabByPath(entry.active) : null;
    if (savedActive || tabs.length > 0) {
        await activateTab((savedActive || tabs[0]).id, { skipPersist: true });
    }
}

// ── Dialogs ─────────────────────────────────────────────────────────────────

function rememberDialogFocus(overlay) {
    if (!overlay._focusTrap) {
        overlay._focusTrap = (e) => {
            if (e.key !== "Tab") return;
            const focusables = Array.from(overlay.querySelectorAll(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )).filter((el) => el.getClientRects().length);
            if (!focusables.length) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        };
        overlay.addEventListener("keydown", overlay._focusTrap);
    }
    // Nothing may stay open behind a modal dialog: its keys would still work.
    if (menuBar?.isOpen()) menuBar.close(true);
    closeAllMenus(true);
    if (palette?.isOpen()) palette.close();
    overlay._previousFocus = document.activeElement;
    const button = overlay.querySelector(".confirm-actions button:not([disabled])");
    if (button) requestAnimationFrame(() => button.focus());
}
function restoreDialogFocus(overlay) {
    const previous = overlay._previousFocus;
    overlay._previousFocus = null;
    if (previous && typeof previous.focus === "function") requestAnimationFrame(() => previous.focus());
    // Runs work that waited for the dialog, such as a folder rescan.
    setTimeout(updateStatusBar, 0);
}
function focusDialogPrimary(overlay) { rememberDialogFocus(overlay); }

/** A dialog that owns the keyboard. The settings page is not one. */
function modalDialogOpen() {
    return dirtyDialogOpen || closeDialogOpen || discardDialogOpen ||
        !revertOverlay.classList.contains("hidden") ||
        !$("welcome-overlay").classList.contains("hidden") ||
        !$("shortcuts-overlay").classList.contains("hidden");
}

function anyDialogOpen() {
    return modalDialogOpen() || settingsPage.isOpen();
}

function showDirtyDialog(dirtyTabs) {
    // Replacing an open dialog would leave its caller waiting for ever.
    if (dirtyDialogOpen) return Promise.resolve({ action: "cancel", ids: [] });
    const many = dirtyTabs.length > 1;
    dirtyTitle.textContent = many
        ? tp("dialog.save.titleMany", dirtyTabs.length)
        : t("dialog.save.title", { file: dirtyTabs[0]?.fileName || "" });
    dirtyMessage.textContent = t("dialog.save.message");
    dirtyFileList.innerHTML = "";
    dirtyFileList.classList.toggle("hidden", !many);
    for (const tab of dirtyTabs) {
        const row = document.createElement("label");
        row.className = "dirty-row";
        row.dataset.tabId = String(tab.id);
        row.innerHTML = `
            <input type="checkbox" checked />
            <span class="dirty-name"></span>
            <span class="dirty-path"></span>
        `;
        row.querySelector(".dirty-name").textContent = tab.fileName;
        row.querySelector(".dirty-path").textContent = tab.relativePath;
        dirtyFileList.appendChild(row);
    }
    dirtyOverlay.classList.remove("hidden");
    dirtyDialogOpen = true;
    focusDialogPrimary(dirtyOverlay);
    return new Promise((resolve) => { dirtyResolve = resolve; });
}

function finishDirtyDialog(action) {
    if (!dirtyDialogOpen || !dirtyResolve) return;
    const ids = Array.from(dirtyFileList.querySelectorAll(".dirty-row"))
        .filter((row) => row.querySelector("input").checked)
        .map((row) => Number(row.dataset.tabId));
    const resolve = dirtyResolve;
    dirtyResolve = null;
    dirtyDialogOpen = false;
    dirtyOverlay.classList.add("hidden");
    restoreDialogFocus(dirtyOverlay);
    resolve({ action, ids });
}

async function resolveDirty(verb, onlyTabs = null) {
    const dirty = (onlyTabs || tabs).filter((tab) => tab.dirty);
    if (dirty.length === 0) return { action: "none", ids: [] };
    const result = await showDirtyDialog(dirty);
    if (result.action === "discard" || result.action === "save") {
        // "Don't save" must stick: a pending auto-save would write these edits
        // while the caller is still getting on with closing.
        const saving = result.action === "save" ? result.ids : [];
        dirty.filter((tab) => !saving.includes(tab.id)).forEach(cancelAutoSave);
    }
    if (result.action === "save") {
        for (const id of result.ids) {
            const tab = getTabById(id);
            if (!tab) continue;
            let ok;
            if (tab.untitled) {
                ok = await saveTabAs(tab);
                // Backing out of "Save As" backs out of the whole question.
                if (ok === null) return { action: "cancel", ids: [] };
            } else {
                ok = await saveTabToDisk(tab, { explicit: true, alertOnError: true });
            }
            if (!ok || tab.dirty) {
                // An external change explains itself in the info bar.
                if (tab.conflict) await activateTab(tab.id);
                return { action: "error", ids: [] };
            }
        }
    }
    return result;
}

/**
 * The two-button destructive question. Resolves to "discard" on confirmation.
 * By default it asks about discarding unsaved changes.
 */
function showDiscardDialog(tab, {
    titleKey = "dialog.discard.title",
    messageKey = "dialog.discard.message",
    confirmKey = "action.discard",
    keepKey = "dialog.discard.keepEditing",
} = {}) {
    if (discardDialogOpen) return Promise.resolve("keep");
    discardTitle.textContent = t(titleKey, { file: tab.fileName });
    discardMessage.textContent = t(messageKey);
    discardConfirmBtn.textContent = t(confirmKey);
    discardKeepBtn.textContent = t(keepKey);
    discardOverlay.classList.remove("hidden");
    discardDialogOpen = true;
    focusDialogPrimary(discardOverlay);
    return new Promise((resolve) => { discardResolve = resolve; });
}

function finishDiscardDialog(action) {
    if (!discardDialogOpen || !discardResolve) return;
    const resolve = discardResolve;
    discardResolve = null;
    discardDialogOpen = false;
    discardOverlay.classList.add("hidden");
    restoreDialogFocus(discardOverlay);
    resolve(action);
}

function confirmRevert(tab) {
    if (!revertOverlay.classList.contains("hidden")) return Promise.resolve("cancel");
    revertTitle.textContent = t("dialog.revert.title", { file: tab.fileName });
    revertMessage.textContent = t("dialog.revert.message");
    revertOverlay.classList.remove("hidden");
    focusDialogPrimary(revertOverlay);
    return new Promise((resolve) => {
        const done = (action) => {
            revertOverlay.removeEventListener("click", onScrim);
            revertOverlay.removeEventListener("keydown", onKey);
            revertCancelBtn.removeEventListener("click", onCancel);
            revertConfirmBtn.removeEventListener("click", onConfirm);
            revertOverlay.classList.add("hidden");
            restoreDialogFocus(revertOverlay);
            resolve(action);
        };
        const onCancel = () => done("cancel");
        const onConfirm = () => done("revert");
        const onScrim = (e) => { if (e.target === revertOverlay) done("cancel"); };
        const onKey = (e) => { if (e.key === "Escape") done("cancel"); };
        revertCancelBtn.addEventListener("click", onCancel);
        revertConfirmBtn.addEventListener("click", onConfirm);
        revertOverlay.addEventListener("click", onScrim);
        revertOverlay.addEventListener("keydown", onKey);
    });
}

async function revertTab(tab) {
    if (!tab) return;
    const action = await confirmRevert(tab);
    if (action !== "revert") return;
    await waitForSave(tab);
    if (!tabs.includes(tab)) return;
    try {
        const saved = await invoke("read_file", { filePath: tab.path });
        cancelAutoSave(tab);
        diskGuard.reset(tab);
        forgetLosses(tab);
        destroyTabEditor(tab);
        tab.content = saved;
        tab.draftMarkdown = null;
        tab.rawMarkdownContent = "";
        tab.dirty = false;
        tab.missing = false;
        if (getActiveTab() === tab) {
            renderedContent.style.display = "block";
            editorContainer.classList.add("hidden");
            editorContainer.style.display = "none";
            renderMarkdown(saved);
        }
        renderTabBar();
        updateDocumentChrome();
        updateStatusBar();
        persistCurrentTabs();
    } catch (error) {
        notifyFailure("error.revert.title", error, { file: tab.fileName });
    }
}

// ── Per-tab editors ─────────────────────────────────────────────────────────

/** Names with a command get its shortcut in the tooltip. */
function toolbarButton(cls, key, extra = "") {
    const cmd = commands.get(key);
    const label = cmd ? commands.label(cmd) : t(key);
    const tooltip = cmd ? commands.title(key) : label;
    return `<button type="button" class="${cls}" title="${tooltip}" aria-label="${label}" ${extra}></button>`;
}

function blockMenuItem(format, labelKey, command = null) {
    const shortcut = command ? `<kbd>${commands.get(command).shortcut}</kbd>` : "";
    return `<button type="button" role="menuitem" class="bm-${format}" data-block-format="${format}"><span>${t(labelKey)}</span>${shortcut}</button>`;
}

function historyButton(kind) {
    const id = `edit.${kind}`;
    return `<button type="button" class="format-btn" data-format-action="${kind}" title="${commands.title(id)}" aria-label="${commands.label(commands.get(id))}"><span data-icon="${kind}"></span></button>`;
}

function buildToolbarHtml() {
    return `
        <div class="format-bar" role="toolbar" aria-label="${t("settings.formattingBar")}">
            <div class="block-select">
                <button type="button" class="block-btn" data-block-toggle aria-haspopup="menu" aria-expanded="false">
                    <span data-block-label>${t("format.paragraph")}</span>
                    <span data-icon="chevron-down"></span>
                </button>
                <div class="block-menu hidden" role="menu" data-block-menu>
                    ${blockMenuItem("p", "format.paragraph")}
                    ${blockMenuItem("h1", "format.heading1", "format.h1")}
                    ${blockMenuItem("h2", "format.heading2", "format.h2")}
                    ${blockMenuItem("h3", "format.heading3", "format.h3")}
                    ${blockMenuItem("blockquote", "format.quote", "format.quote")}
                    ${blockMenuItem("code-block", "format.codeBlock")}
                </div>
            </div>
            <span class="vsep"></span>
            <span class="ql-formats">
                ${toolbarButton("ql-bold", "format.bold")}
                ${toolbarButton("ql-italic", "format.italic")}
                ${toolbarButton("ql-underline", "format.underline")}
                ${toolbarButton("ql-strike", "format.strike")}
                ${toolbarButton("ql-code", "format.inlineCode")}
            </span>
            <span class="ql-formats">
                ${toolbarButton("ql-link", "format.link")}
                ${toolbarButton("ql-image", "format.image")}
                ${toolbarButton("ql-table-better", "format.table")}
            </span>
            <span class="ql-formats">
                ${toolbarButton("ql-list ql-bullet", "format.bulletList", 'value="bullet"')}
                ${toolbarButton("ql-list ql-ordered", "format.numberedList", 'value="ordered"')}
            </span>
            <span class="ql-formats">
                ${toolbarButton("ql-blockquote", "format.quote")}
                ${toolbarButton("ql-code-block", "format.codeBlock")}
            </span>
            <span class="ql-formats">
                ${toolbarButton("ql-clean", "format.clearFormatting")}
            </span>
            <span class="format-spacer"></span>
            ${historyButton("undo")}
            ${historyButton("redo")}
        </div>
    `;
}

function ensureTabPane(tab) {
    if (tab.pane) return tab.pane;
    const pane = document.createElement("div");
    pane.className = "editor-pane";
    pane.style.display = "none";
    pane.dataset.tabId = String(tab.id);
    tab.pane = pane;
    editorContainer.appendChild(pane);
    return pane;
}

function destroyQuillOnly(tab) {
    if (tab.quillMarkdown) {
        try { tab.quillMarkdown.destroy(); } catch (err) { console.warn("Error destroying QuillMarkdown:", err); }
        tab.quillMarkdown = null;
    }
    tab.quillEditor = null;
}

function destroyTabEditor(tab) {
    destroyQuillOnly(tab);
    if (tab.pane) { tab.pane.remove(); tab.pane = null; }
    tab.isEditMode = false;
    tab.isSourceMode = false;
    tab.rawMarkdownContent = "";
}

function initQuillForTab(tab, markdown) {
    const pane = ensureTabPane(tab);
    pane.innerHTML = "";
    pane.style.display = "flex";

    const toolbar = document.createElement("div");
    toolbar.className = "quill-toolbar-pane";
    toolbar.id = `quill-toolbar-${tab.id}`;
    toolbar.innerHTML = buildToolbarHtml();
    pane.appendChild(toolbar);
    hydrateIcons(toolbar);

    const host = document.createElement("div");
    host.className = "quill-host";
    pane.appendChild(host);

    const preserver = createSourcePreserver(markdown);
    const htmlContent = parseMarkdownForEditor(preserver.body);
    const editor = new Quill(host, {
        modules: {
            toolbar: `#quill-toolbar-${tab.id}`,
            "table-better": {
                language: "en_US",
                menus: ["column", "row", "merge", "table", "cell", "wrap", "copy", "delete"],
                toolbarTable: true,
            },
            keyboard: { bindings: QuillTableBetter.keyboardBindings },
            // The editor's own way would write the whole picture into the text.
            uploader: {
                mimetypes: Object.keys(ADDABLE),
                handler: (range, files) => addPicturesToEditor(tab, range, files),
            },
        },
        theme: "snow",
        placeholder: t("editor.placeholder"),
    });
    editor.clipboard.addMatcher(Node.ELEMENT_NODE, forgetPastedDirection);
    mirrorTableTools(editor.getModule("table-better"));
    bindEditorKeys(editor);
    const delta = editor.clipboard.convert({ html: htmlContent });
    editor.updateContents(delta, Quill.sources.USER);
    editor.setSelection(0, Quill.sources.SILENT);
    // Loading the file is not something to undo: Ctrl+Z would empty it.
    editor.history.clear();
    tab.quillEditor = editor;

    try {
        tab.quillMarkdown = new QuillMarkdown(editor, {
            markdownShortcut: true,
            markdownShortcutSpaces: 1,
            quoteText: true,
            deleteOnBackspace: true,
            undoLikeWord: true,
        });
    } catch (err) {
        console.warn("QuillMarkdown initialization failed:", err);
    }

    preserver.start(convertEditor(editor));
    tab.preserver = preserver;
    tab.editorRisks = [];
    tab.editorBaseline = getEditorMarkdown(tab);
    editor.on("text-change", () => {
        markTabDirty(tab);
        applyDirections(editor.root);
    });
    editor.on("editor-change", () => {
        images.hydrate(editor.root, documentContext(tab));
        showListStarts(editor.root);
        updateBlockLabel(tab);
    });
    images.hydrate(editor.root, documentContext(tab));
    showListStarts(editor.root);
    applyDirections(editor.root);
    applySpellcheck();
    applyFormattingBar();
    showTabPane(tab);
    updateBlockLabel(tab);
}

function switchToSourceMode(tab) {
    if (!tab) return;
    let markdown = getEditorMarkdown(tab);
    // An untouched file is shown as written, not as the editor re-renders it.
    if (!tab.dirty && markdown === tab.editorBaseline && tab.content !== null) markdown = tab.content;
    carryLosses(tab);
    destroyQuillOnly(tab);
    const pane = ensureTabPane(tab);
    pane.innerHTML = "";
    pane.style.display = "flex";
    const textarea = document.createElement("textarea");
    textarea.id = `source-editor-${tab.id}`;
    textarea.className = "source-editor-pane";
    textarea.placeholder = t("editor.sourcePlaceholder");
    textarea.value = markdown;
    textarea.spellcheck = settings.spellcheck === true;
    textarea.addEventListener("input", () => markTabDirty(tab));
    textarea.addEventListener("keydown", (e) => {
        if (e.key === "Tab" && !e.ctrlKey && !e.altKey) {
            e.preventDefault();
            // Through the browser's editing, so Ctrl+Z can take it back.
            document.execCommand("insertText", false, "    ");
        }
    });
    const addPicturesHere = (files) => {
        let added = 0;
        addPictures(tab, files, (link) => {
            if (!textarea.isConnected) return;
            textarea.focus();
            document.execCommand("insertText", false, `${added++ ? "\n\n" : ""}![](${link})`);
        });
    };
    textarea.addEventListener("paste", (e) => {
        // Text wins: some programs also offer a picture of what was copied.
        const { files } = e.clipboardData;
        if (!files.length || e.clipboardData.getData("text/plain")) return;
        e.preventDefault();
        addPicturesHere(files);
    });
    textarea.addEventListener("drop", (e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        addPicturesHere(e.dataTransfer.files);
    });
    pane.appendChild(textarea);
    // Read back from the textarea, which normalizes line endings.
    tab.editorBaseline = withLineEndings(tab, textarea.value);
    tab.rawMarkdownContent = textarea.value;
    tab.isSourceMode = true;
    showTabPane(tab);
    updateStatusBar();
}

function switchToWysiwygMode(tab) {
    if (!tab) return;
    const textarea = tab.pane && tab.pane.querySelector("textarea.source-editor-pane");
    const markdown = textarea ? textarea.value : tab.rawMarkdownContent || tab.content || "";
    tab.rawMarkdownContent = markdown;
    tab.isSourceMode = false;
    initQuillForTab(tab, markdown);
}

async function enterEditMode(tab, markdown = null) {
    if (!tab) return;
    try {
        tab.savedScrollRatio = captureRenderedScrollRatio();
        if (tab.content === null && !tab.missing) {
            tab.content = await invoke("read_file", { filePath: tab.path });
        }
        if (getActiveTab() !== tab) return;
        renderedContent.style.display = "none";
        editorContainer.classList.remove("hidden");
        editorContainer.style.display = "flex";
        tab.isEditMode = true;
        const initialMarkdown = markdown === null ? getTabMarkdown(tab) : markdown;
        // The editor is now the source of truth: stop preferring the stored
        // draft, otherwise edits typed after a Read → Edit round trip are lost.
        tab.draftMarkdown = null;
        initQuillForTab(tab, initialMarkdown);
        updateDocumentChrome();
        const scroller = editorScroller(tab);
        if (scroller && tab.editorScrollRatio > 0) {
            requestAnimationFrame(() => {
                const maxScroll = scroller.scrollHeight - scroller.clientHeight;
                if (maxScroll > 0) scroller.scrollTop = tab.editorScrollRatio * maxScroll;
            });
        }
    } catch (error) {
        console.error("Failed to enter edit mode:", error);
    }
}

/** Leave the editor without discarding the draft (Read still renders it). */
function leaveEditorPreservingDraft(tab) {
    if (!tab || !tab.isEditMode) return;
    const markdown = getTabMarkdown(tab);
    // Compare with what the editor started from, not with the file: Turndown
    // normalizes markup, and an untouched file must stay as it is on disk.
    if (!tab.dirty && markdown !== tab.editorBaseline) markTabDirty(tab);
    tab.draftMarkdown = tab.dirty ? markdown : null;
    carryLosses(tab);
    destroyTabEditor(tab);
}

async function setTabMode(tab, mode) {
    if (!tab || tabMode(tab) === mode) return;
    if (mode === "read") {
        leaveEditorPreservingDraft(tab);
        renderedContent.style.display = "block";
        editorContainer.classList.add("hidden");
        editorContainer.style.display = "none";
        renderMarkdown(getTabMarkdown(tab));
        restoreRenderedScrollPosition(tab.savedScrollRatio);
    } else if (mode === "source") {
        if (!tab.isEditMode) await enterEditMode(tab);
        if (getActiveTab() === tab) {
            switchToSourceMode(tab);
            // Replacing the editor drops focus; hand it to the source.
            const source = tab.pane?.querySelector("textarea.source-editor-pane");
            if (source && document.activeElement === document.body) {
                source.setSelectionRange(0, 0);
                source.focus({ preventScroll: true });
            }
        }
    } else if (mode === "edit") {
        if (tab.isSourceMode) switchToWysiwygMode(tab);
        else if (!tab.isEditMode) await enterEditMode(tab);
    }
    updateDocumentChrome();
    updateStatusBar();
    renderTabBar();
    persistCurrentTabs();
}

/** The whole of a Quill editor, converted to Markdown. */
function convertEditor(editor) {
    const cleanedHtml = stripTableTemporaryArtifacts(restoreSpaces(editor.getSemanticHTML()), editor);
    return finishMarkdown(turndown.turndown(cleanedHtml));
}

/** The text to save: the original wherever nothing was edited. */
function getEditorMarkdown(tab = getActiveTab()) {
    if (!tab || !tab.quillEditor) return tab ? tab.rawMarkdownContent : "";
    const { markdown, risks } = tab.preserver.merge(convertEditor(tab.quillEditor));
    tab.editorRisks = risks;
    return withLineEndings(tab, markdown);
}

/** Bold, links and so on inside inline code would be saved as literal
 *  asterisks and brackets, so move that formatting around the code. */
function hoistCodeFormatting(doc) {
    doc.querySelectorAll("code").forEach((code) => {
        if (code.closest("pre") || !code.firstElementChild) return;
        const walker = doc.createTreeWalker(code, NodeFilter.SHOW_TEXT);
        const pieces = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            let piece = code.cloneNode(false);
            piece.textContent = node.data;
            for (let el = node.parentElement; el !== code; el = el.parentElement) {
                const wrapper = el.cloneNode(false);
                wrapper.appendChild(piece);
                piece = wrapper;
            }
            pieces.push(piece);
        }
        code.replaceWith(...pieces);
    });
}

function stripTableTemporaryArtifacts(html, editor) {
    if (!html) return html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    removeDirections(doc);
    restoreListStarts(doc, editor);
    keepMathBlocks(doc);
    doc.querySelectorAll("temporary.ql-table-temporary").forEach((el) => el.remove());
    doc.querySelectorAll("td > p, th > p").forEach((p) => {
        if (p.previousSibling) p.before(" ");
        p.querySelectorAll("br").forEach((br) => br.replaceWith(" "));
        p.replaceWith(...p.childNodes);
    });
    doc.querySelectorAll("table").forEach((table) => {
        if (table.querySelectorAll("tr").length === 0) { table.remove(); return; }
        if (table.querySelector("thead")) return;
        const tbody = table.querySelector("tbody");
        const firstRow = tbody && tbody.querySelector("tr");
        if (!firstRow) return;
        const thead = doc.createElement("thead");
        firstRow.querySelectorAll("td").forEach((td) => {
            const th = doc.createElement("th");
            for (const attr of td.attributes) th.setAttribute(attr.name, attr.value);
            th.append(...td.childNodes);
            td.replaceWith(th);
        });
        thead.appendChild(firstRow);
        table.insertBefore(thead, tbody);
    });
    doc.querySelectorAll("pre").forEach((pre) => {
        if (pre.querySelector("code")) return;
        const code = doc.createElement("code");
        const lang = pre.getAttribute("data-language");
        if (lang) code.className = `language-${lang}`;
        while (pre.firstChild) code.appendChild(pre.firstChild);
        pre.appendChild(code);
    });
    hoistCodeFormatting(doc);
    joinSplitBlocks(doc);
    const body = doc.body;
    while (body.lastElementChild && body.lastElementChild.tagName === "P" && body.lastElementChild.innerHTML.trim() === "") {
        body.removeChild(body.lastElementChild);
    }
    return doc.body.innerHTML;
}

// ── Settings ────────────────────────────────────────────────────────────────

async function loadSettings() {
    try {
        settings = await invoke("get_settings");
    } catch (err) {
        console.warn("Failed to load settings, using defaults:", err);
        settings = { recent_folders: [], theme: "system" };
    }
    if (!settings.default_font) settings.default_font = "Inter";
    if (!settings.header_font) settings.header_font = "Merriweather";
    if (!settings.code_font) settings.code_font = "JetBrains Mono";
    if (!settings.default_font_size) settings.default_font_size = 16;
    if (!settings.header_font_size) settings.header_font_size = 26;
    if (!settings.code_font_size) settings.code_font_size = 14;
    settings.zoom_level = snapZoomToLevel(settings.zoom_level || settings.default_zoom || 100);
    settings.default_zoom = snapZoomToLevel(settings.default_zoom || 100);
    settings.use_gitignore = settings.use_gitignore !== false;
    settings.hide_hidden_folders = settings.hide_hidden_folders !== false;
    settings.auto_save = settings.auto_save !== false;
    settings.auto_save_mode = settings.auto_save_mode === "interval" ? "interval" : "after_delay";
    settings.open_in_mode = settings.open_in_mode === "edit" ? "edit" : "read";
    settings.spellcheck = settings.spellcheck === true;
    settings.show_formatting_bar = settings.show_formatting_bar !== false;
    settings.page_width = ["narrow", "medium", "wide", "full"].includes(settings.page_width) ? settings.page_width : "medium";
    settings.restore_tabs = settings.restore_tabs !== false;
    settings.folder_closed = settings.folder_closed === true;
    settings.markdown_bullet = ["-", "*", "+"].includes(settings.markdown_bullet) ? settings.markdown_bullet : "-";
    settings.markdown_emphasis = settings.markdown_emphasis === "_" ? "_" : "*";
    settings.markdown_heading_style = settings.markdown_heading_style === "setext" ? "setext" : "atx";
    settings.file_view = settings.file_view === "tree" ? "tree" : "list";
    settings.file_sort = settings.file_sort === "modified" ? "modified" : "name";
    settings.tree_show_all_dirs = settings.tree_show_all_dirs === true;
    settings.show_welcome_popover = settings.show_welcome_popover !== false;
    settings.welcome_popover_last_shown = typeof settings.welcome_popover_last_shown === "string" ? settings.welcome_popover_last_shown : "";
    settings.welcome_popover_version = typeof settings.welcome_popover_version === "string" ? settings.welcome_popover_version : "";
    if (!settings.folder_tabs || typeof settings.folder_tabs !== "object") settings.folder_tabs = {};
    savedSettings = structuredClone(settings);
    // A fresh install or an upgrade turns the welcome popover back on, even
    // if the user had turned it off for the previous version.
    const welcomeVersion = await currentAppVersion();
    if (reconcileWelcomePopoverVersion(settings, welcomeVersion)) {
        await persistSettings();
    }
    applyLocale(settings.locale ?? SYSTEM_LOCALE);
    hydrateIcons();
    applyCommandTitles();
    menuBar.refresh();
    applySidebarWidth(settings.sidebar_width);
    applyTheme(settings.theme);
    applyFonts();
    applyMarkdownStyle();
    renderRecentFolders();
    updateFolderSwitch();
    settingsPage.refresh();
    updateStatusBar();
}

// What this window last read or wrote: see settings-merge.js.
let savedSettings = {};
// One write at a time, each starting from what the last one left.
let settingsWrite = Promise.resolve();

/** Called before this window adds to or clears the folder history. */
async function adoptFolderHistory() {
    await flushSettings();
    try {
        const { recent_folders, folder_tabs, folder_closed } = await invoke("get_settings");
        const history = { recent_folders, folder_tabs: folder_tabs || {}, folder_closed };
        Object.assign(settings, history);
        Object.assign(savedSettings, structuredClone(history));
    } catch (err) { console.warn("Failed to read settings:", err); }
}

function persistSettings() {
    settingsWrite = settingsWrite.then(async () => {
        const mine = structuredClone(settings);
        const onDisk = await invoke("get_settings").catch(() => mine);
        await invoke("save_settings", { settings: mergeSettings(onDisk, savedSettings, mine) });
        savedSettings = mine;
    }).catch((err) => console.warn("Failed to save settings:", err));
    return settingsWrite;
}
function persistSettingsDebounced() {
    if (settingsFlushTimer) clearTimeout(settingsFlushTimer);
    settingsFlushTimer = setTimeout(() => { settingsFlushTimer = null; persistSettings(); }, 200);
}
/** Writes what is still waiting, and waits for writes under way. */
function flushSettings() {
    if (!settingsFlushTimer) return settingsWrite;
    clearTimeout(settingsFlushTimer);
    settingsFlushTimer = null;
    return persistSettings();
}
function normalizePath(p) { return (p || "").replace(/\\/g, "/"); }

function persistCurrentTabs(immediate = false) {
    if (!currentFolder) return;
    if (!settings.folder_tabs) settings.folder_tabs = {};
    const active = getActiveTab();
    settings.folder_tabs[normalizePath(currentFolder)] = {
        tabs: tabs.filter((t) => !t.untitled).map((t) => normalizePath(t.path)),
        active: active && !active.untitled ? normalizePath(active.path) : null,
    };
    persistSettingsDebounced();
    if (immediate) flushSettings();
}

// ── Theme ───────────────────────────────────────────────────────────────────

function resolvedTheme(theme) {
    if (theme === "system") {
        return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return theme === "light" ? "light" : "dark";
}

function applyTheme(theme) {
    const preference = ["light", "dark", "system"].includes(theme) ? theme : "system";
    const effective = resolvedTheme(preference);
    document.documentElement.setAttribute("data-theme", effective);
    document.documentElement.style.colorScheme = effective;
    settings.theme = preference;
    // Diagrams are images, so they are drawn again in the new colours.
    renderDiagrams(renderedContentInner, effective, t);
}

if (window.matchMedia) {
    const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemThemeChange = () => { if (settings.theme === "system") applyTheme("system"); };
    if (darkQuery.addEventListener) darkQuery.addEventListener("change", onSystemThemeChange);
    else darkQuery.addListener(onSystemThemeChange);
}

// ── Fonts and reading width ─────────────────────────────────────────────────

/** `key` is a real AppSettings key such as "default_font" or "header_font". */
function applyFonts(key = null, value = null, size = null) {
    if (key) {
        if (value !== null) settings[key] = value;
        if (size !== null) settings[`${key}_size`] = size;
    }
    loadGoogleFont(settings.default_font);
    if (settings.header_font !== settings.default_font) loadGoogleFont(settings.header_font);
    if (settings.code_font !== settings.default_font && settings.code_font !== settings.header_font) loadGoogleFont(settings.code_font);

    // The interface font. Segoe UI draws the scripts the chosen font lacks.
    document.documentElement.style.setProperty("--font-sans", `'${settings.default_font}', 'Segoe UI', ${LOCAL_FONT_FALLBACKS[settings.default_font] || "sans-serif"}`);
    document.documentElement.style.setProperty("--user-font-sans", `'${settings.default_font}', ${LOCAL_FONT_FALLBACKS[settings.default_font] || "sans-serif"}`);
    document.documentElement.style.setProperty("--user-font-heading", `'${settings.header_font}', ${LOCAL_FONT_FALLBACKS[settings.header_font] || "sans-serif"}`);
    document.documentElement.style.setProperty("--font-mono", `'${settings.code_font}', 'Consolas', 'Courier New', monospace`);
    document.documentElement.style.setProperty("--md-font-mono", `'${settings.code_font}', 'Consolas', 'Courier New', monospace`);
    applyZoom();
}

function applyMarkdownStyle() {
    turndown.options.bulletListMarker = settings.markdown_bullet || "-";
    turndown.options.emDelimiter = settings.markdown_emphasis || "*";
    turndown.options.headingStyle = settings.markdown_heading_style || "atx";
}

function applySpellcheck() {
    const on = settings.spellcheck === true;
    document.querySelectorAll(".ql-editor").forEach((el) => { el.spellcheck = on; });
    document.querySelectorAll("textarea.source-editor-pane").forEach((el) => { el.spellcheck = on; });
}

function applyFormattingBar() {
    const show = settings.show_formatting_bar !== false;
    document.querySelectorAll(".quill-toolbar-pane").forEach((el) => {
        el.style.display = show ? "" : "none";
    });
}

// ── Zoom ────────────────────────────────────────────────────────────────────

const ZOOM_LEVELS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
const DEFAULT_ZOOM = 100;
const PAGE_WIDTH_BASE = { narrow: 640, medium: 800, wide: 1040, full: 4000 };
let lastWheelZoomTime = 0;

function clampZoom(level) {
    const n = Math.round(Number(level));
    if (!Number.isFinite(n)) return DEFAULT_ZOOM;
    return Math.max(ZOOM_LEVELS[0], Math.min(ZOOM_LEVELS[ZOOM_LEVELS.length - 1], n));
}
function snapZoomToLevel(level) {
    const n = clampZoom(level);
    return ZOOM_LEVELS.reduce((best, candidate) =>
        Math.abs(candidate - n) < Math.abs(best - n) ? candidate : best, DEFAULT_ZOOM);
}
function applyPageWidth() {
    // applyZoom() writes the final variable; this just triggers it.
    applyZoom();
}
function applyZoom() {
    const zoom = snapZoomToLevel(settings.zoom_level);
    settings.zoom_level = zoom;
    const factor = zoom / 100;
    const scaled = (base) => `${Math.round(base * factor * 100) / 100}px`;
    document.documentElement.style.setProperty("--md-font-size", scaled(settings.default_font_size ?? 16));
    document.documentElement.style.setProperty("--md-heading-base-size", scaled(settings.header_font_size ?? 26));
    document.documentElement.style.setProperty("--md-code-font-size", scaled(settings.code_font_size ?? 14));
    const width = PAGE_WIDTH_BASE[settings.page_width] || PAGE_WIDTH_BASE.medium;
    document.documentElement.style.setProperty("--content-max-width", `${Math.round(width * factor)}px`);
    zoomVal.textContent = `${zoom}%`;
    zoomVal.title = zoom === DEFAULT_ZOOM ? t("zoom.normal") : t("zoom.changed", { zoom });
    zoomVal.classList.toggle("zoomed", zoom !== DEFAULT_ZOOM);
}
function setZoom(level) {
    const next = snapZoomToLevel(level);
    if (next === settings.zoom_level) return;
    settings.zoom_level = next;
    applyZoom();
    persistSettingsDebounced();
}
function changeZoom(direction) {
    const current = ZOOM_LEVELS.indexOf(settings.zoom_level);
    const index = current === -1 ? ZOOM_LEVELS.indexOf(DEFAULT_ZOOM) : current;
    setZoom(ZOOM_LEVELS[Math.max(0, Math.min(ZOOM_LEVELS.length - 1, index + direction))]);
}
function applyDefaultZoom() {
    settings.zoom_level = snapZoomToLevel(settings.default_zoom);
    applyZoom();
    persistSettingsDebounced();
}

zoomVal.addEventListener("click", () => setZoom(DEFAULT_ZOOM));
$("zoom-in").addEventListener("click", () => changeZoom(1));
$("zoom-out").addEventListener("click", () => changeZoom(-1));

document.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.deltaY === 0) return;
    e.preventDefault();
    const now = Date.now();
    if (now - lastWheelZoomTime < 100) return;
    lastWheelZoomTime = now;
    changeZoom(e.deltaY < 0 ? 1 : -1);
}, { passive: false, capture: true });

// ── Sidebar toggle ──────────────────────────────────────────────────────────

function toggleSidebar() {
    app.classList.toggle("sidebar-hidden");
    const isHidden = app.classList.contains("sidebar-hidden");
    sidebarToggle.dataset.titleKey = isHidden ? "sidebar.show" : "sidebar.hide";
    applyCommandTitles();
    sidebarToggle.setAttribute("aria-pressed", String(!isHidden));
    menuBar.refresh();
}
sidebarToggle.addEventListener("click", () => commands.run("view.sidebar"));

// ── Menus ───────────────────────────────────────────────────────────────────

function closeAllMenus(restoreFocus = false) {
    popup?.close(restoreFocus);
}

/** Drop-down under a button; a second click on the button closes it. */
function toggleDropdown(button, items, label, align = "start") {
    if (popup.isOpenFrom(button)) popup.close();
    else popup.open(items, { anchor: button, align, label });
}

/** A right-click (or Shift+F10) menu for a tab, file or folder. */
function openContextMenu(kind, e, invoker, target) {
    e.preventDefault();
    e.stopPropagation();
    popup.open(CONTEXT_MENUS[kind], { x: e.clientX, y: e.clientY, invoker, target, label: t("action.more") });
}

function folderMenuItems() {
    return [
        { heading: t("menu.recentFolders") }, ...popup.recentItems(), "-",
        "file.openFolder", "folder.reveal", "file.closeFolder",
    ];
}

function viewOptionItems() {
    return [
        { heading: t("view.showAs") }, "view.asTree", "view.asList", "-",
        "view.allDirs", "view.gitignore", "-",
        { heading: t("sort.by") }, "view.sortName", "view.sortModified",
    ];
}

folderSwitch.addEventListener("click", () => toggleDropdown(folderSwitch, folderMenuItems(), t("folder.switch")));
sidebarMoreBtn.addEventListener("click", () => toggleDropdown(sidebarMoreBtn, viewOptionItems(), t("sidebar.viewOptions")));
docMoreBtn.addEventListener("click", () => toggleDropdown(docMoreBtn, CONTEXT_MENUS.document, t("action.more"), "end"));

// The web view's own menu offers Back and Refresh, and a refresh would throw
// unsaved edits away. It is left to text fields and selected text only.
document.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented || e.target.closest("input, textarea, [contenteditable='true']")) return;
    if (!window.getSelection().isCollapsed) return;
    e.preventDefault();
    if (e.target.closest("#rendered-content") && getActiveTab()) openContextMenu("document", e, renderedContent, {});
});

// ── Sidebar width ───────────────────────────────────────────────────────────

const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 480;
const SIDEBAR_DEFAULT = 264;

function applySidebarWidth(width) {
    const value = Math.round(Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Number(width) || SIDEBAR_DEFAULT)));
    settings.sidebar_width = value;
    document.documentElement.style.setProperty("--sidebar-width", `${value}px`);
    sidebarSplitter.setAttribute("aria-valuenow", String(value));
}

sidebarSplitter.setAttribute("aria-valuemin", String(SIDEBAR_MIN));
sidebarSplitter.setAttribute("aria-valuemax", String(SIDEBAR_MAX));
sidebarSplitter.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sidebarSplitter.setPointerCapture(e.pointerId);
    app.classList.add("resizing");
    const startX = e.clientX;
    const startWidth = $("sidebar").offsetWidth;
    const toTheRight = isRtl() ? -1 : 1;
    const move = (ev) => applySidebarWidth(startWidth + (ev.clientX - startX) * toTheRight);
    const stop = () => {
        sidebarSplitter.removeEventListener("pointermove", move);
        sidebarSplitter.removeEventListener("lostpointercapture", stop);
        app.classList.remove("resizing");
        persistSettings();
    };
    sidebarSplitter.addEventListener("pointermove", move);
    sidebarSplitter.addEventListener("lostpointercapture", stop);
});
sidebarSplitter.addEventListener("dblclick", () => { applySidebarWidth(SIDEBAR_DEFAULT); persistSettings(); });
sidebarSplitter.addEventListener("keydown", (e) => {
    const width = settings.sidebar_width || SIDEBAR_DEFAULT;
    const next = { ArrowLeft: width - 16, ArrowRight: width + 16, Home: SIDEBAR_MIN, End: SIDEBAR_MAX }[logicalKey(e.key)];
    if (next === undefined) return;
    e.preventDefault();
    applySidebarWidth(next);
    persistSettingsDebounced();
});

// ── Settings page ───────────────────────────────────────────────────────────

function buildLanguageSelect() {
    const select = $("language-select");
    if (!select || select.options.length) return;
    const systemOption = document.createElement("option");
    systemOption.value = SYSTEM_LOCALE;
    systemOption.textContent = t("settings.systemDefault");
    select.appendChild(systemOption);
    for (const { code, nativeName } of LOCALES) {
        const option = document.createElement("option");
        option.value = code;
        option.textContent = nativeName;
        select.appendChild(option);
    }
}

function buildFontSelect(selectEl, currentFont, category = null) {
    selectEl.innerHTML = "";
    const categories = category
        ? [category]
        : ["sans-serif", "serif", "monospace"];
    categories.forEach((cat) => {
        const fonts = GOOGLE_FONTS.filter((f) => f.category === cat);
        if (!fonts.length) return;
        const group = document.createElement("optgroup");
        group.label = t(`fonts.${cat === "sans-serif" ? "sansSerif" : cat}`);
        fonts.forEach((f) => {
            const opt = document.createElement("option");
            opt.value = f.family;
            opt.textContent = f.family;
            opt.style.fontFamily = `'${f.family}', ${LOCAL_FONT_FALLBACKS[f.family] || "sans-serif"}`;
            if (f.family === currentFont) opt.selected = true;
            group.appendChild(opt);
        });
        selectEl.appendChild(group);
    });
    if (!Array.from(selectEl.options).some((o) => o.value === currentFont)) {
        const opt = document.createElement("option");
        opt.value = currentFont;
        opt.textContent = currentFont;
        opt.selected = true;
        selectEl.insertBefore(opt, selectEl.firstChild);
    }
}

function buildShortcutsTable() {
    const body = $("shortcuts-body");
    if (!body || !commands) return;
    body.innerHTML = "";
    for (const group of commands.table()) {
        const h = document.createElement("tr");
        const th = document.createElement("th");
        th.colSpan = 2;
        th.textContent = group.heading;
        h.appendChild(th);
        body.appendChild(h);
        for (const row of group.rows) {
            if (!row.shortcut) continue;
            const tr = document.createElement("tr");
            const td1 = document.createElement("td");
            td1.textContent = row.label;
            const td2 = document.createElement("td");
            const kbd = document.createElement("kbd");
            kbd.textContent = row.shortcut;
            td2.appendChild(kbd);
            tr.append(td1, td2);
            body.appendChild(tr);
        }
    }
}

/** The bare version, or null when neither the backend nor the build knows it. */
async function currentAppVersion() {
    try { return await invoke("get_app_version"); }
    catch {
        return typeof __APP_VERSION__ !== "undefined" && __APP_VERSION__ ? __APP_VERSION__ : null;
    }
}

async function getAppVersion() {
    const version = await currentAppVersion();
    if (version) return version;
    console.warn("Failed to read app version");
    return t("about.unknownVersion");
}

async function openExternal(link) {
    try { await openExternalUrl(link); }
    catch (err) {
        console.warn("Failed to open external link:", err);
        window.open(link, "_blank", "noopener,noreferrer");
    }
}

const settingsPage = createSettingsPage({
    settings: () => settings,
    persist: persistSettings,
    applyTheme,
    applyPageWidth,
    applyDefaultZoom,
    applyFonts,
    applySpellcheck,
    applyFormattingBar,
    applyMarkdownStyle,
    applyLocaleAndReload: () => window.location.reload(),
    rescan: () => rescanCurrentFolder(),
    onScanSettingsChanged: () => restartWatching(),
    onViewChanged: () => {
        treeDirs = null;
        treeDirsFolder = null;
        renderFileView(currentFiles);
    },
    onAutoSaveChanged: () => { tabs.forEach(scheduleAutoSave); updateStatusBar(); },
    onLocaleChanged: () => {
        hydrateIcons();
        applyCommandTitles();
        titleBar.refresh();
        buildShortcutsTable();
        menuBar.refresh();
        updateFolderSwitch();
        renderRecentFolders();
        renderFileView(currentFiles);
        renderTabBar();
        updateDocumentChrome();
        updateStatusBar();
        settingsPage.refresh();
    },
    getVersion: getAppVersion,
    openExternal,
    notifyCopy: (title) => notify({ kind: "success", title, timeout: 3000 }),
    close: () => {
        document.body.classList.remove("settings-open");
        updateDocumentChrome();
        updateStatusBar();
    },
});

// ── Shell: commands, menu bar, palette ──────────────────────────────────────

/** Apply a block format from the formatting bar or Ctrl+1/2/3. */
function setBlockFormat(value) {
    const quill = getActiveTab()?.quillEditor;
    if (!quill) return;
    const header = /^h[1-6]$/.test(value) ? Number(value[1]) : false;
    if (value !== "blockquote") quill.format("blockquote", false, "user");
    if (value !== "code-block") quill.format("code-block", false, "user");
    quill.format("header", header, "user");
    if (value === "blockquote" || value === "code-block") quill.format(value, true, "user");
}

/** The formatting commands that the editor does not bind itself. */
function formatDocument(name) {
    const quill = getActiveTab()?.quillEditor;
    if (!quill) return;
    const range = quill.getSelection(true);
    const current = quill.getFormat(range);
    const toggle = (key, value = true) => quill.format(key, current[key] === value ? false : value, "user");
    if (/^h[1-3]$/.test(name)) setBlockFormat(name);
    else if (name === "bold" || name === "italic" || name === "underline" || name === "strike") toggle(name);
    else if (name === "inlineCode") toggle("code");
    else if (name === "bulletList") toggle("list", "bullet");
    else if (name === "numberedList") toggle("list", "ordered");
    else if (name === "quote") setBlockFormat(current.blockquote ? "p" : "blockquote");
    else if (name === "clearFormatting") {
        if (range.length) quill.removeFormat(range.index, range.length, "user");
        else {
            const [line, offset] = quill.getLine(range.index);
            // Up to, not past, the line break: Quill adds a line of its own otherwise.
            if (line) quill.removeFormat(range.index - offset, line.length() - 1, "user");
        }
    }
}

/** The block-style picker names the block the caret is in. */
function updateBlockLabel(tab) {
    const quill = tab?.quillEditor;
    const label = tab?.pane?.querySelector("[data-block-label]");
    if (!quill || !label) return;
    const range = quill.getSelection();
    if (!range) return;
    const current = quill.getFormat(range);
    const [line] = quill.getLine(range.index);
    let text = t("format.paragraph");
    if (line?.domNode?.closest?.("table")) text = t("format.tableLabel");
    else if (current.header) text = current.header <= 3 ? t(`format.heading${current.header}`) : `H${current.header}`;
    else if (current.blockquote) text = t("format.quote");
    else if (current["code-block"]) text = t("format.codeBlock");
    else if (current.list === "bullet") text = t("format.bulletList");
    else if (current.list === "ordered") text = t("format.numberedList");
    label.textContent = text;
}

function editorCommand(kind) {
    const tab = getActiveTab();
    const quill = tab?.quillEditor;
    if (quill && (kind === "undo" || kind === "redo")) { quill.history[kind](); return; }
    if (quill) {
        if (kind === "selectAll") { quill.setSelection(0, quill.getLength()); return; }
        const range = quill.getSelection(true);
        if (kind === "paste") {
            navigator.clipboard?.readText().then((text) => {
                if (!text || tab.quillEditor !== quill) return;
                quill.deleteText(range.index, range.length, "user");
                quill.insertText(range.index, text, "user");
                quill.setSelection(range.index + text.length, 0);
            }).catch((err) => console.warn("Clipboard unavailable:", err));
            return;
        }
        if (!range.length) return;
        navigator.clipboard?.writeText(quill.getText(range.index, range.length)).catch(() => {});
        if (kind === "cut") quill.deleteText(range.index, range.length, "user");
        return;
    }
    const source = tab?.pane?.querySelector("textarea.source-editor-pane");
    if (source) source.focus();
    if (kind === "paste" && source) {
        navigator.clipboard?.readText()
            .then((text) => { if (text) { source.focus(); document.execCommand("insertText", false, text); } })
            .catch((err) => console.warn("Clipboard unavailable:", err));
        return;
    }
    document.execCommand(kind);
}

function recentFolderList() {
    return (settings.recent_folders || []).map((path) => ({
        name: basename(path),
        path,
        current: Boolean(currentFolder) && normalizePath(path) === normalizePath(currentFolder),
    }));
}
async function clearRecent() {
    await adoptFolderHistory();
    settings.recent_folders = [];
    persistSettings();
    renderRecentFolders();
}

const commands = createCommands({
    t,
    activeTab: getActiveTab,
    // A command that works on the document leaves the settings page first, so
    // its effect (or its dialog) is not hidden behind it.
    beforeRun: (cmd) => { if (!cmd.staysOnSettings && settingsPage.isOpen()) settingsPage.close(); },
    fileFor,
    pathFor,
    hasFolder: () => Boolean(currentFolder),
    newFile: (dir) => createNewFile(dir),
    openFolder,
    canSave: () => { const tab = getActiveTab(); return Boolean(tab && (tab.dirty || tab.missing || tab.untitled)); },
    save: saveCurrentFile,
    saveAs: () => saveTabAs(getActiveTab()),
    canRevert: () => { const tab = getActiveTab(); return Boolean(tab?.dirty && !tab.untitled); },
    revert: () => revertTab(getActiveTab()),
    closeTab: (tab) => { const id = tab ? tab.id : activeTabId; if (id !== null) closeTab(id); },
    hasOtherTabs: (tab) => Boolean(tab) && tabs.length > 1,
    hasTabsRight: (tab) => Boolean(tab) && tabs.includes(tab) && tabs.indexOf(tab) < tabs.length - 1,
    closeOthers: closeTabsExcept,
    closeRight: closeTabsRightOf,
    closeFolder,
    openFile,
    editFile,
    renameFile: beginRename,
    duplicateFile: (target) => duplicateFile(fileFor(target)),
    copyPath,
    copyRelativePath,
    reveal: (target) => revealPath(pathFor(target)),
    revealInSidebar,
    deleteFile: (target) => deleteFromRow(fileFor(target)),
    print: printDocument,
    openSettings,
    exit: () => getCurrentWindow().close(),
    editorCommand,
    onSettings: () => settingsPage.isOpen(),
    find: (replace) => {
        if (settingsPage.isOpen()) { $("settings-find").focus(); return; }
        find.open(replace);
    },
    findStep: (delta) => find.step(delta),
    format: formatDocument,
    tabMode: () => (getActiveTab() ? tabMode(getActiveTab()) : null),
    setMode: (mode) => { const tab = getActiveTab(); if (tab) setTabMode(tab, mode); },
    toggleMode: (mode, other) => {
        const tab = getActiveTab();
        if (tab) setTabMode(tab, tabMode(tab) === mode ? other : mode);
    },
    sidebarVisible: () => !app.classList.contains("sidebar-hidden"),
    toggleSidebar,
    focusFilter,
    back: () => navHistory.back(),
    forward: () => navHistory.forward(),
    canGoBack: () => navHistory.canGoBack(),
    canGoForward: () => navHistory.canGoForward(),
    searchFiles: () => {
        if (settingsPage.isOpen()) settingsPage.close();
        showSidebar();
        switchSidebarPane("search");
        searchPane.focus();
    },
    sidebarPane: () => sidebarPane,
    toggleOutline: () => { showSidebar(); switchSidebarPane(sidebarPane === "outline" ? "files" : "outline"); },
    showOutline: () => { showSidebar(); switchSidebarPane("outline"); },
    theme: () => settings.theme,
    setTheme: (value) => { applyTheme(value); persistSettings(); settingsPage.refresh(); },
    zoom: (delta) => { if (delta === 0) setZoom(DEFAULT_ZOOM); else changeZoom(delta); },
    rescan: rescanCurrentFolder,
    collapseAll,
    fileView: () => settings.file_view,
    setFileView: (view) => { switchFileView(view); settingsPage.refresh(); },
    showAllDirs: () => settings.tree_show_all_dirs === true,
    toggleAllDirs: () => { toggleAllDirs(); settingsPage.refresh(); },
    useGitignore: () => settings.use_gitignore !== false,
    toggleGitignore: async () => { await toggleGitignore(); settingsPage.refresh(); },
    fileSort: () => settings.file_sort,
    setFileSort,
    palette: (mode) => { menuBar.close(false); popup.close(); palette.open(mode); },
    cycleTab,
    shortcutsDialog: showShortcutsDialog,
    openMarkdownGuide: () => openExternal("https://www.markdownguide.org/basic-syntax/"),
    reportIssue: () => openExternal("https://github.com/8perezm/esuyo-markdown/issues"),
    openGitHub: () => openExternal("https://github.com/8perezm/esuyo-markdown"),
    openAbout: () => { openSettings(); location.hash = "#about"; },
});

const menuContext = {
    t,
    hydrateIcons,
    recentFolders: recentFolderList,
    openFolderByPath: requestOpenFolder,
    clearRecent,
};
popup = createPopup({ ...menuContext, beforeOpen: () => menuBar.close(false) }, commands);
const menuBar = createMenuBar({ ...menuContext, beforeOpen: () => popup.close() }, commands);

const palette = createPalette({
    t,
    files: () => currentFiles,
    openPaths: () => tabs.map((tab) => tab.normalizedPath),
    commands: () => commands.forPalette(),
    runCommand: (id) => commands.run(id),
    openFile: (index) => selectFile(index),
    hydrateIcons,
});

/** Tooltips that name a command carry its shortcut from the registry. */
function applyCommandTitles() {
    document.querySelectorAll("[data-command-title]").forEach((el) => {
        const cmd = commands.get(el.dataset.commandTitle);
        const label = el.dataset.titleKey ? t(el.dataset.titleKey) : commands.label(cmd);
        el.title = cmd.shortcut ? `${label} (${cmd.shortcut})` : label;
        if (el.dataset.titleKey) el.setAttribute("aria-label", label);
    });
    document.querySelectorAll("[data-command-key]").forEach((el) => {
        el.textContent = commands.get(el.dataset.commandKey).shortcut;
    });
}

function showShortcutsDialog() {
    menuBar.close(false);
    popup.close();
    const body = $("shortcuts-dialog-body");
    body.innerHTML = "";
    for (const group of commands.table()) {
        const section = document.createElement("section");
        const h = document.createElement("h3");
        h.textContent = group.heading;
        const table = document.createElement("table");
        for (const row of group.rows) {
            if (!row.shortcut) continue;
            const tr = document.createElement("tr");
            const td1 = document.createElement("td");
            td1.textContent = row.label;
            const td2 = document.createElement("td");
            const kbd = document.createElement("kbd");
            kbd.textContent = row.shortcut;
            td2.appendChild(kbd);
            tr.append(td1, td2);
            table.appendChild(tr);
        }
        section.append(h, table);
        body.appendChild(section);
    }
    const overlay = $("shortcuts-overlay");
    overlay.classList.remove("hidden");
    rememberDialogFocus(overlay);
}

function closeShortcutsDialog() {
    const overlay = $("shortcuts-overlay");
    if (overlay.classList.contains("hidden")) return;
    overlay.classList.add("hidden");
    restoreDialogFocus(overlay);
}
$("cmd-center").addEventListener("click", () => commands.run("go.toFile"));
$("shortcuts-close").addEventListener("click", closeShortcutsDialog);
$("shortcuts-overlay").addEventListener("click", (e) => {
    if (e.target === $("shortcuts-overlay")) closeShortcutsDialog();
});

const welcomePopover = createWelcomePopover({
    settings: () => settings,
    persist: persistSettings,
    getVersion: getAppVersion,
    openExternal,
    // The review dialog URI only works where the Store app exists; fall
    // back to the localized web listing everywhere else.
    openRate: async () => {
        try { await openExternalUrl(MICROSOFT_STORE_REVIEW_URL); }
        catch (err) {
            console.warn("Failed to open the Store review dialog:", err);
            await openExternal(microsoftStoreUrl(getLocale(), navigator.language || ""));
        }
    },
    getLocale: () => getLocale(),
    canShow: () => !settingsPage.isOpen() && !modalDialogOpen(),
    trapFocus: rememberDialogFocus,
    restoreFocus: restoreDialogFocus,
});

function openSettings() {
    popup.close();
    buildLanguageSelect();
    buildFontSelect($("font-default-select"), settings.default_font);
    buildFontSelect($("font-header-select"), settings.header_font);
    buildFontSelect($("font-code-select"), settings.code_font, "monospace");
    buildShortcutsTable();
    getAppVersion().then((v) => { $("about-version").textContent = v; });
    document.body.classList.add("settings-open");
    settingsPage.open();
    updateWindowTitle();
    updateStatusBar();
}

// ── Recent folders ──────────────────────────────────────────────────────────

function basename(p) {
    if (!p) return "";
    const parts = p.split(/[/\\]/).filter(Boolean);
    return parts[parts.length - 1] || p;
}

/** The recent folders on the start page. The menus build their own. */
function renderRecentFolders() {
    startRecentList.innerHTML = "";
    const folders = settings.recent_folders || [];
    if (!folders.length) {
        const li = document.createElement("li");
        li.className = "recent-empty";
        li.textContent = t("menu.noRecentFolders");
        startRecentList.appendChild(li);
        return;
    }
    for (const folderPath of folders) {
        const li = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "start-link recent-item";
        button.title = folderPath;
        const name = document.createElement("span");
        name.className = "recent-name";
        name.textContent = basename(folderPath) || folderPath;
        const path = document.createElement("span");
        path.className = "recent-path";
        path.textContent = folderPath;
        button.append(name, path);
        button.addEventListener("click", () => requestOpenFolder(folderPath));
        li.appendChild(button);
        startRecentList.appendChild(li);
    }
}

function pushRecent(folderPath) {
    const normalized = folderPath.replace(/\\/g, "/");
    const list = (settings.recent_folders || []).filter((p) => p !== normalized);
    list.unshift(normalized);
    settings.recent_folders = list.slice(0, 10);
    persistSettings();
    renderRecentFolders();
}

// ── Errors ──────────────────────────────────────────────────────────────────

const ACCESS_DENIED = /access is denied|permission denied|PermissionDenied/i;

/** An error bar that says what failed; the raw error stays behind Details. */
function notifyFailure(titleKey, error, params = {}, actions = []) {
    const details = String(error?.message || error);
    console.error("[Esuyo Markdown]", titleKey, details);
    // Windows translates its error text, but not the error number.
    const denied = ACCESS_DENIED.test(details) ||
        (/Windows/.test(navigator.userAgent) && details.includes("(os error 5)"));
    return notify({
        kind: "error",
        title: t(titleKey, params),
        message: t(denied ? "error.accessDenied" : "notify.error.message"),
        details,
        actions,
    });
}

function notifySaveFailure(tab, error) {
    tab.saveErrorBar?.dismiss();
    tab.saveErrorBar = notifyFailure("error.save.title", error, { file: tab.fileName }, [
        { label: t("menu.file.saveAs"), onClick: () => { if (tabs.includes(tab)) saveTabAs(tab); } },
        {
            label: t("action.tryAgain"),
            kind: "primary",
            onClick: async () => {
                if (!tabs.includes(tab)) return;
                if (tab.untitled) await saveTabAs(tab);
                else if (await saveTabToDisk(tab, { explicit: true, alertOnError: true })) persistCurrentTabs();
            },
        },
    ]);
}

// ── Open / close folder ─────────────────────────────────────────────────────

async function requestOpenFolder(folderPath) {
    if (!folderPath) return;
    if (currentFolder && normalizePath(folderPath) === normalizePath(currentFolder)) return;
    const result = await resolveDirty("switch");
    if (result.action === "cancel" || result.action === "error") return;
    await openFolderByPath(folderPath);
}

async function openFolder() {
    try {
        // The backend runs the dialog: only what is chosen there can be read.
        const selected = await invoke("pick_folder", { title: t("dialog.openFolder") });
        if (!selected) return;
        await requestOpenFolder(selected);
    } catch (error) {
        showLoading(false);
        notifyFailure("error.openFolder.title", error);
    }
}

async function openFolderByPath(folderPath, silent = false) {
    try {
        closeAllMenus();
        showLoading(true);
        // Scan before touching anything: a folder that cannot be read must
        // leave the current one, and its saved tabs, exactly as they were.
        // A cached listing shows at once on a large folder; the background
        // revalidation below replaces it if the folder changed since.
        const files = await invoke("scan_md_files", { folderPath, useGitignore: settings.use_gitignore, hideHiddenFolders: settings.hide_hidden_folders !== false, preferCache: true });
        if (currentFolder) persistCurrentTabs(true);
        await adoptFolderHistory();
        for (const tab of [...tabs]) discardTab(tab);
        currentFolder = folderPath;
        navHistory.clear();
        searchPane.reset();
        treeExpanded = null;
        treeExpandedAuto = true;
        treeDirs = null;
        treeDirsFolder = null;
        treeDirsLoading = null;
        selectedDirRel = null;
        filterQuery = "";
        sidebarFilter.value = "";
        currentFiles = sortFiles(files);
        currentFileIndex = -1;
        backlinks.invalidate();
        showLoading(false);
        settings.folder_closed = false;
        if (settingsPage.isOpen()) settingsPage.close();
        pushRecent(folderPath);
        renderFileView(currentFiles);
        updateFolderSwitch();
        await restoreTabsForFolder();
        if (!getActiveTab()) showWelcomeState();
        try {
            await invoke("start_watching", { folderPath, useGitignore: settings.use_gitignore === true, hideHiddenFolders: settings.hide_hidden_folders !== false });
        } catch (error) {
            console.warn("File watching unavailable:", error);
        }
        // Check the cached listing against the folder now that watching is
        // on. The backend skips the walk when the scan above was fresh, and
        // emits folder-scan-updated only when something actually changed.
        try {
            invoke("revalidate_folder_scan", { folderPath, useGitignore: settings.use_gitignore, hideHiddenFolders: settings.hide_hidden_folders !== false })?.catch(() => {});
        } catch { /* browser preview */ }
    } catch (error) {
        showLoading(false);
        if (getActiveTab()) updateDocumentChrome();
        else showWelcomeState();
        if (silent) console.error("Failed to open folder:", error);
        else notifyFailure("error.openFolder.title", error);
    }
}

async function closeFolder() {
    const result = await resolveDirty("close");
    if (result.action === "cancel" || result.action === "error") return;
    persistCurrentTabs();
    for (const tab of [...tabs]) discardTab(tab);
    currentFiles = [];
    currentFolder = null;
    selectedDirRel = null;
    settings.folder_closed = true;
    persistSettings();
    filterQuery = "";
    sidebarFilter.value = "";
    searchPane.reset();
    navHistory.clear();
    updateFolderSwitch();
    renderFileView([]);
    showWelcomeState();
    try { await invoke("stop_watching"); } catch { /* browser preview */ }
}

function updateFolderSwitch() {
    folderSwitchName.textContent = currentFolder ? basename(currentFolder) : t("folder.open");
    currentFolderName.textContent = currentFolder ? basename(currentFolder) : "";
    currentFolderBar.classList.toggle("hidden", !currentFolder);
    folderSwitch.title = currentFolder || t("folder.switch");
}

// ── File operations ─────────────────────────────────────────────────────────

/** `scanned` ({ files, dirs }) is a listing the backend already walked to
 * check the cache; applying it needs no scan and no loading flicker. */
async function rescanCurrentFolder(scanned = null) {
    if (!currentFolder) return;
    const folder = currentFolder;
    treeDirs = null;
    treeDirsFolder = null;
    images.refresh();
    backlinks.invalidate();
    try {
        let files;
        if (scanned) {
            files = scanned.files;
        } else {
            showLoading(true);
            files = await invoke("scan_md_files", { folderPath: folder, useGitignore: settings.use_gitignore, hideHiddenFolders: settings.hide_hidden_folders !== false });
        }
        if (folder !== currentFolder) return;
        if (scanned?.dirs) {
            treeDirs = scanned.dirs;
            treeDirsFolder = folder;
        }
        currentFiles = sortFiles(files);
        const byPath = new Map(files.map((f) => [normalizePath(f.path), f]));
        for (const tab of [...tabs]) {
            const file = byPath.get(tab.normalizedPath);
            if (file) {
                tab.relativePath = file.relative_path;
                tab.fileName = basename(file.path);
                tab.missing = false;
                tab.unlisted = false;
            } else if (!tab.unlisted) {
                if (tab.dirty || tab.savePromise) tab.missing = true;
                else discardTab(tab);
            }
        }
        showLoading(false);
        renderFileView(currentFiles);
        if (sidebarPane === "search") searchPane.refresh();
        syncCurrentFileFromTab();
        renderTabBar();
        for (const tab of [...tabs]) await syncTabWithDisk(tab);
        if (getActiveTab()) await activateTab(activeTabId, { skipPersist: true });
        else if (tabs.length) await activateTab(tabs[0].id, { skipPersist: true });
        else showWelcomeState();
        persistCurrentTabs();
    } catch (error) {
        showLoading(false);
        console.error("Failed to rescan folder:", error);
    }
}

function uniqueNewFileName(dirRel) {
    const dir = normalizeRelPath(dirRel).replace(/\/$/, "");
    let n = 1;
    let name = "Untitled.md";
    const exists = (candidate) => currentFiles.some((f) => normalizeRelPath(f.relative_path).toLowerCase() === (dir ? `${dir}/${candidate}` : candidate).toLowerCase());
    while (exists(name)) {
        n += 1;
        name = `Untitled ${n}.md`;
    }
    return name;
}

/** With no folder open there is nowhere to write yet: Save asks where. */
async function createUntitledTab() {
    untitledCount += 1;
    const name = untitledCount === 1 ? "Untitled.md" : `Untitled ${untitledCount}.md`;
    const tab = createTab({ path: `untitled:${untitledCount}/${name}`, relative_path: name });
    tab.untitled = true;
    tab.unlisted = true;
    tab.content = "";
    await activateTab(tab.id);
    await setTabMode(tab, "edit");
}

/** `dirRel` defaults to the selected folder. */
async function createNewFile(dirRel) {
    if (settingsPage.isOpen()) settingsPage.close();
    if (!currentFolder) return createUntitledTab();
    const dir = normalizeRelPath(dirRel ?? selectedDir()).replace(/\/$/, "");
    const name = uniqueNewFileName(dir);
    const path = `${currentFolder}${dir ? "/" + dir : ""}/${name}`;
    try {
        await invoke("write_file", { filePath: path, content: `# ${name.replace(/\.(md|markdown)$/i, "")}\n\n` });
        if (treeExpanded) {
            let acc = "";
            for (const seg of dir.split("/").filter(Boolean)) {
                acc = acc ? `${acc}/${seg}` : seg;
                treeExpanded.add(acc);
            }
        }
        treeDirs = null;
        treeDirsFolder = null;
        await rescanCurrentFolder();
        const file = currentFiles.find((f) => normalizePath(f.path) === normalizePath(path));
        if (!file) return;
        const row = showFileRow(file);
        if (row) {
            startInlineRename(row, file, async (renamedPath) => {
                const index = currentFiles.findIndex((f) => normalizePath(f.path) === normalizePath(renamedPath));
                if (index < 0) return;
                await openTabForIndex(index);
                await setTabMode(getTabByPath(currentFiles[index].path), "edit");
            });
        }
    } catch (error) {
        notifyFailure("error.create.title", error);
    }
}

function parentDir(p) {
    const normalized = normalizePath(p);
    const i = normalized.lastIndexOf("/");
    if (i < 0) return "";
    return i === 0 ? "/" : normalized.slice(0, i);
}

async function renameFile(file, newName) {
    const clean = newName.trim();
    if (!clean || /[\\/:*?"<>|]/.test(clean) || !/\.(md|markdown)$/i.test(clean) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(clean)) {
        notify({ kind: "error", title: t("notify.renameInvalid.title"), message: t("notify.renameInvalid.message") });
        return false;
    }
    // Paths from scan_md_files use backslashes below the root on Windows.
    // Normalize before stripping the file name so the parent is correct.
    const to = `${parentDir(file.path)}/${clean}`;
    // Accepting the name unchanged is not a rename.
    if (normalizePath(file.path) === to) return file.path;
    if (currentFiles.some((f) => normalizePath(f.path) === normalizePath(to))) {
        notify({ kind: "error", title: t("notify.renameExists.title") });
        return false;
    }
    try {
        await waitForSave(getTabByPath(file.path));
        await invoke("rename_file", { from: file.path, to });
        navHistory.rename(normalizePath(file.path), normalizePath(to));
        const tab = getTabByPath(file.path);
        if (tab) {
            // The rescan reports any unanswered change again, under the new name.
            diskGuard.reset(tab);
            tab.path = to;
            tab.normalizedPath = normalizePath(to);
            tab.fileName = clean;
            const relDir = normalizeRelPath(file.relative_path).replace(/\/?[^/]+$/, "");
            tab.relativePath = relDir ? `${relDir}/${clean}` : clean;
        }
        await updateLinks(normalizePath(file.path), to);
        await rescanCurrentFolder();
        return to;
    } catch (error) {
        notifyFailure("error.rename.title", error, { file: basename(file.path) });
        return false;
    }
}

/** After a rename: points the folder's links at the new name, and says which changed. */
async function updateLinks(oldPath, newPath) {
    const folder = normalizePath(currentFolder);
    const changed = [];
    const skipped = [];
    for (const file of currentFiles) {
        let path = normalizePath(file.path);
        let label = normalizeRelPath(file.relative_path);
        if (path === oldPath) {
            path = newPath;
            label = label.replace(/[^/]*$/, () => basename(newPath));
        }
        let text;
        try { text = await invoke("read_file", { filePath: path }); } catch { continue; }
        const updated = retarget(text, path, folder, oldPath, newPath);
        if (updated === text) continue;
        const write = async () => {
            try {
                await invoke("write_file", { filePath: path, content: updated });
                return true;
            } catch (error) {
                console.warn("Could not update links:", error);
                return false;
            }
        };
        const tab = getTabByPath(path);
        await waitForSave(tab);
        // Unsaved edits are never written over. The tab is reloaded by the rescan.
        const held = tab && (tab.dirty || tab.missing || tab.conflict);
        const written = !held && await (tab ? runExclusiveSave(tab, write) : write());
        (written ? changed : skipped).push(label);
    }
    const names = (list) => list.slice(0, 5).join(", ") + (list.length > 5 ? ", …" : "");
    if (changed.length) notify({ kind: "success", title: t("notify.linksUpdated"), message: names(changed), timeout: 8000 });
    if (skipped.length) notify({ kind: "info", title: t("notify.linksSkipped"), message: names(skipped), timeout: 0 });
}

// ── Linked from ─────────────────────────────────────────────────────────────

const backlinks = createBacklinks({ read: (path) => invoke("read_file", { filePath: path }) });
// Shown again at once while the folder is read anew, so the list does not blink.
let lastBacklinks = { target: null, paths: [] };

function forgetBacklinks() {
    backlinks.invalidate();
    if (sidebarPane === "outline") refreshOutlineSoon();
}

/** Below the outline: the files of the folder that link to this one. */
function appendBacklinks(tab) {
    if (!currentFolder || tab.untitled || tab.unlisted) return;
    const section = document.createElement("div");
    section.className = "backlinks";
    outlineList.appendChild(section);
    const target = tab.normalizedPath;
    const show = (paths) => {
        const title = document.createElement("p");
        title.className = "backlinks-title";
        title.textContent = t("links.linkedFrom");
        const items = paths.map((path) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "outline-item backlink";
            const file = currentFiles.find((f) => normalizePath(f.path) === path);
            button.textContent = normalizeRelPath(file?.relative_path ?? path);
            button.addEventListener("click", () => {
                const index = currentFiles.findIndex((f) => normalizePath(f.path) === path);
                if (index >= 0) selectFile(index);
            });
            return button;
        });
        if (!items.length) {
            const none = document.createElement("p");
            none.className = "backlinks-none";
            none.textContent = t("links.none");
            items.push(none);
        }
        section.replaceChildren(title, ...items);
    };
    if (lastBacklinks.target === target) show(lastBacklinks.paths);
    backlinks.find(currentFiles.map((f) => normalizePath(f.path)), target, normalizePath(currentFolder)).then((paths) => {
        lastBacklinks = { target, paths };
        if (section.isConnected) show(paths);
    });
}

async function duplicateFile(file) {
    if (!file) return;
    try {
        const newPath = await invoke("duplicate_file", { path: file.path });
        await rescanCurrentFolder();
        const copy = currentFiles.find((f) => normalizePath(f.path) === normalizePath(newPath));
        if (copy) {
            const row = showFileRow(copy);
            if (row) startInlineRename(row, copy);
        }
    } catch (error) {
        notifyFailure("error.duplicate.title", error, { file: basename(file.path) });
    }
}

async function revealPath(path) {
    if (!path) return;
    try { await invoke("reveal_in_explorer", { path }); }
    catch (error) { notifyFailure("error.reveal.title", error); }
}

async function copyText(text, title) {
    try {
        await navigator.clipboard.writeText(text);
        if (title) notify({ kind: "success", title, timeout: 2500 });
    } catch (err) {
        console.warn("Clipboard unavailable:", err);
    }
}

let trashRestorePromise = null;
function canRestoreFromTrash() {
    trashRestorePromise ||= invoke("trash_restore_supported").catch(() => false);
    return trashRestorePromise;
}

/** Moves a file to the Recycle Bin. Resolves to false if nothing was deleted. */
async function deleteFile(file) {
    if (!file) return false;
    const path = file.path;
    const name = basename(file.relative_path);
    const tab = getTabByPath(path);
    const undoable = await canRestoreFromTrash();
    // Ask first when unsaved edits would be lost, or when there is no Undo.
    if (tab?.dirty || !undoable) {
        const answer = await showDiscardDialog({ fileName: name }, {
            titleKey: "dialog.recycle.title",
            messageKey: tab?.dirty ? "dialog.discard.message" : "dialog.recycle.message",
            confirmKey: "dialog.recycle.confirm",
            keepKey: "action.cancel",
        });
        if (answer !== "discard") return false;
    }
    try {
        // A write still under way would bring the file back.
        await waitForSave(tab);
        await invoke("delete_file", { filePath: path });
        currentFiles = currentFiles.filter((f) => normalizePath(f.path) !== normalizePath(path));
        if (tab) discardTab(tab);
        renderFileView(filteredFiles());
        if (getActiveTab()) await activateTab(activeTabId, { skipPersist: true });
        else if (tabs.length) await activateTab(tabs[0].id, { skipPersist: true });
        else if (currentFiles.length && currentFileIndex >= 0) await selectFile(Math.min(currentFileIndex, currentFiles.length - 1));
        else showWelcomeState();
        persistCurrentTabs();
        notify({
            kind: "success",
            title: t("notify.delete.title"),
            message: t("notify.delete.message", { file: name }),
            timeout: 8000,
            actions: !undoable ? [] : [{
                label: t("action.undo"),
                kind: "primary",
                onClick: async () => {
                    try {
                        await invoke("restore_from_trash", { originalPath: path });
                        await rescanCurrentFolder();
                    } catch (error) {
                        notify({
                            kind: "error",
                            title: t("notify.restoreFailed.title"),
                            message: t("notify.restoreFailed.message"),
                            details: String(error?.message || error),
                        });
                    }
                },
            }],
        });
        return true;
    } catch (error) {
        notifyFailure("error.delete.title", error, { file: name });
        return false;
    }
}

/** Deleting the focused row moves focus to its neighbour. */
async function deleteFromRow(file) {
    if (!file) return;
    const [list, selector] = settings.file_view === "tree" ? [fileTree, ".tree-row"] : [fileList, ".file-item"];
    const visible = () => Array.from(list.querySelectorAll(selector)).filter((r) => r.getClientRects().length > 0);
    const row = findFileRow(file);
    const index = row && row === document.activeElement ? visible().indexOf(row) : -1;
    if (!(await deleteFile(file)) || index < 0) return;
    const left = visible();
    const next = left[Math.min(index, left.length - 1)];
    if (!next) return;
    if (settings.file_view === "tree") updateTreeRoving(next);
    else updateFlatRoving(next);
    next.focus();
}

function startInlineRename(row, file, onCommit = null) {
    const label = row.querySelector(".tree-label") || row.querySelector(".file-label");
    if (!label) return;
    const input = document.createElement("input");
    input.className = label.className.includes("tree-label") ? "tree-label rename-row-input" : "file-label rename-row-input";
    input.type = "text";
    input.value = basename(file.path);
    label.replaceWith(input);
    input.focus();
    const dot = input.value.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
    let done = false;
    // After Enter or Escape the keyboard goes back to the row; a blur means the
    // user has already moved somewhere else.
    const refocus = (path) => {
        const target = currentFiles.find((f) => normalizePath(f.path) === normalizePath(path));
        const next = target && findFileRow(target);
        if (!next) return;
        if (settings.file_view === "tree") updateTreeRoving(next);
        else updateFlatRoving(next);
        next.focus();
    };
    const finish = async (commit, byKey = false) => {
        if (done) return;
        done = true;
        const value = input.value;
        if (!commit || !value.trim()) {
            renderFileView(filteredFiles());
            if (byKey) refocus(file.path);
            return;
        }
        const renamedPath = await renameFile(file, value);
        if (renamedPath && onCommit) onCommit(renamedPath, value.trim());
        else if (byKey) refocus(renamedPath || file.path);
    };
    input.addEventListener("keydown", (e) => {
        // The shortcuts that work in every text field still reach the app.
        if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); finish(true, true); }
        else if (e.key === "Escape") { e.preventDefault(); finish(false, true); }
    });
    input.addEventListener("blur", () => finish(false), { once: true });
}

// ── Sidebar rendering ───────────────────────────────────────────────────────

const FILE_ICON_SVG = `
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
      <polyline points="14 2 14 8 20 8"/>
      <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/>
  </svg>`;
const FOLDER_ICON_SVG = `
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
      <path d="M2 4.5V12A1.5 1.5 0 003.5 13.5h9A1.5 1.5 0 0014 12V5.5A1.5 1.5 0 0012.5 4H8.707l-1-1H3.5A1.5 1.5 0 002 4.5z"/>
  </svg>`;
const CHEVRON_SVG = `
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"/>
  </svg>`;

function normalizeRelPath(p) { return (p || "").replace(/\\/g, "/"); }
function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}
function highlightHtml(text, query) {
    if (!query) return escapeHtml(text);
    const i = text.toLowerCase().indexOf(query.toLowerCase());
    if (i < 0) return escapeHtml(text);
    return `${escapeHtml(text.slice(0, i))}<mark>${escapeHtml(text.slice(i, i + query.length))}</mark>${escapeHtml(text.slice(i + query.length))}`;
}
/** A file name for the sidebar, with the Markdown extension dimmed. */
function fileLabelHtml(name) {
    return highlightHtml(name, filterQuery).replace(/.(?:md|markdown)$/i, '<span class="ext">$&</span>');
}
function filteredFiles() {
    if (!filterQuery) return currentFiles;
    const q = filterQuery.toLowerCase();
    return currentFiles.filter((f) => normalizeRelPath(f.relative_path).toLowerCase().includes(q));
}

function renderSearch() {
    for (const el of [fileList, fileTree, emptyState, outlineList]) el.classList.add("hidden");
    searchPaneEl.classList.remove("hidden");
}

function renderOutline() {
    searchPaneEl.classList.add("hidden");
    fileList.classList.add("hidden");
    fileTree.classList.add("hidden");
    emptyState.classList.add("hidden");
    outlineList.classList.remove("hidden");
    buildOutline();
}

function refreshOutlineSoon() {
    clearTimeout(outlineRefreshTimer);
    outlineRefreshTimer = setTimeout(buildOutline, 250);
}

function renderFileView(files) {
    if (sidebarPane === "outline") return renderOutline();
    if (sidebarPane === "search") return renderSearch();
    searchPaneEl.classList.add("hidden");
    // Always render the filtered set. Callers pass currentFiles; filtering here
    // keeps every render path (search, rescan, view switch) consistent while
    // row data-index values still refer to positions in the unfiltered list.
    files = filteredFiles();
    fileList.innerHTML = "";
    fileTree.innerHTML = "";
    outlineList.classList.add("hidden");
    if (files.length === 0) {
        emptyState.innerHTML = filterQuery
            ? `<p>${t("empty.noFilesFound")}</p>`
            : `<p>${t("empty.noFolderSelected")}</p><p class="hint">${t("empty.noFolderHint")}</p>`;
        emptyState.classList.remove("hidden");
        fileList.classList.add("hidden");
        fileTree.classList.add("hidden");
        return;
    }
    emptyState.classList.add("hidden");
    if (settings.file_view === "tree") {
        fileList.classList.add("hidden");
        fileTree.classList.remove("hidden");
        renderFileTree(files);
        maybeLoadTreeDirs();
        updateTreeRoving();
    } else {
        fileTree.classList.add("hidden");
        fileList.classList.remove("hidden");
        renderFlatFileList(files);
    }
}

function renderFlatFileList(files) {
    // One lookup per file, not one search of the whole list per row: on a
    // folder with thousands of files the per-row indexOf made rendering
    // quadratic and froze the sidebar.
    const indexByFile = new Map(currentFiles.map((file, index) => [file, index]));
    const fragment = document.createDocumentFragment();
    files.forEach((file, position) => {
        const index = indexByFile.get(file);
        const li = document.createElement("li");
        li.className = "file-item";
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(index === currentFileIndex));
        li.tabIndex = position === 0 ? 0 : -1;
        li.dataset.index = index;
        const dirParts = normalizeRelPath(file.relative_path).split("/");
        const fileName = dirParts.pop();
        const dirPath = dirParts.join("/");
        li.innerHTML = `
            <span class="file-icon">${FILE_ICON_SVG}</span>
            <span class="file-label">${fileLabelHtml(fileName)}</span>
            ${dirPath ? `<span class="file-path-hint">${highlightHtml(dirPath, filterQuery)}</span>` : ""}
        `;
        li.addEventListener("click", () => {
            selectFile(indexByFile.get(file));
        });
        li.addEventListener("contextmenu", (e) => openContextMenu("file", e, li, { file }));
        fragment.appendChild(li);
    });
    fileList.appendChild(fragment);
    updateFlatRoving();
}

function updateFlatRoving(preferred = null) {
    const rows = Array.from(fileList.querySelectorAll(".file-item"));
    if (!rows.length) return;
    const target = preferred && rows.includes(preferred) ? preferred
        : rows.find((r) => r.classList.contains("active")) || rows[0];
    rows.forEach((r) => { r.tabIndex = r === target ? 0 : -1; });
}
fileList.addEventListener("keydown", (e) => {
    const row = e.target.closest(".file-item");
    if (!row || row !== e.target) return;
    const rows = Array.from(fileList.querySelectorAll(".file-item"));
    const index = rows.indexOf(row);
    const focus = (r) => {
        rows.forEach((x) => { x.tabIndex = -1; });
        if (r) { r.tabIndex = 0; r.focus(); }
    };
    if (e.key === "ArrowDown") { e.preventDefault(); focus(rows[Math.min(rows.length - 1, index + 1)]); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focus(rows[Math.max(0, index - 1)]); }
    else if (e.key === "Home") { e.preventDefault(); focus(rows[0]); }
    else if (e.key === "End") { e.preventDefault(); focus(rows[rows.length - 1]); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectFile(Number(row.dataset.index)); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const letter = e.key.toLowerCase();
        const start = index + 1;
        const next = [...rows.slice(start), ...rows.slice(0, start)].find((r) =>
            (r.querySelector(".file-label")?.textContent || "").toLowerCase().startsWith(letter));
        if (next) { e.preventDefault(); focus(next); }
    }
});

async function loadTreeDirs() {
    if (!currentFolder) return [];
    try {
        treeDirs = await invoke("scan_dirs", { folderPath: currentFolder, useGitignore: settings.use_gitignore, hideHiddenFolders: settings.hide_hidden_folders !== false, preferCache: true });
    } catch (err) {
        console.warn("Failed to scan directories:", err);
        treeDirs = [];
    }
    treeDirsFolder = currentFolder;
    return treeDirs;
}
function maybeLoadTreeDirs() {
    if (settings.file_view !== "tree" || !settings.tree_show_all_dirs || !currentFolder) return;
    if (treeDirs && treeDirsFolder === currentFolder) return;
    if (treeDirsLoading === currentFolder) return;
    treeDirsLoading = currentFolder;
    const folderAtRequest = currentFolder;
    loadTreeDirs().then(() => {
        treeDirsLoading = null;
        if (settings.file_view !== "tree" || currentFolder !== folderAtRequest) return;
        if (treeExpandedAuto && treeExpanded) treeDirs.forEach((d) => treeExpanded.add(normalizeRelPath(d)));
        renderFileView(currentFiles);
    });
}
function buildTree(files, dirs) {
    const makeNode = (name, path) => ({ name, path, dirs: new Map(), files: [] });
    const root = makeNode("", "");
    const getDir = (rel) => {
        if (!rel) return root;
        let node = root;
        let acc = "";
        for (const part of rel.split("/").filter(Boolean)) {
            acc = acc ? `${acc}/${part}` : part;
            if (!node.dirs.has(part)) node.dirs.set(part, makeNode(part, acc));
            node = node.dirs.get(part);
        }
        return node;
    };
    dirs.forEach((d) => getDir(normalizeRelPath(d)));
    const indexByFile = new Map(currentFiles.map((file, index) => [file, index]));
    files.forEach((file) => {
        const parts = normalizeRelPath(file.relative_path).split("/");
        const name = parts.pop();
        getDir(parts.join("/")).files.push({ index: indexByFile.get(file), name, file });
    });
    return root;
}
function collectDirPaths(node) {
    const paths = [];
    const stack = [...node.dirs.values()];
    while (stack.length) {
        const dir = stack.pop();
        paths.push(dir.path);
        stack.push(...dir.dirs.values());
    }
    return paths;
}
function renderFileTree(files) {
    const dirs = settings.tree_show_all_dirs && treeDirs && treeDirsFolder === currentFolder ? treeDirs : [];
    const root = buildTree(files, dirs);
    if (treeExpanded === null) treeExpanded = new Set(collectDirPaths(root));
    const fragment = document.createDocumentFragment();
    appendTreeNodes(root, fragment, 0);
    fileTree.appendChild(fragment);
}
function appendTreeNodes(node, parent, depth) {
    const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    dirs.forEach((dir) => parent.appendChild(createDirRow(dir, depth)));
    node.files.forEach((file) => parent.appendChild(createFileRow(file, depth)));
}
function createDirRow(dir, depth) {
    const li = document.createElement("li");
    const row = document.createElement("div");
    const expanded = treeExpanded.has(dir.path);
    row.className = `tree-row tree-dir${expanded ? "" : " collapsed"}`;
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-expanded", String(expanded));
    row.tabIndex = -1;
    row.dataset.dir = dir.path;
    row.title = dir.path;
    row.style.paddingLeft = `${10 + depth * 14}px`;
    row.innerHTML = `
        <span class="tree-chevron">${CHEVRON_SVG}</span>
        <span class="tree-icon">${FOLDER_ICON_SVG}</span>
        <span class="tree-label">${escapeHtml(dir.name)}</span>
    `;
    const children = document.createElement("ul");
    children.setAttribute("role", "group");
    children.className = `tree-children${expanded ? "" : " hidden"}`;
    appendTreeNodes(dir, children, depth + 1);
    row.addEventListener("click", () => setDirExpanded(dir.path, !treeExpanded.has(dir.path)));
    row.addEventListener("contextmenu", (e) => openContextMenu("dir", e, row, { dir: dir.path }));
    li.appendChild(row);
    li.appendChild(children);
    return li;
}
function createFileRow(file, depth) {
    const li = document.createElement("li");
    const row = document.createElement("div");
    row.className = "tree-row tree-file";
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-selected", String(file.index === currentFileIndex));
    row.tabIndex = -1;
    row.dataset.index = String(file.index);
    row.title = normalizeRelPath(file.file.relative_path);
    row.style.paddingLeft = `${24 + depth * 14}px`;
    const dirtyTab = getTabByPath(file.file.path);
    row.innerHTML = `
        <span class="tree-icon">${FILE_ICON_SVG}</span>
        <span class="tree-label">${fileLabelHtml(file.name)}</span>
        ${dirtyTab && dirtyTab.dirty ? '<span class="dirty-dot" aria-hidden="true"></span>' : ""}
    `;
    if (file.index === currentFileIndex) row.classList.add("active");
    row.addEventListener("click", () => selectFile(file.index));
    row.addEventListener("contextmenu", (e) => openContextMenu("file", e, row, { file: file.file }));
    li.appendChild(row);
    return li;
}
function setDirExpanded(path, expanded) {
    treeExpandedAuto = false;
    if (expanded) treeExpanded.add(path);
    else treeExpanded.delete(path);
    for (const row of fileTree.querySelectorAll(".tree-dir")) {
        if (row.dataset.dir !== path) continue;
        row.classList.toggle("collapsed", !expanded);
        row.setAttribute("aria-expanded", String(expanded));
        const children = row.nextElementSibling;
        if (children && children.classList.contains("tree-children")) children.classList.toggle("hidden", !expanded);
    }
    updateTreeRoving();
}
function revealTreeFile(index) {
    const file = currentFiles[index];
    if (!file || settings.file_view !== "tree") return;
    const parts = normalizeRelPath(file.relative_path).split("/");
    parts.pop();
    let rel = "";
    for (const part of parts) {
        rel = rel ? `${rel}/${part}` : part;
        setDirExpanded(rel, true);
    }
}
function findFileRow(file) {
    const index = currentFiles.indexOf(file);
    if (settings.file_view === "tree") return fileTree.querySelector(`.tree-file[data-index="${index}"]`);
    return fileList.querySelector(`.file-item[data-index="${index}"]`);
}
function updateActiveFile(index) {
    document.querySelectorAll(".file-item.active, .tree-file.active").forEach((el) => {
        el.classList.remove("active");
        el.setAttribute("aria-selected", "false");
    });
    let item = null;
    if (settings.file_view === "tree") item = fileTree.querySelector(`.tree-file[data-index="${index}"]`);
    else item = fileList.querySelector(`.file-item[data-index="${index}"]`);
    if (item) {
        item.classList.add("active");
        item.setAttribute("aria-selected", "true");
        item.scrollIntoView({ block: "nearest" });
        if (settings.file_view === "tree") updateTreeRoving(item);
        else updateFlatRoving(item);
    }
}
function updateTreeRoving(preferred = null) {
    const rows = Array.from(fileTree.querySelectorAll(".tree-row")).filter((r) => r.getClientRects().length > 0);
    if (!rows.length) return;
    const target = preferred && rows.includes(preferred) ? preferred : rows.find((r) => r.classList.contains("active")) || rows[0];
    rows.forEach((r) => { r.tabIndex = r === target ? 0 : -1; });
}

// ── View controls ───────────────────────────────────────────────────────────

function switchFileView(view) {
    if (settings.file_view === view) return;
    settings.file_view = view;
    persistSettings();
    renderFileView(currentFiles);
    if (currentFileIndex >= 0) {
        updateActiveFile(currentFileIndex);
        if (view === "tree") revealTreeFile(currentFileIndex);
    }
}
function toggleAllDirs() {
    settings.tree_show_all_dirs = !settings.tree_show_all_dirs;
    treeDirs = null;
    treeDirsFolder = null;
    renderFileView(currentFiles);
    persistSettings();
}
async function restartWatching() {
    if (!currentFolder) return;
    try { await invoke("start_watching", { folderPath: currentFolder, useGitignore: settings.use_gitignore === true, hideHiddenFolders: settings.hide_hidden_folders !== false }); }
    catch (error) { console.warn("Failed to restart file watching:", error); }
}
async function toggleGitignore() {
    settings.use_gitignore = settings.use_gitignore === false;
    persistSettings();
    await rescanCurrentFolder();
    await restartWatching();
}
/** The scan lists by path; "Date modified" puts the newest first. */
function sortFiles(files) {
    const byPath = (a, b) => normalizeRelPath(a.relative_path).toLowerCase()
        .localeCompare(normalizeRelPath(b.relative_path).toLowerCase());
    if (settings.file_sort !== "modified") return [...files].sort(byPath);
    return [...files].sort((a, b) => (b.modified || 0) - (a.modified || 0) || byPath(a, b));
}
function setFileSort(sort) {
    if (settings.file_sort === sort) return;
    settings.file_sort = sort;
    persistSettings();
    currentFiles = sortFiles(currentFiles);
    currentFileIndex = getTabIndexInFiles(getActiveTab());
    renderFileView(currentFiles);
    updateActiveFile(currentFileIndex);
}
function collapseAll() {
    treeExpanded = new Set();
    treeExpandedAuto = false;
    renderFileView(currentFiles);
}
sbTabFiles.addEventListener("click", () => switchSidebarPane("files"));
sbTabOutline.addEventListener("click", () => switchSidebarPane("outline"));
sbTabSearch.addEventListener("click", () => { switchSidebarPane("search"); searchPane.focus(); });
function switchSidebarPane(pane) {
    sidebarPane = pane;
    sbTabFiles.setAttribute("aria-selected", String(pane === "files"));
    sbTabOutline.setAttribute("aria-selected", String(pane === "outline"));
    sbTabSearch.setAttribute("aria-selected", String(pane === "search"));
    $("filter-wrap").style.display = pane === "files" ? "" : "none";
    renderFileView(currentFiles);
    // Files may have changed since the results were listed.
    if (pane === "search") searchPane.refresh();
}
function showSidebar() {
    if (app.classList.contains("sidebar-hidden")) toggleSidebar();
}
function focusFilter() {
    if (settingsPage.isOpen()) settingsPage.close();
    showSidebar();
    switchSidebarPane("files");
    sidebarFilter.focus();
    sidebarFilter.select();
}
function clearFilter() {
    filterQuery = "";
    sidebarFilter.value = "";
    renderFileView(currentFiles);
}
/** Makes sure a file has a visible row in the sidebar, and returns it. */
function showFileRow(file) {
    showSidebar();
    if (sidebarPane !== "files") switchSidebarPane("files");
    if (filterQuery && !filteredFiles().includes(file)) clearFilter();
    if (settings.file_view === "tree") revealTreeFile(currentFiles.indexOf(file));
    const row = findFileRow(file);
    row?.scrollIntoView({ block: "nearest" });
    return row;
}
function revealInSidebar(target) {
    const file = fileFor(target);
    if (!file) return;
    const row = showFileRow(file);
    if (!row) return;
    if (settings.file_view === "tree") updateTreeRoving(row);
    else updateFlatRoving(row);
    row.focus();
}
/** Breadcrumb folders: show that folder, expanded, in the tree. */
function showFolderInSidebar(dir) {
    showSidebar();
    if (sidebarPane !== "files") switchSidebarPane("files");
    if (filterQuery) clearFilter();
    if (settings.file_view !== "tree") switchFileView("tree");
    let rel = "";
    for (const part of dir.split("/").filter(Boolean)) {
        rel = rel ? `${rel}/${part}` : part;
        setDirExpanded(rel, true);
    }
    const row = dir
        ? Array.from(fileTree.querySelectorAll(".tree-dir")).find((r) => r.dataset.dir === dir)
        : fileTree.querySelector(".tree-row");
    if (!row) return;
    updateTreeRoving(row);
    row.focus();
    row.scrollIntoView({ block: "nearest" });
}
sidebarFilter.addEventListener("input", () => {
    filterQuery = sidebarFilter.value.trim();
    renderFileView(currentFiles);
});
sidebarFilter.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sidebarFilter.value) {
        e.preventDefault();
        clearFilter();
    }
});
collapseAllBtn.addEventListener("click", collapseAll);

// ── What a command acts on ──────────────────────────────────────────────────

function parentRel(relativePath) {
    return normalizeRelPath(relativePath).split("/").slice(0, -1).join("/");
}
/** The listed file named by a target, or the active document's file. */
function fileFor(target) {
    if (target?.dir !== undefined) return null;
    const tab = target?.file ? null : target?.tab || getActiveTab();
    if (!target?.file && (!tab || tab.untitled)) return null;
    const path = target?.file ? normalizePath(target.file.path) : tab.normalizedPath;
    return currentFiles.find((f) => normalizePath(f.path) === path) || null;
}
function pathFor(target) {
    if (target?.file) return target.file.path;
    if (target?.dir !== undefined) {
        if (!currentFolder) return null;
        return target.dir ? `${currentFolder}/${normalizeRelPath(target.dir)}` : currentFolder;
    }
    const tab = target?.tab || getActiveTab();
    return tab && !tab.untitled ? tab.path : null;
}
/** The focused file or folder row, or tab, if any. */
function targetFromFocus() {
    const el = document.activeElement;
    const row = el?.closest?.("#file-tree .tree-row, #file-list .file-item");
    if (row && row === el) {
        if (row.classList.contains("tree-dir")) return { dir: row.dataset.dir };
        const file = currentFiles[Number(row.dataset.index)];
        return file ? { file } : undefined;
    }
    const tabEl = el?.closest?.("#tab-bar .tab-item");
    const tab = tabEl ? getTabById(Number(tabEl.dataset.tabId)) : null;
    return tab ? { tab } : undefined;
}
/** Where "New file" creates: the selected folder, else the open file's. */
function selectedDir() {
    if (selectedDirRel !== null) return selectedDirRel;
    const file = fileFor();
    return file ? parentRel(file.relative_path) : "";
}
for (const list of [fileList, fileTree]) {
    list.addEventListener("focusin", (e) => {
        const row = e.target.closest(".tree-row, .file-item");
        if (!row) return;
        if (row.classList.contains("tree-dir")) { selectedDirRel = row.dataset.dir; return; }
        const file = currentFiles[Number(row.dataset.index)];
        selectedDirRel = file ? parentRel(file.relative_path) : null;
    });
}

async function editFile(target) {
    const file = fileFor(target);
    if (!file) return;
    await selectFile(currentFiles.indexOf(file));
    const tab = getTabByPath(file.path);
    if (tab) await setTabMode(tab, "edit");
}
function openFile(target) {
    const file = fileFor(target);
    if (file) selectFile(currentFiles.indexOf(file));
}
function beginRename(target) {
    const file = fileFor(target);
    if (!file) return;
    const row = showFileRow(file);
    if (row) startInlineRename(row, file);
}
function copyPath(target) {
    let path = pathFor(target);
    if (!path) return;
    // Windows paths mix separators here; hand out the native form.
    if (/^[a-z]:|^\\\\/i.test(path)) path = path.replace(/\//g, "\\");
    copyText(path, t("notify.copied.title"));
}
function copyRelativePath(target) {
    const file = fileFor(target);
    if (file) copyText(normalizeRelPath(file.relative_path), t("notify.copied.title"));
}

// ── Search results and files opened from the file manager ───────────────────

async function openSearchHit(path, hit, query) {
    const index = currentFiles.findIndex((f) => normalizePath(f.path) === normalizePath(path));
    if (index < 0) return;
    // Moving within a document is also somewhere to come back from.
    if (getActiveTab()?.normalizedPath === normalizePath(path)) navHistory.record(currentPlace());
    await selectFile(index);
    if (getActiveTab()?.normalizedPath === normalizePath(path)) find.show(query, hit.ordinal);
}

/** Files the operating system asked for. The backend allows each one by itself. */
async function takeLaunchFiles() {
    try { return (await invoke("take_launch_files")) || []; }
    catch (error) { console.warn("Could not read the files to open:", error); return []; }
}

/** Opens a file that need not belong to the open folder. */
async function openSingleFile(path) {
    if (settingsPage.isOpen()) settingsPage.close();
    const normalized = normalizePath(path);
    const index = currentFiles.findIndex((f) => normalizePath(f.path) === normalized);
    if (index >= 0) return selectFile(index);
    let tab = getTabByPath(path);
    const isNew = !tab;
    if (isNew) {
        tab = createTab({ path, relative_path: normalized });
        tab.unlisted = true;
    }
    await activateTab(tab.id);
    if (isNew && settings.open_in_mode === "edit") await setTabMode(tab, "edit");
}

// ── Back and Forward ────────────────────────────────────────────────────────

function placeOf(tab) {
    if (!tab || tab.untitled) return null;
    const scroll = tab.isEditMode ? tab.editorScrollRatio : tab.savedScrollRatio;
    return { path: tab.normalizedPath, scroll, loose: tab.unlisted };
}

function currentPlace() {
    const tab = getActiveTab();
    if (!tab || tab.untitled) return null;
    const scroll = tab.isEditMode ? captureEditorScrollRatio(tab) : captureRenderedScrollRatio();
    return { path: tab.normalizedPath, scroll, loose: tab.unlisted };
}

/** Shows a remembered place. False when its document is gone. */
async function goToPlace(place) {
    const index = currentFiles.findIndex((f) => normalizePath(f.path) === place.path);
    let tab = getTabByPath(place.path);
    if (!tab && index < 0 && !place.loose) return false;
    if (settingsPage.isOpen()) settingsPage.close();
    if (tab?.isEditMode) tab.editorScrollRatio = place.scroll;
    else if (tab) tab.savedScrollRatio = place.scroll;
    if (tab) await activateTab(tab.id);
    else if (index >= 0) await selectFile(index);
    else await openSingleFile(place.path);
    tab = getActiveTab();
    if (tab?.normalizedPath !== place.path) return false;
    if (tab.isEditMode) {
        const box = tab.isSourceMode ? tab.pane?.querySelector("textarea.source-editor-pane") : editorScroller(tab);
        if (box) box.scrollTop = place.scroll * (box.scrollHeight - box.clientHeight);
    } else {
        renderedContent.scrollTop = 0;
        restoreRenderedScrollPosition(place.scroll);
    }
    return true;
}

const navHistory = createNavHistory({
    current: currentPlace,
    go: goToPlace,
    changed: () => {
        $("nav-back").disabled = !navHistory.canGoBack();
        $("nav-forward").disabled = !navHistory.canGoForward();
    },
});
$("nav-back").addEventListener("click", () => commands.run("go.back"));
$("nav-forward").addEventListener("click", () => commands.run("go.forward"));
// The side buttons of a mouse. Unhandled, they would move the web view itself.
for (const name of ["mousedown", "mouseup"]) {
    window.addEventListener(name, (e) => {
        if (e.button !== 3 && e.button !== 4) return;
        e.preventDefault();
        if (name === "mouseup" && !modalDialogOpen()) commands.run(e.button === 3 ? "go.back" : "go.forward");
    });
}

// ── Pictures ────────────────────────────────────────────────────────────────

/** Where a document's relative links start from. */
function documentContext(tab) {
    if (!tab || tab.untitled) return null;
    const inFolder = currentFiles.some((f) => normalizePath(f.path) === tab.normalizedPath);
    return { path: tab.path, folder: inFolder ? currentFolder : null };
}

/** Saves pictures beside the document, calling `insert` with each link. */
async function addPictures(tab, files, insert) {
    const pictures = [...files].filter((file) => ADDABLE[file.type]);
    if (!pictures.length) return;
    if (tab.untitled) {
        notify({ kind: "info", title: t("notify.saveBeforePicture"), timeout: 6000 });
        return;
    }
    for (const file of pictures) {
        try {
            insert(await images.add(file, tab.path, tab.fileName));
        } catch (error) {
            notifyFailure("error.addPicture.title", error);
            return;
        }
    }
}

function addPicturesToEditor(tab, range, files) {
    const quill = tab.quillEditor;
    let index = range.index;
    let replace = range.length;
    addPictures(tab, files, (link) => {
        if (tab.quillEditor !== quill) return;
        index = Math.min(index, quill.getLength() - 1);
        if (replace) quill.deleteText(index, replace, "user");
        replace = 0;
        quill.insertEmbed(index, "image", link, "user");
        index += 1;
        quill.setSelection(index, 0, "silent");
    });
}

/** After Save As: brings the pictures along, so the new file shows them. */
async function copyPictures(from, to, markdown) {
    const doc = new DOMParser().parseFromString(marked.parse(markdown), "text/html");
    const sources = [...doc.querySelectorAll("img[src]")].map((img) => img.getAttribute("src"));
    const { copy, lost } = picturesToCopy(sources, from, to, currentFolder);
    let failed = lost;
    try {
        if (copy.length) failed += (await invoke("copy_images", { from, to, pictures: copy })).length;
    } catch (error) {
        console.warn("Could not copy pictures:", error);
        failed += copy.length;
    }
    if (failed) notify({ kind: "info", title: t("notify.picturesNotCopied"), timeout: 8000 });
}

// A file dropped anywhere else would replace the app with that file.
for (const name of ["dragover", "drop"]) {
    window.addEventListener(name, (e) => {
        if (!e.dataTransfer?.types.includes("Files")) return;
        if (e.target.closest?.(".ql-editor, textarea.source-editor-pane")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "none";
    });
}

// ── Print ───────────────────────────────────────────────────────────────────

async function printDocument() {
    const tab = getActiveTab();
    if (!tab) return;
    let root = $("print-root");
    if (!root) {
        root = document.createElement("div");
        root.id = "print-root";
        root.className = "markdown-body";
        document.body.appendChild(root);
    }
    // Paper is white whatever the app theme is.
    const { content, ready } = renderDocumentHtml(getTabMarkdown(tab), tab, "light");
    root.replaceChildren(content);
    applyDirections(root);
    await ready;
    window.print();
}
// Paper is white whatever the app theme is.
window.addEventListener("beforeprint", () => document.documentElement.setAttribute("data-theme", "light"));
window.addEventListener("afterprint", () => applyTheme(settings.theme));

// ── Folder context menus ────────────────────────────────────────────────────

fileTree.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".tree-dir") || e.target.closest(".tree-file")) return;
    openContextMenu("dir", e, currentFolderBar, { dir: "" });
});
currentFolderBar.addEventListener("contextmenu", (e) => openContextMenu("dir", e, currentFolderBar, { dir: "" }));

async function closeTabList(closing, fallback = null) {
    if (!closing.length) return false;
    const result = await resolveDirty("close", closing);
    if (result.action !== "save" && result.action !== "discard" && result.action !== "none") return false;
    for (const tab of closing) {
        if (tabs.includes(tab)) discardTab(tab);
    }
    if (!getActiveTab() && fallback) await activateTab(fallback.id, { skipPersist: true });
    renderTabBar();
    updateDocumentChrome();
    updateStatusBar();
    persistCurrentTabs();
    return true;
}
function closeTabsExcept(keep) {
    return closeTabList(tabs.filter((t) => t.id !== keep.id), keep);
}
function closeTabsRightOf(tab) {
    return closeTabList(tabs.slice(tabs.indexOf(tab) + 1), tab);
}

// ── Tree keyboard support ───────────────────────────────────────────────────

fileTree.addEventListener("keydown", (e) => {
    const row = e.target.closest(".tree-row");
    if (!row || row !== e.target || e.altKey) return;
    const rows = Array.from(fileTree.querySelectorAll(".tree-row")).filter((r) => r.getClientRects().length > 0);
    const index = rows.indexOf(row);
    const focus = (r) => {
        rows.forEach((x) => { x.tabIndex = -1; });
        if (r) { r.tabIndex = 0; r.focus(); }
    };
    if (e.key === "ArrowDown") { e.preventDefault(); focus(rows[Math.min(rows.length - 1, index + 1)]); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focus(rows[Math.max(0, index - 1)]); }
    else if (e.key === "Home" && !e.ctrlKey) { e.preventDefault(); focus(rows[0]); }
    else if (e.key === "End" && !e.ctrlKey) { e.preventDefault(); focus(rows[rows.length - 1]); }
    else if (logicalKey(e.key) === "ArrowRight") {
        e.preventDefault();
        if (!row.classList.contains("tree-dir")) return;
        if (row.classList.contains("collapsed")) setDirExpanded(row.dataset.dir, true);
        else focus(row.nextElementSibling?.querySelector(".tree-row") || row);
    } else if (logicalKey(e.key) === "ArrowLeft") {
        e.preventDefault();
        if (row.classList.contains("tree-dir") && !row.classList.contains("collapsed")) setDirExpanded(row.dataset.dir, false);
        else {
            const parent = row.closest("ul")?.parentElement?.querySelector(":scope > .tree-row");
            if (parent) focus(parent);
        }
    } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (row.classList.contains("tree-file")) selectFile(Number(row.dataset.index));
        else setDirExpanded(row.dataset.dir, row.classList.contains("collapsed"));
    } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const letter = e.key.toLowerCase();
        const start = index + 1;
        const next = [...rows.slice(start), ...rows.slice(0, start)].find((r) => (r.querySelector(".tree-label")?.textContent || "").toLowerCase().startsWith(letter));
        if (next) { e.preventDefault(); focus(next); }
    }
});

// ── File selection and rendering ────────────────────────────────────────────

async function selectFile(index) {
    if (settingsPage.isOpen()) settingsPage.close();
    await openTabForIndex(index);
}

/** A document as it is shown in Read mode and on paper. */
function renderDocumentHtml(markdown, tab, theme = document.documentElement.getAttribute("data-theme")) {
    // A template's content is inert, so nothing loads before it is ready.
    const template = document.createElement("template");
    template.innerHTML = sanitizeHtml(marked.parse(markdown || ""));
    decorateCallouts(template.content, t);
    // Tables whose columns cannot fit the reading width scroll inside this
    // wrapper instead of squishing (or being clipped by the viewer's hidden
    // horizontal overflow). Same markup for print; the print stylesheet
    // turns the wrapper's overflow off.
    template.content.querySelectorAll("table").forEach((table) => {
        const wrap = document.createElement("div");
        wrap.className = "md-table-wrap";
        table.before(wrap);
        wrap.append(table);
    });
    const ready = Promise.all([
        images.fill(template.content, documentContext(tab)),
        renderMath(template.content).catch((error) => console.warn("Could not draw math:", error)),
        renderDiagrams(template.content, theme, t),
    ]);
    return { content: template.content, ready };
}

/** Follows a link to a heading in the document being read. */
function goToAnchor(fragment) {
    let id = fragment;
    try { id = decodeURIComponent(fragment); } catch { /* keep as written */ }
    const quoted = CSS.escape(id);
    const target = id && renderedContentInner.querySelector(`[id="${quoted}"], a[name="${quoted}"]`);
    if (id && !target) return;
    navHistory.record(currentPlace());
    if (target) target.scrollIntoView({ block: "start" });
    else renderedContent.scrollTop = 0;
}

function renderMarkdown(markdown) {
    const { content, ready } = renderDocumentHtml(markdown, getActiveTab());
    renderGeneration += 1;
    contentReady = ready;
    renderedContentInner.replaceChildren(content);
    applyDirections(renderedContentInner);
    markdownViewer.classList.remove("hidden");
    renderedContentInner.querySelectorAll("a[href]").forEach((link) => {
        link.addEventListener("click", (e) => {
            const href = link.getAttribute("href");
            if (!href) return;
            if (href.startsWith("#")) {
                e.preventDefault();
                goToAnchor(href.slice(1));
                return;
            }
            if (/^(https?|mailto|tel):/i.test(href) || href.startsWith("//")) {
                e.preventDefault();
                openExternalUrl(href.startsWith("//") ? `https:${href}` : href).catch((err) => console.warn("Failed to open external link:", err));
                return;
            }
            if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
            e.preventDefault();
            const currentFile = currentFiles[currentFileIndex];
            if (!currentFile) {
                openBeside(href);
                return;
            }
            const targetPath = resolveRelativeMarkdownLink(href, currentFile.relative_path);
            const targetIndex = currentFiles.findIndex((f) => normalizeRelPath(f.relative_path) === targetPath);
            if (targetIndex >= 0) selectFile(targetIndex);
            else console.warn(`Link target is not in the open folder: ${href} -> ${targetPath}`);
        });
    });
    buildOutline();
}

/** A link in a file opened without its folder, to a file beside it. */
async function openBeside(href) {
    const tab = getActiveTab();
    if (!tab || tab.untitled) return;
    const path = resolveRelativePath(href, tab.path, null);
    if (!path || !/\.(md|markdown)$/i.test(path)) return;
    try {
        // A link to nothing, or out of reach, should say so and open no tab.
        if (!getTabByPath(path)) await invoke("read_file", { filePath: path });
        await openSingleFile(path);
    } catch (error) {
        notifyFailure("error.openFile.title", error, { file: basename(path) });
    }
}

function resolveRelativeMarkdownLink(href, fromRelativePath) {
    let target = normalizeRelPath(href.split(/[?#]/)[0]);
    try { target = decodeURIComponent(target); } catch { /* keep raw */ }
    if (!target) return "";
    const currentDir = normalizeRelPath(fromRelativePath).split("/").slice(0, -1).join("/");
    const baseDir = target.startsWith("/") ? "" : currentDir;
    const segments = [];
    for (const part of (baseDir ? baseDir + "/" + target : target).split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") {
            if (segments.length === 0) return "";
            segments.pop();
            continue;
        }
        segments.push(part);
    }
    return segments.join("/");
}

// ── Outline ─────────────────────────────────────────────────────────────────

function headingText(el) { return (el.textContent || "").trim(); }

/** Headings of a Markdown source, with their line numbers. */
function sourceHeadings(markdown) {
    const found = [];
    let fence = null;
    const lines = markdown.split(/\r?\n/);
    lines.forEach((line, i) => {
        // A "#" inside a fenced code block is not a heading.
        const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
        if (fenceMatch) {
            const marker = fenceMatch[1][0];
            if (!fence) fence = marker;
            else if (marker === fence) fence = null;
            return;
        }
        if (fence) return;
        const m = line.match(/^(#{1,6})\s+(.+)$/);
        if (m) { found.push({ line: i, text: m[2].replace(/[*_`]/g, ""), level: m[1].length }); return; }
        // Setext: a line of = or - under a paragraph line.
        const under = line.match(/^(=+|-+)\s*$/);
        const above = lines[i - 1]?.trim();
        if (under && above && !/^([#>|*+-]|\d+\.)/.test(above) && !(under[1][0] === "-" && lines[i - 2]?.trim() === "---")) {
            found.push({ line: i - 1, text: above.replace(/[*_`]/g, ""), level: under[1][0] === "=" ? 1 : 2 });
        }
    });
    return found;
}

/** Where each of the given lines starts in a textarea, wrapping included. */
function textareaLineTops(box, lineNumbers) {
    const mirror = document.createElement("div");
    mirror.className = "find-mirror";
    const style = getComputedStyle(box);
    for (const name of ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "tabSize", "whiteSpace", "wordBreak", "overflowWrap", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"]) {
        mirror.style[name] = style[name];
    }
    mirror.style.width = `${box.clientWidth}px`;
    const lines = box.value.split("\n");
    const marks = new Map();
    lines.forEach((line, i) => {
        if (lineNumbers.includes(i)) {
            const mark = document.createElement("span");
            marks.set(i, mark);
            mirror.appendChild(mark);
        }
        mirror.appendChild(document.createTextNode(`${line}\n`));
    });
    box.parentElement.appendChild(mirror);
    const tops = lineNumbers.map((i) => marks.get(i)?.offsetTop ?? 0);
    mirror.remove();
    return tops;
}

/** Highlights the heading of the section at the top of the view. */
function updateOutlineCurrent() {
    outlineSpyFrame = 0;
    if (!outlineSpy?.scroller.isConnected) return;
    const { scroller, offsets, items } = outlineSpy;
    const limit = scroller.scrollTop + Math.min(80, scroller.clientHeight * 0.3);
    const positions = offsets();
    let current = 0;
    positions.forEach((top, i) => { if (top <= limit) current = i; });
    // A last section too short to reach the top is current at the very end.
    if (scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
        current = positions.length - 1;
    }
    items.forEach((el, i) => {
        el.classList.toggle("current", i === current);
        if (i === current) el.setAttribute("aria-current", "location");
        else el.removeAttribute("aria-current");
    });
}

$("content").addEventListener("scroll", (e) => {
    if (e.target === outlineSpy?.scroller && !outlineSpyFrame) outlineSpyFrame = requestAnimationFrame(updateOutlineCurrent);
}, true);

function buildOutline() {
    outlineSpy = null;
    outlineList.innerHTML = "";
    const tab = getActiveTab();
    if (!tab || sidebarPane !== "outline") return;
    const mode = tabMode(tab);
    let headings = [];
    let scroller = null;
    let offsets = null;
    if (mode === "source") {
        const box = tab.pane?.querySelector("textarea.source-editor-pane");
        if (!box) return;
        const found = sourceHeadings(box.value);
        let tops = null;
        let measuredWidth = 0;
        scroller = box;
        offsets = () => {
            if (!tops || measuredWidth !== box.clientWidth) {
                measuredWidth = box.clientWidth;
                tops = textareaLineTops(box, found.map((h) => h.line));
            }
            return tops;
        };
        headings = found.map((h, i) => ({
            ...h,
            scroll: () => {
                const start = box.value.split("\n").slice(0, h.line).reduce((n, line) => n + line.length + 1, 0);
                box.focus();
                box.setSelectionRange(start, start);
                box.scrollTop = offsets()[i];
                updateCursorPos(tab);
            },
        }));
    } else {
        scroller = mode === "read" ? renderedContent : editorScroller(tab);
        if (!scroller) return;
        const elements = Array.from((mode === "read" ? renderedContentInner : scroller).querySelectorAll("h1,h2,h3,h4,h5,h6"))
            .filter((el) => headingText(el));
        headings = elements.map((el) => ({
            text: headingText(el), level: Number(el.tagName[1]),
            scroll: () => el.scrollIntoView({ block: "start" }),
        }));
        offsets = () => elements.map((el) => el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop);
    }
    if (!headings.length) {
        const p = document.createElement("p");
        p.className = "outline-empty";
        p.textContent = t("outline.empty");
        outlineList.appendChild(p);
        appendBacklinks(tab);
        return;
    }
    const items = headings.map((h) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `outline-item l${h.level}`;
        btn.textContent = h.text;
        btn.addEventListener("click", h.scroll);
        outlineList.appendChild(btn);
        return btn;
    });
    appendBacklinks(tab);
    outlineSpy = { scroller, offsets, items };
    updateOutlineCurrent();
}

// ── Loading ─────────────────────────────────────────────────────────────────

function showLoading(visible) {
    if (visible) {
        welcome.classList.add("hidden");
        markdownViewer.classList.add("hidden");
        loadingIndicator.classList.remove("hidden");
    } else {
        loadingIndicator.classList.add("hidden");
    }
}

// ── Scroll helpers ──────────────────────────────────────────────────────────

function captureEditorScrollRatio(tab = getActiveTab()) {
    if (!tab || !tab.pane) return 0;
    if (tab.isSourceMode) {
        const textarea = tab.pane.querySelector("textarea.source-editor-pane");
        if (!textarea || textarea.scrollHeight <= textarea.clientHeight) return 0;
        return textarea.scrollTop / (textarea.scrollHeight - textarea.clientHeight);
    }
    const scroller = editorScroller(tab);
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight) return 0;
    return scroller.scrollTop / (scroller.scrollHeight - scroller.clientHeight);
}
/** In Edit mode the container scrolls; the editor grows to fit its text. */
function editorScroller(tab) { return tab?.pane?.querySelector(".ql-container") || null; }
function restoreRenderedScrollPosition(ratio) {
    if (ratio <= 0) return;
    const apply = () => {
        const maxScroll = renderedContent.scrollHeight - renderedContent.clientHeight;
        if (maxScroll > 0) renderedContent.scrollTop = ratio * maxScroll;
    };
    apply();
    // Pictures change the height when they arrive; unless the reader has
    // scrolled since, find the place again.
    const generation = renderGeneration;
    const expected = renderedContent.scrollTop;
    contentReady?.then(() => {
        if (generation === renderGeneration && Math.abs(renderedContent.scrollTop - expected) < 2) apply();
    });
}

// ── Saving from commands ────────────────────────────────────────────────────

async function saveCurrentFile() {
    const tab = getActiveTab();
    if (!tab) return;
    if (tab.untitled) { await saveTabAs(tab); return; }
    // Writing an untouched file could only reformat it.
    if (!tab.dirty && !tab.missing) return;
    const ok = await saveTabToDisk(tab, { explicit: true, alertOnError: true });
    if (!ok) return;
    persistCurrentTabs();
    updateDocumentChrome();
}

/** Resolves to true when saved, false when it failed, null when cancelled. */
async function saveTabAs(tab) {
    if (!tab) return null;
    try {
        await waitForSave(tab);
        const path = await invoke("pick_save_file", {
            defaultPath: tab.untitled && currentFolder ? `${currentFolder}/${tab.fileName}` : tab.untitled ? tab.fileName : tab.path,
        });
        if (!path || !tabs.includes(tab)) return null;
        const normalized = normalizePath(path);
        // Saving over its own file is an ordinary save, with the same checks.
        if (!tab.untitled && normalized === tab.normalizedPath) {
            return (await saveTabToDisk(tab, { explicit: true, alertOnError: true })) ? true : null;
        }
        // Writing over a file that is open with unsaved edits loses them.
        const other = tabs.find((x) => x !== tab && x.normalizedPath === normalized);
        if (other?.dirty && (await showDiscardDialog(other)) !== "discard") return null;
        while (tab.savePromise) await tab.savePromise;
        cancelAutoSave(tab);
        const from = tab.untitled ? null : tab.path;
        let written = "";
        const saved = await runExclusiveSave(tab, async () => {
            try {
                const revision = tab.revision;
                const markdown = getTabMarkdown(tab);
                written = markdown;
                await invoke("write_file", { filePath: path, content: markdown });
                if (other && tabs.includes(other)) discardTab(other);
                const root = currentFolder ? normalizePath(currentFolder).replace(/\/$/, "") : null;
                const insideRoot = Boolean(root) && normalized.startsWith(`${root}/`);
                tab.path = path;
                tab.normalizedPath = normalized;
                tab.fileName = basename(path);
                tab.relativePath = insideRoot ? normalized.slice(root.length + 1)
                    : root ? t("viewer.outsideFolder", { file: tab.fileName }) : tab.fileName;
                tab.untitled = false;
                // Until the rescan lists it; it may be outside the folder.
                tab.unlisted = true;
                markTabSaved(tab, markdown, revision);
                return true;
            } catch (error) {
                lastSaveFailed = true;
                notifySaveFailure(tab, error);
                return false;
            }
        });
        if (!saved) return false;
        if (from) await copyPictures(from, path, written);
        // Lists the new file. The original is still on disk and stays listed.
        await rescanCurrentFolder();
        updateDocumentChrome();
        persistCurrentTabs();
        return true;
    } catch (error) {
        notifySaveFailure(tab, error);
        return false;
    }
}

newFileBtn.addEventListener("click", () => createNewFile());
welcome.addEventListener("click", (e) => {
    const button = e.target.closest("[data-run]");
    if (button) commands.run(button.dataset.run);
});

// ── Mode switch, formatting bar ─────────────────────────────────────────────

modeSwitch.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    await setTabMode(getActiveTab(), btn.dataset.mode);
});
modeSwitch.addEventListener("keydown", async (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    const buttons = Array.from(modeSwitch.querySelectorAll("button[data-mode]"));
    const index = buttons.indexOf(btn);
    let next = null;
    const key = logicalKey(e.key);
    if (key === "ArrowRight" || key === "ArrowDown") next = buttons[(index + 1) % buttons.length];
    else if (key === "ArrowLeft" || key === "ArrowUp") next = buttons[(index - 1 + buttons.length) % buttons.length];
    else if (e.key === "Home") next = buttons[0];
    else if (e.key === "End") next = buttons[buttons.length - 1];
    if (!next) return;
    e.preventDefault();
    next.focus();
    await setTabMode(getActiveTab(), next.dataset.mode);
    // Entering Edit places the caret in the editor; arrowing along the switch
    // must keep focus on the switch.
    next.focus();
});

function closeBlockMenus() {
    document.querySelectorAll("[data-block-menu]").forEach((menu) => menu.classList.add("hidden"));
    document.querySelectorAll("[data-block-toggle]").forEach((btn) => btn.setAttribute("aria-expanded", "false"));
}

document.addEventListener("click", (e) => {
    const toggle = e.target.closest("[data-block-toggle]");
    if (toggle) {
        const menu = toggle.parentElement.querySelector("[data-block-menu]");
        const wasHidden = menu.classList.contains("hidden");
        closeBlockMenus();
        popup.close();
        if (wasHidden) {
            menu.classList.remove("hidden");
            toggle.setAttribute("aria-expanded", "true");
            // detail is 0 when the button was activated from the keyboard.
            if (e.detail === 0) menu.querySelector("[data-block-format]")?.focus();
        }
        return;
    }
    const format = e.target.closest("[data-block-format]");
    if (format) {
        closeBlockMenus();
        setBlockFormat(format.dataset.blockFormat);
        return;
    }
    const action = e.target.closest("[data-format-action]");
    if (action) {
        editorCommand(action.dataset.formatAction);
        return;
    }
    if (!e.target.closest(".block-select")) closeBlockMenus();
});

// Arrow keys, Home, End and Esc in the block-style menu.
editorContainer.addEventListener("keydown", (e) => {
    const toggle = e.target.closest?.("[data-block-toggle]");
    if (toggle) {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
            toggle.parentElement.querySelector("[data-block-format]")?.focus();
        } else if (e.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
            e.preventDefault();
            closeBlockMenus();
        }
        return;
    }
    const menu = e.target.closest?.("[data-block-menu]");
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll("[data-block-format]"));
    const index = items.indexOf(e.target);
    let next = null;
    if (e.key === "ArrowDown") next = items[(index + 1) % items.length];
    else if (e.key === "ArrowUp") next = items[(index - 1 + items.length) % items.length];
    else if (e.key === "Home") next = items[0];
    else if (e.key === "End") next = items[items.length - 1];
    else if (e.key === "Escape") {
        e.preventDefault();
        closeBlockMenus();
        menu.parentElement.querySelector("[data-block-toggle]")?.focus();
        return;
    }
    if (next) { e.preventDefault(); next.focus(); }
});

// ── Dirty dialog buttons ────────────────────────────────────────────────────

dirtySaveBtn.addEventListener("click", () => finishDirtyDialog("save"));
dirtyDiscardBtn.addEventListener("click", () => finishDirtyDialog("discard"));
dirtyCancelBtn.addEventListener("click", () => finishDirtyDialog("cancel"));
dirtyOverlay.addEventListener("keydown", (e) => { if (e.key === "Escape") finishDirtyDialog("cancel"); });
discardKeepBtn.addEventListener("click", () => finishDiscardDialog("keep"));
discardConfirmBtn.addEventListener("click", () => finishDiscardDialog("discard"));
discardOverlay.addEventListener("click", (e) => { if (e.target === discardOverlay) finishDiscardDialog("keep"); });
discardOverlay.addEventListener("keydown", (e) => { if (e.key === "Escape") finishDiscardDialog("keep"); });

// ── Auto-save ───────────────────────────────────────────────────────────────

const AUTO_SAVE_INTERVAL_MS = 60 * 1000;
const AUTO_SAVE_DELAY_MS = 1500;

function scheduleAutoSave(tab) {
    if (!settings.auto_save || settings.auto_save_mode !== "after_delay" || !tab?.dirty || tab.untitled) return;
    cancelAutoSave(tab);
    autoSaveTimers.set(tab.id, setTimeout(async () => {
        autoSaveTimers.delete(tab.id);
        if (!tab.dirty || !tabs.includes(tab)) return;
        // Reschedule instead of giving up: a dialog must not permanently stop
        // auto-save for this tab.
        if (modalDialogOpen() || tab.saving) {
            scheduleAutoSave(tab);
            return;
        }
        // An unanswered external change makes this show the bar, not write.
        await saveTabToDisk(tab);
    }, AUTO_SAVE_DELAY_MS));
}

async function autoSaveDirtyTabs() {
    if (!settings.auto_save || settings.auto_save_mode !== "interval" || modalDialogOpen()) return;
    for (const tab of [...tabs]) {
        if (!tab.dirty || tab.saving || tab.untitled) continue;
        await saveTabToDisk(tab);
    }
}
setInterval(autoSaveDirtyTabs, AUTO_SAVE_INTERVAL_MS);

// ── File watching ───────────────────────────────────────────────────────────

let folderRescanTimer = null;
let pendingFolderRescan = false;
/** A background cache check that arrived while a dialog was open. */
let pendingScanUpdate = null;

const diskGuard = createDiskGuard({
    invoke,
    notify,
    t,
    getMarkdown: getTabMarkdown,
    onRaise: (tab) => {
        cancelAutoSave(tab);
        if (diskGuard.isMissing(tab.conflict.version)) {
            tab.missing = true;
            renderTabBar();
            updateDocumentChrome();
        }
        updateStatusBar();
    },
    onReload: reloadAfterConflict,
    // "Keep mine": the next save may replace the version that was reported.
    onKeep: (tab) => { scheduleAutoSave(tab); updateStatusBar(); },
});

function sameRoot(folder) {
    return Boolean(currentFolder) && Boolean(folder) && normalizePath(folder) === normalizePath(currentFolder);
}

function scheduleFolderRescan() {
    clearTimeout(folderRescanTimer);
    folderRescanTimer = setTimeout(async () => {
        folderRescanTimer = null;
        if (anyDialogOpen() || !currentFolder) { pendingFolderRescan = true; return; }
        await rescanCurrentFolder();
    }, 200);
}

async function reloadAfterConflict(tab, conflict) {
    if (!tabs.includes(tab)) return;
    if (tab.dirty && (await showDiscardDialog(tab)) !== "discard") {
        // Still unanswered: keep asking.
        if (tabs.includes(tab)) diskGuard.raise(tab, conflict);
        return;
    }
    await waitForSave(tab);
    if (!tabs.includes(tab)) return;
    if (diskGuard.isMissing(await diskGuard.read(tab.path))) {
        // There is nothing to load: reloading a removed file closes its tab.
        tab.dirty = false;
        await closeTab(tab.id);
    } else {
        await reloadTabFromFile(tab, true);
    }
}

async function reloadTabFromFile(tab, force = false) {
    if (!tab || (!force && (tab.dirty || tab.saving))) return;
    try {
        const saved = await invoke("read_file", { filePath: tab.path });
        if (!tabs.includes(tab) || (!force && (tab.dirty || tab.saving))) return;
        cancelAutoSave(tab);
        diskGuard.reset(tab);
        forgetLosses(tab);
        const mode = tabMode(tab);
        // Reopening the editor must not pull focus away from what has it.
        const focused = document.activeElement;
        const keepFocus = focused && focused !== document.body && !tab.pane?.contains(focused);
        destroyTabEditor(tab);
        tab.isEditMode = false;
        tab.isSourceMode = false;
        tab.pane = null;
        tab.quillEditor = null;
        tab.quillMarkdown = null;
        tab.content = saved;
        tab.draftMarkdown = null;
        tab.rawMarkdownContent = "";
        tab.dirty = false;
        tab.missing = false;
        if (getActiveTab() === tab) {
            renderedContent.style.display = "block";
            editorContainer.classList.add("hidden");
            editorContainer.style.display = "none";
            if (mode === "read") renderMarkdown(saved);
            else await setTabMode(tab, mode);
        }
        if (keepFocus && focused.isConnected) focused.focus();
        renderTabBar();
        updateDocumentChrome();
        updateStatusBar();
    } catch (error) {
        console.error("Failed to reload file:", error);
    }
}

/**
 * Brings a tab up to date with its file: a clean tab follows the file, a tab
 * with unsaved edits asks what to do. Safe to call while a dialog is open.
 */
async function syncTabWithDisk(tab) {
    await waitForSave(tab);
    if (!tabs.includes(tab) || tab.content === null || tab.untitled) return;
    const baseline = tab.content;
    const wasDirty = tab.dirty;
    const conflict = wasDirty ? await diskGuard.findConflict(tab) : null;
    const version = wasDirty ? undefined : await diskGuard.read(tab.path);
    if (!tabs.includes(tab)) return;
    // Saved or edited while reading: what was read may already be out of date.
    if (tab.savePromise || tab.content !== baseline || tab.dirty !== wasDirty) return syncTabWithDisk(tab);
    if (wasDirty) {
        if (conflict) diskGuard.raise(tab, conflict);
    } else if (diskGuard.isMissing(version)) {
        await closeTab(tab.id);
    } else if (typeof version === "string" && version !== baseline) {
        await reloadTabFromFile(tab);
    }
}

async function onExternalFileEvent(payload) {
    if (!sameRoot(payload.folder)) return;
    forgetBacklinks();
    const tab = getTabByPath(payload.path);
    if (tab) await syncTabWithDisk(tab);
}

async function initFileWatching() {
    try {
        await listen("folder-changed", ({ payload }) => {
            if (!sameRoot(payload.folder)) return;
            scheduleFolderRescan();
        });
        // The background check of the cached scan found changes: the payload
        // already holds the fresh listing, so apply it without rescanning.
        await listen("folder-scan-updated", ({ payload }) => {
            if (!sameRoot(payload.folder) || !Array.isArray(payload.files)) return;
            if (anyDialogOpen()) {
                pendingScanUpdate = payload;
                pendingFolderRescan = true;
                return;
            }
            void rescanCurrentFolder(payload);
        });
        await listen("file-changed", ({ payload }) => onExternalFileEvent(payload));
        await listen("file-removed", ({ payload }) => onExternalFileEvent(payload));
    } catch (error) {
        console.warn("File watching unavailable (browser preview?):", error);
    }
}

// ── Status bar ──────────────────────────────────────────────────────────────

const WORDS_PER_MINUTE = 200;

function currentSaveState() {
    const tab = getActiveTab();
    if (!tab) return null;
    if (tab.saving) return { state: "saving", text: t("status.saving") };
    if (lastSaveFailed) return { state: "failed", text: t("status.saveFailed") };
    if (tab.dirty) return { state: "dirty", text: t("status.unsaved") };
    return { state: "saved", text: t("status.saved") };
}

function updateCursorPos(tab) {
    const box = tabMode(tab) === "source" ? tab.pane?.querySelector("textarea.source-editor-pane") : null;
    cursorPos.hidden = !box;
    if (!box) return;
    const before = box.value.slice(0, box.selectionStart);
    const line = before.split("\n").length;
    const col = before.length - before.lastIndexOf("\n");
    cursorPos.textContent = t("status.lineCol", { line, col });
}

function updateStatusBar() {
    const tab = getActiveTab();
    const info = currentSaveState();
    saveStateEl.hidden = !info;
    if (info) {
        saveStateEl.className = `status-item save-state ${info.state}`;
        saveStateText.textContent = info.text;
        saveStateEl.title = info.text;
    }
    autosaveBtn.textContent = t(settings.auto_save ? "status.autoSaveOn" : "status.autoSaveOff");
    autosaveBtn.title = t(settings.auto_save ? "status.autoSaveOnHint" : "status.autoSaveOffHint");
    $("start-tip-autosave").hidden = !settings.auto_save;

    statusDoc.hidden = !tab;
    if (tab) {
        const md = getTabMarkdown(tab);
        const words = md.trim() ? md.trim().split(/\s+/).length : 0;
        const number = (n) => n.toLocaleString(document.documentElement.lang || undefined);
        wordCount.textContent = t("status.words", { count: number(words) });
        readingTime.hidden = words === 0;
        readingTime.textContent = t("status.readingTime", { minutes: number(Math.max(1, Math.round(words / WORDS_PER_MINUTE))) });
        lineEndings.textContent = (tab.content || md).includes("\r\n") ? "CRLF" : "LF";
        updateCursorPos(tab);
    }
    maybeFlushRescan();
}

function maybeFlushRescan() {
    if (!pendingFolderRescan || anyDialogOpen() || !currentFolder) return;
    pendingFolderRescan = false;
    const scanned = pendingScanUpdate;
    pendingScanUpdate = null;
    if (scanned && sameRoot(scanned.folder)) void rescanCurrentFolder(scanned);
    else scheduleFolderRescan();
}

saveStateEl.addEventListener("click", async () => {
    if (lastSaveFailed) {
        lastSaveFailed = false;
        await saveCurrentFile();
    }
});
autosaveBtn.addEventListener("click", () => {
    settings.auto_save = !settings.auto_save;
    if (!settings.auto_save) {
        for (const [id, timer] of autoSaveTimers) { clearTimeout(timer); autoSaveTimers.delete(id); }
    } else tabs.forEach(scheduleAutoSave);
    updateStatusBar();
    settingsPage.refresh();
    persistSettings();
});

// Ln/Col follows the caret in Source mode.
for (const type of ["keyup", "click", "select"]) {
    editorContainer.addEventListener(type, (e) => {
        const tab = getActiveTab();
        if (tab && e.target.matches?.("textarea.source-editor-pane")) updateCursorPos(tab);
    });
}

// ── Find and keyboard ───────────────────────────────────────────────────────

find = createFind({
    t,
    activeTab: getActiveTab,
    tabMode,
    readRoot: renderedContentInner,
    readScroller: renderedContent,
    Delta: Quill.import("delta"),
    startEditing: () => setTabMode(getActiveTab(), "edit"),
});

searchPane = createSearchPane({
    invoke,
    t,
    folder: () => currentFolder,
    useGitignore: () => settings.use_gitignore !== false,
    hideHiddenFolders: () => settings.hide_hidden_folders !== false,
    highlight: highlightHtml,
    open: openSearchHit,
});

// Folders are watched; a single file is not, so look again on coming back.
window.addEventListener("focus", async () => {
    // A picture may have been changed in another program.
    images.refresh();
    for (const tab of tabs.filter((x) => x.unlisted && !x.untitled)) await syncTabWithDisk(tab);
});

function cycleTab(delta) {
    if (tabs.length < 2) return;
    const index = tabs.findIndex((t) => t.id === activeTabId);
    activateTab(tabs[(index + delta + tabs.length) % tabs.length].id);
}

createKeyboard({
    commands,
    menuBar,
    popup,
    palette,
    find,
    modalDialogOpen,
    // The other dialogs answer Escape themselves. The welcome popover is
    // not one of them: it closes only from its buttons.
    escapeDialog: closeShortcutsDialog,
    settingsEscape: () => settingsPage.handleEscape(),
    targetFromFocus,
    // Quill binds Ctrl+K to "insert link" when text is selected.
    linkKeyTaken: () => {
        const focused = document.activeElement;
        if (focused?.closest(".ql-tooltip")) return true;
        return Boolean(focused?.closest(".ql-editor") && getActiveTab()?.quillEditor?.getSelection()?.length);
    },
});

titleBar = createTitleBar({ t, getWindow: getCurrentWindow, invoke, listen, icon });

// ── Close handler ───────────────────────────────────────────────────────────

async function setupWindowCloseHandler() {
    try {
        const appWindow = getCurrentWindow();
        await appWindow.onCloseRequested(async (event) => {
            if (closeDialogOpen) { event.preventDefault(); return; }
            // The shortcut list and the welcome popover hold nothing; any
            // other dialog is a question that has to be answered first.
            closeShortcutsDialog();
            welcomePopover.close();
            if (modalDialogOpen()) { event.preventDefault(); return; }
            const dirty = tabs.filter((t) => t.dirty);
            if (dirty.length === 0) { await flushSettings(); return; }
            event.preventDefault();
            closeDialogOpen = true;
            try {
                const result = await resolveDirty("quit");
                if (result.action === "cancel" || result.action === "error") return;
                await flushSettings();
                await appWindow.destroy();
            } catch (error) {
                console.error("Failed during application close:", error);
            } finally {
                closeDialogOpen = false;
            }
        });
    } catch (error) {
        console.warn("Window close handler unavailable (browser preview?):", error);
    }
}

// ── Init ────────────────────────────────────────────────────────────────────

window.addEventListener("blur", () => document.body.classList.add("window-inactive"));
window.addEventListener("focus", () => document.body.classList.remove("window-inactive"));

async function init() {
    await loadSettings();
    // Show the welcome popover as soon as settings are in, before the
    // folder scan and tab restore below — on a large folder those can
    // take a while, and the popover should appear on open.
    await welcomePopover.maybeShow();
    updateFolderSwitch();
    await titleBar.init();
    setupWindowCloseHandler();
    initFileWatching();
    try {
        // macOS sends further files to the running app.
        await listen("open-files", async () => {
            for (const path of await takeLaunchFiles()) await openSingleFile(path);
        });
    } catch (error) {
        console.warn("Opening files from the system is unavailable:", error);
    }
    const launched = await takeLaunchFiles();
    if (launched.length) {
        // Show what was asked for, not the last folder.
        for (const path of launched) await openSingleFile(path);
    } else if (settings.restore_tabs !== false && !settings.folder_closed && (settings.recent_folders || []).length) {
        // A stale recent folder is silent at startup; opening one by hand
        // still reports the error.
        await openFolderByPath(settings.recent_folders[0], true);
    }
    if (!getActiveTab()) showWelcomeState();
}
init();

import "highlight.js/styles/atom-one-dark.css";
