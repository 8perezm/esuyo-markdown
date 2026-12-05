import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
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
    resolveLocale,
    t,
    tp,
    LOCALES,
    SYSTEM_LOCALE,
} from "./i18n/index.js";
import { notify, notifyError } from "./notify.js";
import { hydrateIcons } from "./icons.js";
import { createSettingsPage } from "./settings-page.js";
import { createCommands } from "./commands.js";
import { createMenuBar } from "./menus.js";
import { createPalette } from "./palette.js";
import { createDiskGuard } from "./disk-guard.js";

// Translate the static shell right away using the OS locale, so the first
// paint is already localized. loadSettings() re-applies with the stored
// override once settings arrive.
applyLocale();
hydrateIcons();

Quill.register({ "modules/table-better": QuillTableBetter }, true);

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
    if (!html.includes("<thead") && !html.includes("<th") && !html.includes("<pre>")) {
        return html;
    }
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
    return doc.body.innerHTML;
}

marked.use({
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
let contextDir = "";
let contextFilePath = null;
let contextTabId = null;
let sidebarPane = "files";
let filterQuery = "";
let outlineObserver = null;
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
const fileListContainer = $("file-list-container");
const fileTree = $("file-tree");
const outlineList = $("outline-list");
const emptyState = $("empty-state");
const folderContextMenu = $("folder-context-menu");
const fileContextMenu = $("file-context-menu");
const tabContextMenu = $("tab-context-menu");
const contextNewFileBtn = $("context-new-file");
const contextRevealDirBtn = $("context-reveal-dir");
const contextCopyDirPathBtn = $("context-copy-dir-path");
const folderSwitch = $("folder-switch");
const folderSwitchName = $("folder-switch-name");
const folderMenu = $("folder-menu");
const menuOpenFolderItem = $("menu-open-folder-item");
const menuCloseFolderItem = $("menu-close-folder-item");
const recentFoldersList = $("recent-folders-list");
const startRecentList = $("start-recent-list");
const sidebarMoreBtn = $("sidebar-more-btn");
const sidebarOptionsMenu = $("sidebar-options-menu");
const viewListBtn = $("view-list-item");
const viewTreeBtn = $("view-tree-item");
const treeAllDirsItem = $("tree-all-dirs-item");
const useGitignoreItem = $("use-gitignore-item");
const collapseAllBtn = $("collapse-all-btn");
const sidebarFilter = $("sidebar-filter");
const sbTabFiles = $("sb-tab-files");
const sbTabOutline = $("sb-tab-outline");
const welcome = $("welcome");
const markdownViewer = $("markdown-viewer");
const renderedContent = $("rendered-content");
const renderedContentInner = $("rendered-content-inner");
const breadcrumbs = $("breadcrumbs");
const modeSwitch = $("mode-switch");
const docMoreBtn = $("doc-more-btn");
const docMoreMenu = $("doc-more-menu");
const menuSaveItem = $("menu-save-item");
const menuSaveAsItem = $("menu-save-as-item");
const menuRevertItem = $("menu-revert-item");
const menuRenameItem = $("menu-rename-item");
const menuDuplicateItem = $("menu-duplicate-item");
const menuCopyPathItem = $("menu-copy-path-item");
const menuRevealItem = $("menu-reveal-item");
const menuDeleteItem = $("menu-delete-item");
const menuSettingsItem = $("menu-settings-item");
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
const statusBar = $("status-bar");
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
        el.title = tab.relativePath;
        el.innerHTML = `
            <span class="tab-icon"></span>
            <span class="tab-name"></span>
            <span class="tab-dirty-dot" aria-hidden="true"></span>
            <button class="tab-close" tabindex="-1"></button>
        `;
        el.querySelector(".tab-icon").innerHTML = FILE_ICON_SVG;
        el.querySelector(".tab-name").textContent = tab.fileName;
        const close = el.querySelector(".tab-close");
        close.title = t("tabs.close");
        close.setAttribute("aria-label", t("tabs.close"));
        close.textContent = "×";
        el.addEventListener("click", () => activateTab(tab.id));
        el.addEventListener("auxclick", (e) => {
            if (e.button === 1) {
                e.preventDefault();
                closeTab(tab.id);
            }
        });
        el.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            contextTabId = tab.id;
            openMenu(tabContextMenu, el, e.clientX, e.clientY);
        });
        close.addEventListener("click", (e) => {
            e.stopPropagation();
            closeTab(tab.id);
        });
        tabBar.appendChild(el);
    }
}

tabBar.addEventListener("keydown", (e) => {
    const el = e.target.closest(".tab-item");
    if (!el || el !== e.target) return;
    const tabsEls = Array.from(tabBar.querySelectorAll(".tab-item"));
    const index = tabsEls.indexOf(el);
    let next = null;
    if (e.key === "ArrowRight") next = tabsEls[(index + 1) % tabsEls.length];
    else if (e.key === "ArrowLeft") next = tabsEls[(index - 1 + tabsEls.length) % tabsEls.length];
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
    if (!tab.dirty) {
        tab.dirty = true;
        renderTabBar();
    }
    // Refresh on every edit, not just the clean→dirty transition, so the
    // word count and status stay current while typing.
    updateStatusBar();
    scheduleAutoSave(tab);
}

/** Current text of a tab, including drafts kept after switching to Read. */
function getTabMarkdown(tab) {
    if (!tab) return "";
    if (tab.draftMarkdown !== null && tab.draftMarkdown !== undefined) return tab.draftMarkdown;
    if (tab.isSourceMode && tab.pane) {
        const textarea = tab.pane.querySelector("textarea.source-editor-pane");
        if (textarea) return textarea.value;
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
    tab.content = markdown;
    tab.missing = false;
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
            await invoke("write_file", { filePath: tab.path, content: markdown });
            markTabSaved(tab, markdown, revision);
            // The watcher stays quiet about our own writes, so list a
            // recreated file again ourselves.
            if (wasMissing) setTimeout(rescanCurrentFolder, 0);
            return true;
        } catch (error) {
            lastSaveFailed = true;
            if (opts.alertOnError) notifyError(error);
            else console.error("Failed to save file:", error);
            return false;
        }
    });
}

/** Removes a tab without asking. Callers settle unsaved changes first. */
function discardTab(tab) {
    cancelAutoSave(tab);
    diskGuard.reset(tab);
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
    }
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
    if (!tab) {
        outlineList.innerHTML = "";
        markdownViewer.classList.add("hidden");
        welcome.classList.remove("hidden");
        menuSaveItem.classList.add("hidden");
        menuSaveAsItem.classList.add("hidden");
        menuRevertItem.classList.add("hidden");
        menuRenameItem.classList.add("hidden");
        menuDuplicateItem.classList.add("hidden");
        menuCopyPathItem.classList.add("hidden");
        menuRevealItem.classList.add("hidden");
        menuDeleteItem.classList.add("hidden");
        return;
    }
    welcome.classList.add("hidden");
    markdownViewer.classList.remove("hidden");
    modeSwitch.querySelectorAll("button").forEach((b) => {
        const selected = b.dataset.mode === tabMode(tab);
        b.setAttribute("aria-checked", String(selected));
        b.tabIndex = selected ? 0 : -1;
    });
    [menuSaveItem, menuSaveAsItem, menuRenameItem, menuDuplicateItem, menuCopyPathItem, menuRevealItem, menuDeleteItem]
        .forEach((el) => el.classList.remove("hidden"));
    menuRevertItem.classList.toggle("hidden", !tab.dirty);
    renderBreadcrumbs(tab);
    applySpellcheck();
    applyFormattingBar();
    buildOutline();
}

function renderBreadcrumbs(tab) {
    const parts = normalizeRelPath(tab.relativePath).split("/").filter(Boolean);
    const addCrumb = (label, click, last = false) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "crumb" + (last ? " last" : "");
        btn.textContent = label;
        if (click) btn.addEventListener("click", click);
        breadcrumbs.appendChild(btn);
    };
    addCrumb(basename(currentFolder || ""), () => {
        if (settings.file_view === "tree") fileTree.scrollTop = 0;
    });
    parts.forEach((part, i) => {
        const sep = document.createElement("span");
        sep.className = "sep";
        sep.textContent = "›";
        breadcrumbs.appendChild(sep);
        const isFile = i === parts.length - 1;
        addCrumb(isFile ? part.replace(/\.(md|markdown)$/i, "") : part, null, isFile);
    });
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
            const ok = await saveTabToDisk(tab, { explicit: true });
            if (!ok || tab.dirty) {
                // An external change explains itself in the info bar.
                if (tab.conflict) await activateTab(tab.id);
                else if (!ok) notifyError(t("error.saveCancelled", { file: tab.fileName }));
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
        notifyError(error);
    }
}

// ── Per-tab editors ─────────────────────────────────────────────────────────

function toolbarButton(cls, labelKey, extra = "") {
    return `<button class="${cls}" title="${t(labelKey)}" aria-label="${t(labelKey)}" ${extra}></button>`;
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
                    <button type="button" role="menuitem" data-block-format="p">${t("format.paragraph")}</button>
                    <button type="button" role="menuitem" data-block-format="h1">${t("format.heading1")}</button>
                    <button type="button" role="menuitem" data-block-format="h2">${t("format.heading2")}</button>
                    <button type="button" role="menuitem" data-block-format="h3">${t("format.heading3")}</button>
                    <button type="button" role="menuitem" data-block-format="blockquote">${t("format.quote")}</button>
                    <button type="button" role="menuitem" data-block-format="code-block">${t("format.codeBlock")}</button>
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
                <button class="ql-blockquote" title="${t("format.quote")}" aria-label="${t("format.quote")}"></button>
                <button class="ql-code-block" title="${t("format.codeBlock")}" aria-label="${t("format.codeBlock")}"></button>
            </span>
            <span class="ql-formats">
                ${toolbarButton("ql-clean", "format.clearFormatting")}
            </span>
            <span class="format-spacer"></span>
            <button type="button" class="format-btn" data-format-action="undo" title="${t("format.undo")}" aria-label="${t("format.undo")}"><span data-icon="undo"></span></button>
            <button type="button" class="format-btn" data-format-action="redo" title="${t("format.redo")}" aria-label="${t("format.redo")}"><span data-icon="redo"></span></button>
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

    const htmlContent = parseMarkdownForEditor(markdown);
    const editor = new Quill(host, {
        modules: {
            toolbar: `#quill-toolbar-${tab.id}`,
            "table-better": {
                language: "en_US",
                menus: ["column", "row", "merge", "table", "cell", "wrap", "copy", "delete"],
                toolbarTable: true,
            },
            keyboard: { bindings: QuillTableBetter.keyboardBindings },
        },
        theme: "snow",
        placeholder: t("editor.placeholder"),
    });
    const delta = editor.clipboard.convert({ html: htmlContent });
    editor.updateContents(delta, Quill.sources.USER);
    editor.setSelection(0, Quill.sources.SILENT);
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

    tab.editorBaseline = getEditorMarkdown(tab);
    editor.on("text-change", () => markTabDirty(tab));
    applySpellcheck();
    applyFormattingBar();
    showTabPane(tab);
}

function switchToSourceMode(tab) {
    if (!tab) return;
    let markdown = getEditorMarkdown(tab);
    // An untouched file is shown as written, not as the editor re-renders it.
    if (!tab.dirty && markdown === tab.editorBaseline && tab.content !== null) markdown = tab.content;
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
        if (e.key === "Tab") {
            e.preventDefault();
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            textarea.value = textarea.value.substring(0, start) + "    " + textarea.value.substring(end);
            textarea.selectionStart = textarea.selectionEnd = start + 4;
            markTabDirty(tab);
        }
    });
    pane.appendChild(textarea);
    // Read back from the textarea, which normalizes line endings.
    tab.editorBaseline = textarea.value;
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
        const qlEditorEl = tab.pane && tab.pane.querySelector(".ql-editor");
        if (qlEditorEl && tab.editorScrollRatio > 0) {
            requestAnimationFrame(() => {
                const maxScroll = qlEditorEl.scrollHeight - qlEditorEl.clientHeight;
                if (maxScroll > 0) qlEditorEl.scrollTop = tab.editorScrollRatio * maxScroll;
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
        if (getActiveTab() === tab) switchToSourceMode(tab);
    } else if (mode === "edit") {
        if (tab.isSourceMode) switchToWysiwygMode(tab);
        else if (!tab.isEditMode) await enterEditMode(tab);
    }
    updateDocumentChrome();
    updateStatusBar();
    renderTabBar();
    persistCurrentTabs();
}

/** Convert the current Quill editor contents to Markdown. */
function getEditorMarkdown(tab = getActiveTab()) {
    if (!tab || !tab.quillEditor) return tab ? tab.rawMarkdownContent : "";
    const rawHtml = tab.quillEditor.getSemanticHTML();
    const cleanedHtml = stripTableTemporaryArtifacts(rawHtml);
    return turndown.turndown(cleanedHtml);
}

function stripTableTemporaryArtifacts(html) {
    if (!html) return html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("temporary.ql-table-temporary").forEach((el) => el.remove());
    doc.querySelectorAll("td > p, th > p").forEach((p) => {
        p.replaceWith(doc.createTextNode(p.textContent));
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
            th.textContent = td.textContent;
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
    settings.tree_show_all_dirs = settings.tree_show_all_dirs === true;
    if (!settings.folder_tabs || typeof settings.folder_tabs !== "object") settings.folder_tabs = {};
    applyLocale(settings.locale ?? SYSTEM_LOCALE);
    hydrateIcons();
    updateViewControls();
    applyTheme(settings.theme);
    applyFonts();
    applyMarkdownStyle();
    renderRecentFolders();
    updateFolderSwitch();
    settingsPage.refresh();
    updateStatusBar();
}

async function persistSettings() {
    try { await invoke("save_settings", { settings }); }
    catch (err) { console.warn("Failed to save settings:", err); }
}
function persistSettingsDebounced() {
    if (settingsFlushTimer) clearTimeout(settingsFlushTimer);
    settingsFlushTimer = setTimeout(() => { settingsFlushTimer = null; persistSettings(); }, 200);
}
async function flushSettings() {
    if (settingsFlushTimer) { clearTimeout(settingsFlushTimer); settingsFlushTimer = null; }
    await persistSettings();
}
function normalizePath(p) { return (p || "").replace(/\\/g, "/"); }

function persistCurrentTabs(immediate = false) {
    if (!currentFolder) return;
    if (!settings.folder_tabs) settings.folder_tabs = {};
    const active = getActiveTab();
    settings.folder_tabs[normalizePath(currentFolder)] = {
        tabs: tabs.map((t) => normalizePath(t.path)),
        active: active ? normalizePath(active.path) : null,
    };
    if (immediate) flushSettings();
    else persistSettingsDebounced();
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

    document.documentElement.style.setProperty("--font-sans", `'${settings.default_font}', ${LOCAL_FONT_FALLBACKS[settings.default_font] || "sans-serif"}`);
    document.documentElement.style.setProperty("--user-font-sans", `'${settings.default_font}', Georgia, 'Times New Roman', serif`);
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
    sidebarToggle.title = isHidden ? t("sidebar.show") : t("sidebar.hide");
    sidebarToggle.setAttribute("aria-pressed", String(!isHidden));
    menuBar?.refresh();
}
sidebarToggle.addEventListener("click", toggleSidebar);

// ── Menus ───────────────────────────────────────────────────────────────────

const ALL_MENUS = [folderMenu, sidebarOptionsMenu, docMoreMenu, folderContextMenu, fileContextMenu, tabContextMenu];

function visibleMenuItems(menu) {
    return Array.from(menu.querySelectorAll('[role="menuitem"]')).filter(
        (el) => !el.classList.contains("hidden") && el.getClientRects().length > 0
    );
}
function focusMenuItem(menu, index) {
    const items = visibleMenuItems(menu);
    if (!items.length) return;
    const i = (index + items.length) % items.length;
    items.forEach((el) => el.setAttribute("tabindex", "-1"));
    items[i].setAttribute("tabindex", "0");
    items[i].focus();
}
function bindMenuKeyboard(menu, close) {
    menu.addEventListener("keydown", (e) => {
        const items = visibleMenuItems(menu);
        const current = items.indexOf(document.activeElement);
        if (e.key === "ArrowDown") { e.preventDefault(); focusMenuItem(menu, current + 1); }
        else if (e.key === "ArrowUp") { e.preventDefault(); focusMenuItem(menu, current - 1); }
        else if (e.key === "Home") { e.preventDefault(); focusMenuItem(menu, 0); }
        else if (e.key === "End") { e.preventDefault(); focusMenuItem(menu, items.length - 1); }
        else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            document.activeElement?.click();
        } else if (e.key === "Escape") { e.preventDefault(); close(true); }
    });
}
function closeAllMenus(restoreFocus = false) {
    for (const menu of ALL_MENUS) {
        if (!menu.classList.contains("hidden")) {
            menu.classList.add("hidden");
            const invoker = menu._invoker;
            if (restoreFocus && invoker) invoker.focus();
            if (invoker) invoker.setAttribute("aria-expanded", "false");
        }
    }
}
function openMenu(menu, invoker = null, x = null, y = null) {
    closeAllMenus();
    menu.classList.remove("hidden");
    if (invoker) {
        menu._invoker = invoker;
        invoker.setAttribute("aria-expanded", "true");
    }
    if (x !== null && y !== null) {
        const rect = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
        menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
    } else {
        menu.style.left = "";
        menu.style.top = "";
    }
    focusMenuItem(menu, 0);
}
ALL_MENUS.forEach((menu) => bindMenuKeyboard(menu, () => closeAllMenus(true)));

folderSwitch.addEventListener("click", (e) => {
    e.stopPropagation();
    if (folderMenu.classList.contains("hidden")) {
        renderRecentFolders();
        openMenu(folderMenu, folderSwitch);
    } else closeAllMenus();
});
sidebarMoreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (sidebarOptionsMenu.classList.contains("hidden")) openMenu(sidebarOptionsMenu, sidebarMoreBtn);
    else closeAllMenus();
});
docMoreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (docMoreMenu.classList.contains("hidden")) openMenu(docMoreMenu, docMoreBtn);
    else closeAllMenus();
});

document.addEventListener("click", (e) => {
    if (!ALL_MENUS.some((m) => m.contains(e.target)) && !e.target.closest("#folder-switch, #sidebar-more-btn, #doc-more-btn, .tab-item, .tree-row, .file-item")) {
        closeAllMenus();
    }
});
document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (menuBar?.isOpen()) { menuBar.close(); return; }
    closeAllMenus(true);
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

async function getAppVersion() {
    try { return await invoke("get_app_version"); }
    catch (err) {
        console.warn("Failed to read app version:", err);
        return typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : t("about.unknownVersion");
    }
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
    onGitignoreChanged: async () => {
        if (!currentFolder) return;
        try { await invoke("start_watching", { folderPath: currentFolder, useGitignore: settings.use_gitignore === true }); }
        catch (error) { console.warn("Failed to restart file watching:", error); }
    },
    onViewChanged: () => { updateViewControls(); renderFileView(currentFiles); },
    onAutoSaveChanged: () => { tabs.forEach(scheduleAutoSave); updateStatusBar(); },
    onLocaleChanged: () => {
        hydrateIcons();
        buildShortcutsTable();
        menuBar.refresh();
        palette.refresh();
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
        updateDocumentChrome();
        updateStatusBar();
    },
});

// ── Phase 3 shell: commands, menu bar, palette ──────────────────────────────

/** Apply a block format from the formatting bar or Ctrl+1/2/3. */
function setBlockFormat(value) {
    const tab = getActiveTab();
    const quill = tab?.quillEditor;
    if (!quill) return;
    if (value === "p") {
        quill.format("header", false);
        quill.format("blockquote", false);
        quill.format("code-block", false);
        tab.pane.querySelector("[data-block-label]").textContent = t("format.paragraph");
    } else if (value === "blockquote" || value === "code-block") {
        quill.format("header", false);
        if (value === "blockquote") { quill.format("code-block", false); quill.format("blockquote", true); }
        else { quill.format("blockquote", false); quill.format("code-block", true); }
        tab.pane.querySelector("[data-block-label]").textContent = t(value === "blockquote" ? "format.quote" : "format.codeBlock");
    } else {
        quill.format("blockquote", false);
        quill.format("code-block", false);
        quill.format("header", Number(value[1]));
        tab.pane.querySelector("[data-block-label]").textContent = t(`format.heading${value[1]}`);
    }
}

function editorCommand(kind) {
    const tab = getActiveTab();
    const quill = tab?.quillEditor;
    if (quill && (kind === "undo" || kind === "redo")) { quill.history[kind](); return; }
    if (kind === "selectAll") {
        if (quill) quill.setSelection(0, quill.getLength());
        else document.execCommand("selectAll");
        return;
    }
    if (quill) {
        const sel = quill.getSelection();
        if (!sel) return;
        const text = quill.getText(sel.index, sel.length);
        navigator.clipboard?.writeText(text).catch(() => {});
        if (kind === "cut") quill.deleteText(sel.index, sel.length);
        return;
    }
    document.execCommand(kind);
}

const commands = createCommands({
    t,
    activeTab: getActiveTab,
    newFile: () => createNewFile(),
    openFolder,
    save: saveCurrentFile,
    saveAs: saveFileAs,
    revert: () => revertTab(getActiveTab()),
    closeTab: () => { if (activeTabId !== null) closeTab(activeTabId); },
    closeFolder,
    reveal: () => revealPath(getActiveTab()?.path),
    deleteFile: () => { const file = currentFiles[currentFileIndex]; if (file) deleteFile(file); },
    openSettings,
    exit: () => getCurrentWindow().close(),
    editorCommand,
    setHeading: (n) => setBlockFormat(`h${n}`),
    tabMode: () => (getActiveTab() ? tabMode(getActiveTab()) : null),
    setMode: (mode) => { const tab = getActiveTab(); if (tab) setTabMode(tab, mode); },
    sidebarVisible: () => !app.classList.contains("sidebar-hidden"),
    toggleSidebar,
    sidebarPane: () => sidebarPane,
    toggleOutline: () => switchSidebarPane(sidebarPane === "outline" ? "files" : "outline"),
    showOutline: () => switchSidebarPane("outline"),
    theme: () => settings.theme,
    setTheme: (value) => { settings.theme = value; applyTheme(value); persistSettings(); menuBar?.refresh(); },
    zoom: (delta) => { if (delta === 0) setZoom(DEFAULT_ZOOM); else changeZoom(delta); },
    rescan: rescanCurrentFolder,
    palette: (mode) => { menuBar.close(false); palette.open(mode); },
    cycleTab,
    shortcutsDialog: showShortcutsDialog,
    openMarkdownGuide: () => openExternal("https://www.markdownguide.org/basic-syntax/"),
    reportIssue: () => openExternal("https://github.com/8perezm/esuyo-markdown/issues"),
    openGitHub: () => openExternal("https://github.com/8perezm/esuyo-markdown"),
    openAbout: () => { openSettings(); location.hash = "#about"; },
    recentFolders: () => (settings.recent_folders || []).slice(0, 5).map((p) => ({ name: basename(p), path: p })),
    openFolderByPath: requestOpenFolder,
    clearRecent: () => { settings.recent_folders = []; persistSettings(); renderRecentFolders(); },
});

// A command that works on the document leaves the settings page first, so its
// effect (or its dialog) is not hidden behind it. The alternatives below match
// as prefixes, except the file commands, which match exactly.
const STAYS_ON_SETTINGS = /^(view\.(zoom|resetZoom|sidebar|theme|refresh)|theme\.|go\.(toFile|commands)|help\.|file\.(settings|save|saveAs|exit|openFolder|openRecent)$)/;
const runRegisteredCommand = commands.run;
commands.run = (id, force = false) => {
    const cmd = commands.get(id);
    if (cmd && settingsPage.isOpen() && !STAYS_ON_SETTINGS.test(id) && (force || commands.isEnabled(cmd))) {
        settingsPage.close();
    }
    return runRegisteredCommand(id, force);
};

const menuBar = createMenuBar({ t, hydrateIcons, recentFolders: () => (settings.recent_folders || []).slice(0, 5).map((p) => ({ name: basename(p), path: p })), openFolderByPath: requestOpenFolder, clearRecent: () => { settings.recent_folders = []; persistSettings(); renderRecentFolders(); menuBar.refresh(); } }, commands);

const palette = createPalette({
    t,
    files: () => currentFiles,
    commands: () => commands.all().filter((c) => !c.sub && c.id !== "file.exit"),
    runCommand: (id) => commands.run(id),
    openFile: (index) => selectFile(index),
    recordOpen: (path) => palette.recordOpen(path),
    hydrateIcons,
});

function showShortcutsDialog() {
    menuBar.close(false);
    const body = $("shortcuts-dialog-body");
    body.innerHTML = "";
    for (const group of commands.table()) {
        const h = document.createElement("h3");
        h.textContent = group.heading;
        body.appendChild(h);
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
        body.appendChild(table);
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
$("cmd-center").addEventListener("click", () => { menuBar.close(false); palette.open("files"); });
$("shortcuts-close").addEventListener("click", closeShortcutsDialog);
$("shortcuts-overlay").addEventListener("click", (e) => {
    if (e.target === $("shortcuts-overlay")) closeShortcutsDialog();
});

function openSettings() {
    buildLanguageSelect();
    buildFontSelect($("font-default-select"), settings.default_font);
    buildFontSelect($("font-header-select"), settings.header_font);
    buildFontSelect($("font-code-select"), settings.code_font, "monospace");
    buildShortcutsTable();
    getAppVersion().then((v) => { $("about-version").textContent = v; });
    settingsPage.open();
}

// ── Recent folders ──────────────────────────────────────────────────────────

function basename(p) {
    if (!p) return "";
    const parts = p.split(/[/\\]/).filter(Boolean);
    return parts[parts.length - 1] || p;
}

function renderRecentFolders() {
    for (const host of [recentFoldersList, startRecentList]) {
        if (!host) continue;
        host.innerHTML = "";
        const items = settings.recent_folders || [];
        if (items.length === 0) {
            if (host === recentFoldersList) {
                const li = document.createElement("li");
                li.className = "recent-empty";
                li.textContent = t("menu.noRecentFolders");
                host.appendChild(li);
            }
            continue;
        }
        items.forEach((folderPath) => {
            const li = document.createElement("li");
            li.className = "recent-item";
            if (host === recentFoldersList) {
                li.setAttribute("role", "menuitem");
                li.tabIndex = -1;
            } else {
                li.setAttribute("role", "link");
                li.tabIndex = 0;
                li.setAttribute("aria-label", folderPath);
            }
            li.title = folderPath;
            const name = document.createElement("span");
            name.className = "recent-name";
            name.textContent = basename(folderPath) || folderPath;
            li.appendChild(name);
            if (host === startRecentList) {
                const path = document.createElement("span");
                path.className = "recent-path";
                path.textContent = folderPath;
                li.appendChild(path);
                li.classList.add("start-link");
            } else {
                const path = document.createElement("span");
                path.className = "recent-path";
                path.textContent = folderPath;
                li.appendChild(path);
            }
            const open = () => { closeAllMenus(); requestOpenFolder(folderPath); };
            li.addEventListener("click", open);
            li.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
            });
            host.appendChild(li);
        });
    }
}

function pushRecent(folderPath) {
    const normalized = folderPath.replace(/\\/g, "/");
    const list = (settings.recent_folders || []).filter((p) => p !== normalized);
    list.unshift(normalized);
    settings.recent_folders = list.slice(0, 10);
    persistSettings();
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
        const selected = await open({ directory: true, multiple: false, title: t("dialog.openFolder") });
        if (!selected) return;
        await requestOpenFolder(selected);
    } catch (error) {
        showLoading(false);
        console.error("Failed to open folder:", error);
        notifyError(error);
    }
}

async function openFolderByPath(folderPath, silent = false) {
    try {
        closeAllMenus();
        showLoading(true);
        // Scan before touching anything: a folder that cannot be read must
        // leave the current one, and its saved tabs, exactly as they were.
        const files = await invoke("scan_md_files", { folderPath, useGitignore: settings.use_gitignore });
        if (currentFolder) persistCurrentTabs(true);
        for (const tab of [...tabs]) discardTab(tab);
        currentFolder = folderPath;
        treeExpanded = null;
        treeExpandedAuto = true;
        treeDirs = null;
        treeDirsFolder = null;
        treeDirsLoading = null;
        filterQuery = "";
        sidebarFilter.value = "";
        currentFiles = files;
        currentFileIndex = -1;
        showLoading(false);
        settings.folder_closed = false;
        if (settingsPage.isOpen()) settingsPage.close();
        pushRecent(folderPath);
        renderFileView(files);
        updateFolderSwitch();
        await restoreTabsForFolder();
        if (!getActiveTab()) showWelcomeState();
        try {
            await invoke("start_watching", { folderPath, useGitignore: settings.use_gitignore === true });
        } catch (error) {
            console.warn("File watching unavailable:", error);
        }
    } catch (error) {
        showLoading(false);
        if (getActiveTab()) updateDocumentChrome();
        else showWelcomeState();
        console.error("Failed to open folder:", error);
        if (!silent) notifyError(error);
    }
}

async function closeFolder() {
    const result = await resolveDirty("close");
    if (result.action === "cancel" || result.action === "error") return;
    persistCurrentTabs();
    for (const tab of [...tabs]) discardTab(tab);
    currentFiles = [];
    currentFolder = null;
    settings.folder_closed = true;
    persistSettings();
    filterQuery = "";
    sidebarFilter.value = "";
    updateFolderSwitch();
    renderFileView([]);
    showWelcomeState();
    try { await invoke("stop_watching"); } catch { /* browser preview */ }
}

function updateFolderSwitch() {
    folderSwitchName.textContent = currentFolder ? basename(currentFolder) : t("folder.open");
    currentFolderName.textContent = currentFolder ? basename(currentFolder) : "";
    if (currentFolder) currentFolderBar.classList.remove("hidden");
    else currentFolderBar.classList.add("hidden");
    newFileBtn.style.display = currentFolder ? "" : "none";
    menuOpenFolderItem.classList.remove("hidden");
    menuCloseFolderItem.classList.toggle("hidden", !currentFolder);
    folderSwitch.title = currentFolder || t("folder.switch");
}

function updateOpenFolderBtnVisibility() { updateFolderSwitch(); }

// ── File operations ─────────────────────────────────────────────────────────

async function rescanCurrentFolder() {
    if (!currentFolder) return;
    const folder = currentFolder;
    treeDirs = null;
    treeDirsFolder = null;
    try {
        showLoading(true);
        const files = await invoke("scan_md_files", { folderPath: folder, useGitignore: settings.use_gitignore });
        if (folder !== currentFolder) return;
        currentFiles = files;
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
        renderFileView(filteredFiles());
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

async function createNewFile(dirRel = "") {
    if (!currentFolder) return;
    if (settingsPage.isOpen()) settingsPage.close();
    const dir = normalizeRelPath(dirRel).replace(/\/$/, "");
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
        const row = findFileRow(file);
        if (row) {
            startInlineRename(row, file, async (renamedPath) => {
                const index = currentFiles.findIndex((f) => normalizePath(f.path) === normalizePath(renamedPath));
                if (index < 0) return;
                await openTabForIndex(index);
                await setTabMode(getTabByPath(currentFiles[index].path), "edit");
            });
        }
        if (settings.file_view === "tree") revealTreeFile(currentFiles.indexOf(file));
    } catch (error) {
        console.error("Failed to create file:", error);
        notifyError(error);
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
        const tab = getTabByPath(file.path);
        if (tab) {
            // The rescan reports any unanswered change again, under the new name.
            diskGuard.reset(tab);
            tab.path = to;
            tab.normalizedPath = normalizePath(to);
            tab.fileName = clean;
            const relDir = normalizeRelPath(file.relative_path).replace(/\/[^/]+$/, "");
            tab.relativePath = relDir ? `${relDir}/${clean}` : clean;
        }
        await rescanCurrentFolder();
        return to;
    } catch (error) {
        notifyError(error);
        return false;
    }
}

async function duplicateFile(file) {
    try {
        const newPath = await invoke("duplicate_file", { path: file.path });
        await rescanCurrentFolder();
        const index = currentFiles.findIndex((f) => normalizePath(f.path) === normalizePath(newPath));
        if (index >= 0) {
            const row = findFileRow(currentFiles[index]);
            if (row) startInlineRename(row, currentFiles[index]);
        }
    } catch (error) {
        notifyError(error);
    }
}

async function revealPath(path) {
    try { await invoke("reveal_in_explorer", { path }); }
    catch (error) { notifyError(error); }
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
        notifyError(error);
        return false;
    }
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
    const finish = async (commit) => {
        if (done) return;
        done = true;
        const value = input.value;
        if (!commit || !value.trim()) {
            renderFileView(filteredFiles());
            return;
        }
        const renamedPath = await renameFile(file, value);
        if (renamedPath && onCommit) onCommit(renamedPath, value.trim());
    };
    input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); finish(true); }
        else if (e.key === "Escape") { e.preventDefault(); finish(false); }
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
function filteredFiles() {
    if (!filterQuery) return currentFiles;
    const q = filterQuery.toLowerCase();
    return currentFiles.filter((f) => normalizeRelPath(f.relative_path).toLowerCase().includes(q));
}

function renderOutline() {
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
    files.forEach((file, position) => {
        const li = document.createElement("li");
        li.className = "file-item";
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(currentFiles.indexOf(file) === currentFileIndex));
        li.tabIndex = position === 0 ? 0 : -1;
        li.dataset.index = currentFiles.indexOf(file);
        const dirParts = normalizeRelPath(file.relative_path).split("/");
        const fileName = dirParts.pop();
        const dirPath = dirParts.join("/");
        li.innerHTML = `
            <span class="file-icon">${FILE_ICON_SVG}</span>
            <span class="file-label">${highlightHtml(fileName, filterQuery)}</span>
            ${dirPath ? `<span class="file-path-hint">${highlightHtml(dirPath, filterQuery)}</span>` : ""}
        `;
        li.addEventListener("click", () => {
            const index = currentFiles.indexOf(file);
            selectFile(index);
        });
        li.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            contextFilePath = file.path;
            openMenu(fileContextMenu, li, e.clientX, e.clientY);
        });
        fileList.appendChild(li);
    });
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
    else if (e.key === "F2") {
        e.preventDefault();
        const file = currentFiles[Number(row.dataset.index)];
        if (file) startInlineRename(row, file);
    } else if (e.key === "Delete") {
        e.preventDefault();
        e.stopPropagation();
        const file = currentFiles[Number(row.dataset.index)];
        if (file) {
            deleteFile(file).then((deleted) => {
                if (!deleted) return;
                const left = Array.from(fileList.querySelectorAll(".file-item"));
                const target = left[Math.min(index, left.length - 1)];
                if (target) { updateFlatRoving(target); target.focus(); }
            });
        }
    } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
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
        treeDirs = await invoke("scan_dirs", { folderPath: currentFolder, useGitignore: settings.use_gitignore });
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
    files.forEach((file) => {
        const parts = normalizeRelPath(file.relative_path).split("/");
        const name = parts.pop();
        getDir(parts.join("/")).files.push({ index: currentFiles.indexOf(file), name, file });
    });
    return root;
}
function collectDirPaths(node) {
    const paths = [];
    node.dirs.forEach((dir) => { paths.push(dir.path); paths.push(...collectDirPaths(dir)); });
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
    row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        contextDir = dir.path;
        openMenu(folderContextMenu, row, e.clientX, e.clientY);
    });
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
        <span class="tree-label">${highlightHtml(file.name, filterQuery)}</span>
        ${dirtyTab && dirtyTab.dirty ? '<span class="dirty-dot" aria-hidden="true"></span>' : ""}
    `;
    if (file.index === currentFileIndex) row.classList.add("active");
    row.addEventListener("click", () => selectFile(file.index));
    row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        contextFilePath = file.file.path;
        openMenu(fileContextMenu, row, e.clientX, e.clientY);
    });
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

function updateViewControls() {
    const isTree = settings.file_view === "tree";
    for (const [btn, active] of [[viewListBtn, !isTree], [viewTreeBtn, isTree]]) {
        if (!btn) continue;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
        btn.setAttribute("aria-checked", String(active));
    }
    treeAllDirsItem.setAttribute("aria-checked", String(settings.tree_show_all_dirs === true));
    useGitignoreItem.setAttribute("aria-checked", String(settings.use_gitignore !== false));
}
function switchFileView(view) {
    if (settings.file_view === view) return;
    settings.file_view = view;
    updateViewControls();
    persistSettings();
    closeAllMenus();
    renderFileView(currentFiles);
    if (currentFileIndex >= 0) {
        updateActiveFile(currentFileIndex);
        if (view === "tree") revealTreeFile(currentFileIndex);
    }
}
viewListBtn.addEventListener("click", () => switchFileView("list"));
viewTreeBtn.addEventListener("click", () => switchFileView("tree"));
treeAllDirsItem.addEventListener("click", () => {
    settings.tree_show_all_dirs = !settings.tree_show_all_dirs;
    treeDirs = null;
    treeDirsFolder = null;
    updateViewControls();
    renderFileView(currentFiles);
    persistSettings();
});
useGitignoreItem.addEventListener("click", async () => {
    settings.use_gitignore = settings.use_gitignore === false;
    updateViewControls();
    rescanCurrentFolder();
    persistSettings();
    if (currentFolder) {
        try { await invoke("start_watching", { folderPath: currentFolder, useGitignore: settings.use_gitignore }); }
        catch (error) { console.warn("Failed to restart file watching:", error); }
    }
});
sbTabFiles.addEventListener("click", () => switchSidebarPane("files"));
sbTabOutline.addEventListener("click", () => switchSidebarPane("outline"));
function switchSidebarPane(pane) {
    sidebarPane = pane;
    sbTabFiles.setAttribute("aria-selected", String(pane === "files"));
    sbTabOutline.setAttribute("aria-selected", String(pane === "outline"));
    $("filter-wrap").style.display = pane === "files" ? "" : "none";
    renderFileView(currentFiles);
}
sidebarFilter.addEventListener("input", () => {
    filterQuery = sidebarFilter.value.trim();
    renderFileView(currentFiles);
});
sidebarFilter.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        sidebarFilter.value = "";
        filterQuery = "";
        renderFileView(currentFiles);
    }
});
collapseAllBtn.addEventListener("click", () => {
    treeExpanded = new Set();
    treeExpandedAuto = false;
    renderFileView(currentFiles);
});

// ── Folder + file context menus ─────────────────────────────────────────────

contextNewFileBtn.addEventListener("click", () => {
    const dir = contextDir;
    closeAllMenus();
    createNewFile(dir);
});
contextRevealDirBtn.addEventListener("click", () => {
    const dir = contextDir ? `${currentFolder}/${normalizeRelPath(contextDir)}` : currentFolder;
    closeAllMenus();
    revealPath(dir);
});
contextCopyDirPathBtn.addEventListener("click", () => {
    const dir = contextDir ? `${currentFolder}/${normalizeRelPath(contextDir)}` : currentFolder;
    closeAllMenus();
    copyText(dir, t("notify.copied.title"));
});

fileTree.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".tree-dir") || e.target.closest(".tree-file")) return;
    e.preventDefault();
    contextDir = "";
    openMenu(folderContextMenu, currentFolderBar, e.clientX, e.clientY);
});
currentFolderBar.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    contextDir = "";
    openMenu(folderContextMenu, currentFolderBar, e.clientX, e.clientY);
});

$("file-context-open").addEventListener("click", () => {
    const file = currentFiles.find((f) => normalizePath(f.path) === normalizePath(contextFilePath));
    closeAllMenus();
    if (file) selectFile(currentFiles.indexOf(file));
});
$("file-context-rename").addEventListener("click", () => {
    const file = currentFiles.find((f) => normalizePath(f.path) === normalizePath(contextFilePath));
    closeAllMenus(true);
    if (file) {
        const row = findFileRow(file);
        if (row) startInlineRename(row, file);
    }
});
$("file-context-duplicate").addEventListener("click", () => {
    const file = currentFiles.find((f) => normalizePath(f.path) === normalizePath(contextFilePath));
    closeAllMenus();
    if (file) duplicateFile(file);
});
$("file-context-copy-path").addEventListener("click", () => {
    closeAllMenus();
    copyText(contextFilePath || "", t("notify.copied.title"));
});
$("file-context-copy-relative").addEventListener("click", () => {
    const file = currentFiles.find((f) => normalizePath(f.path) === normalizePath(contextFilePath));
    closeAllMenus();
    if (file) copyText(normalizeRelPath(file.relative_path), t("notify.copied.title"));
});
$("file-context-reveal").addEventListener("click", () => {
    closeAllMenus();
    revealPath(contextFilePath || "");
});
$("file-context-delete").addEventListener("click", () => {
    const file = currentFiles.find((f) => normalizePath(f.path) === normalizePath(contextFilePath));
    closeAllMenus();
    if (file) deleteFile(file);
});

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
$("tab-context-close").addEventListener("click", () => {
    const id = contextTabId;
    closeAllMenus();
    if (id !== null) closeTab(id);
});
$("tab-context-close-others").addEventListener("click", () => {
    const tab = getTabById(contextTabId);
    closeAllMenus();
    if (tab) closeTabsExcept(tab);
});
$("tab-context-close-right").addEventListener("click", async () => {
    const tab = getTabById(contextTabId);
    closeAllMenus();
    if (!tab) return;
    await closeTabList(tabs.slice(tabs.indexOf(tab) + 1), tab);
});
$("tab-context-copy-path").addEventListener("click", () => {
    const tab = getTabById(contextTabId);
    closeAllMenus();
    if (tab) copyText(tab.path, t("notify.copied.title"));
});
$("tab-context-reveal").addEventListener("click", () => {
    const tab = getTabById(contextTabId);
    closeAllMenus();
    if (tab) revealPath(tab.path);
});

// ── Tree keyboard support ───────────────────────────────────────────────────

fileTree.addEventListener("keydown", (e) => {
    const row = e.target.closest(".tree-row");
    if (!row || row !== e.target) return;
    const rows = Array.from(fileTree.querySelectorAll(".tree-row")).filter((r) => r.getClientRects().length > 0);
    const index = rows.indexOf(row);
    const focus = (r) => {
        rows.forEach((x) => { x.tabIndex = -1; });
        if (r) { r.tabIndex = 0; r.focus(); }
    };
    if (e.key === "ArrowDown") { e.preventDefault(); focus(rows[Math.min(rows.length - 1, index + 1)]); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focus(rows[Math.max(0, index - 1)]); }
    else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (row.classList.contains("tree-dir") && row.classList.contains("collapsed")) setDirExpanded(row.dataset.dir, true);
    } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (row.classList.contains("tree-dir") && !row.classList.contains("collapsed")) setDirExpanded(row.dataset.dir, false);
        else {
            const parent = row.closest("ul")?.parentElement?.querySelector(":scope > .tree-row");
            if (parent) focus(parent);
        }
    } else if (e.key === "Enter") {
        e.preventDefault();
        if (row.classList.contains("tree-file")) selectFile(Number(row.dataset.index));
        else setDirExpanded(row.dataset.dir, row.classList.contains("collapsed"));
    } else if (e.key === "F2") {
        e.preventDefault();
        const file = currentFiles[Number(row.dataset.index)];
        if (row.classList.contains("tree-file") && file) startInlineRename(row, file);
    } else if (e.key === "Delete") {
        e.preventDefault();
        e.stopPropagation();
        const file = currentFiles[Number(row.dataset.index)];
        if (row.classList.contains("tree-file") && file) {
            deleteFile(file).then((deleted) => {
                if (!deleted) return;
                const left = Array.from(fileTree.querySelectorAll(".tree-row")).filter((r) => r.getClientRects().length > 0);
                const target = left[Math.min(index, left.length - 1)];
                if (target) { updateTreeRoving(target); target.focus(); }
            });
        }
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

function renderMarkdown(content) {
    const html = marked.parse(content || "");
    renderedContentInner.innerHTML = html;
    markdownViewer.classList.remove("hidden");
    renderedContentInner.querySelectorAll("a[href]").forEach((link) => {
        link.addEventListener("click", (e) => {
            const href = link.getAttribute("href");
            if (!href || href.startsWith("#")) return;
            if (/^(https?|mailto|tel):/i.test(href) || href.startsWith("//")) {
                e.preventDefault();
                openExternalUrl(href.startsWith("//") ? `https:${href}` : href).catch((err) => console.warn("Failed to open external link:", err));
                return;
            }
            if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
            e.preventDefault();
            const currentFile = currentFiles[currentFileIndex];
            if (!currentFile) return;
            const targetPath = resolveRelativeMarkdownLink(href, currentFile.relative_path);
            const targetIndex = currentFiles.findIndex((f) => normalizeRelPath(f.relative_path) === targetPath);
            if (targetIndex >= 0) selectFile(targetIndex);
            else console.warn(`Link target is not in the open folder: ${href} -> ${targetPath}`);
        });
    });
    buildOutline();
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

function buildOutline() {
    if (outlineObserver) { outlineObserver.disconnect(); outlineObserver = null; }
    outlineList.innerHTML = "";
    const tab = getActiveTab();
    if (!tab || sidebarPane !== "outline") return;
    let headings = [];
    if (tabMode(tab) === "read") {
        headings = Array.from(renderedContentInner.querySelectorAll("h1,h2,h3,h4,h5,h6")).map((el) => ({
            el, text: headingText(el), level: Number(el.tagName[1]),
            scroll: () => el.scrollIntoView({ block: "start" }),
        }));
    } else {
        const md = getTabMarkdown(tab);
        let fence = null;
        md.split(/\r?\n/).forEach((line, i) => {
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
            if (!m) return;
            headings.push({
                text: m[2].replace(/[*_`]/g, ""),
                level: m[1].length,
                scroll: () => {
                    if (tabMode(tab) === "source") {
                        const ta = tab.pane?.querySelector("textarea.source-editor-pane");
                        if (ta) {
                            const lines = ta.value.split("\n");
                            ta.focus();
                            ta.setSelectionRange(0, lines.slice(0, i).join("\n").length + (i ? 1 : 0));
                            ta.scrollTop = Math.max(0, (i / Math.max(1, lines.length - 1)) * (ta.scrollHeight - ta.clientHeight));
                        }
                    } else {
                        const el = Array.from(tab.pane?.querySelectorAll("h1,h2,h3,h4,h5,h6") || [])
                            .find((h) => headingText(h) === m[2].replace(/[*_`]/g, ""));
                        el?.scrollIntoView({ block: "start" });
                    }
                },
            });
        });
    }
    if (!headings.length) {
        const p = document.createElement("p");
        p.className = "outline-empty";
        p.textContent = t("outline.empty");
        outlineList.appendChild(p);
        return;
    }
    headings.forEach((h) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `outline-item l${h.level}`;
        btn.textContent = h.text;
        btn.addEventListener("click", h.scroll);
        outlineList.appendChild(btn);
    });
    if (typeof IntersectionObserver !== "undefined" && tabMode(tab) === "read") {
        const items = Array.from(outlineList.querySelectorAll(".outline-item"));
        outlineObserver = new IntersectionObserver((entries) => {
            const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
            if (!visible.length) return;
            const idx = headings.findIndex((h) => h.el === visible[0].target);
            items.forEach((el, i) => el.classList.toggle("current", i === idx));
        }, { root: renderedContent, rootMargin: "0px 0px -70% 0px" });
        headings.forEach((h) => outlineObserver.observe(h.el));
    }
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
    const qlEditor = tab.pane.querySelector(".ql-editor");
    if (!qlEditor || qlEditor.scrollHeight <= qlEditor.clientHeight) return 0;
    return qlEditor.scrollTop / (qlEditor.scrollHeight - qlEditor.clientHeight);
}
function restoreRenderedScrollPosition(ratio) {
    if (ratio <= 0) return;
    const maxScroll = renderedContent.scrollHeight - renderedContent.clientHeight;
    if (maxScroll > 0) renderedContent.scrollTop = ratio * maxScroll;
}

// ── Document menu actions ───────────────────────────────────────────────────

async function saveCurrentFile() {
    const tab = getActiveTab();
    // Writing an untouched file could only reformat it.
    if (!tab || (!tab.dirty && !tab.missing)) return;
    const ok = await saveTabToDisk(tab, { explicit: true, alertOnError: true });
    if (!ok) return;
    persistCurrentTabs();
    updateDocumentChrome();
}

async function saveFileAs() {
    const tab = getActiveTab();
    if (!tab) return;
    try {
        await waitForSave(tab);
        const path = await save({
            filters: [{ name: "Markdown", extensions: ["md", "markdown"] }],
            defaultPath: tab.fileName,
        });
        if (!path || !tabs.includes(tab)) return;
        const normalized = normalizePath(path);
        // Writing over a file that is open with unsaved edits loses them.
        const other = tabs.find((x) => x !== tab && x.normalizedPath === normalized);
        if (other?.dirty && (await showDiscardDialog(other)) !== "discard") return;
        while (tab.savePromise) await tab.savePromise;
        cancelAutoSave(tab);
        const saved = await runExclusiveSave(tab, async () => {
            try {
                const revision = tab.revision;
                const markdown = getTabMarkdown(tab);
                await invoke("write_file", { filePath: path, content: markdown });
                if (other && tabs.includes(other)) discardTab(other);
                const root = currentFolder ? normalizePath(currentFolder).replace(/\/$/, "") : null;
                const insideRoot = Boolean(root) && normalized.startsWith(`${root}/`);
                tab.path = path;
                tab.normalizedPath = normalized;
                tab.fileName = basename(path);
                tab.relativePath = insideRoot
                    ? normalized.slice(root.length + 1)
                    : t("viewer.outsideFolder", { file: tab.fileName });
                // Until the rescan lists it; it may be outside the folder.
                tab.unlisted = true;
                markTabSaved(tab, markdown, revision);
                return true;
            } catch (error) {
                notifyError(error);
                return false;
            }
        });
        if (!saved) return;
        // Lists the new file. The original is still on disk and stays listed.
        await rescanCurrentFolder();
        persistCurrentTabs();
    } catch (error) {
        notifyError(error);
    }
}

menuSaveItem.addEventListener("click", () => { closeAllMenus(); saveCurrentFile(); });
menuSaveAsItem.addEventListener("click", () => { closeAllMenus(); saveFileAs(); });
menuRevertItem.addEventListener("click", () => { closeAllMenus(); revertTab(getActiveTab()); });
menuRenameItem.addEventListener("click", () => {
    const tab = getActiveTab();
    const file = tab && currentFiles.find((f) => normalizePath(f.path) === tab.normalizedPath);
    closeAllMenus(true);
    if (file) {
        const row = findFileRow(file);
        if (row) startInlineRename(row, file);
    }
});
menuDuplicateItem.addEventListener("click", () => {
    const tab = getActiveTab();
    const file = tab && currentFiles.find((f) => normalizePath(f.path) === tab.normalizedPath);
    closeAllMenus();
    if (file) duplicateFile(file);
});
menuCopyPathItem.addEventListener("click", () => {
    const tab = getActiveTab();
    closeAllMenus();
    if (tab) copyText(tab.path, t("notify.copied.title"));
});
menuRevealItem.addEventListener("click", () => {
    const tab = getActiveTab();
    closeAllMenus();
    if (tab) revealPath(tab.path);
});
menuDeleteItem.addEventListener("click", () => {
    const tab = getActiveTab();
    const file = tab && currentFiles.find((f) => normalizePath(f.path) === tab.normalizedPath);
    closeAllMenus();
    if (file) deleteFile(file);
});
menuSettingsItem.addEventListener("click", () => { closeAllMenus(); openSettings(); });
menuOpenFolderItem.addEventListener("click", () => { closeAllMenus(); openFolder(); });
menuCloseFolderItem.addEventListener("click", () => { closeAllMenus(); closeFolder(); });
newFileBtn.addEventListener("click", () => createNewFile());
$("start-open-folder").addEventListener("click", openFolder);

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
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = buttons[(index + 1) % buttons.length];
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = buttons[(index - 1 + buttons.length) % buttons.length];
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
        e.stopPropagation();
        const menu = toggle.parentElement.querySelector("[data-block-menu]");
        const wasHidden = menu.classList.contains("hidden");
        closeBlockMenus();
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
        e.stopPropagation();
        const tab = getActiveTab();
        const quill = tab?.quillEditor;
        closeBlockMenus();
        if (!quill) return;
        setBlockFormat(format.dataset.blockFormat);
        return;
    }
    const action = e.target.closest("[data-format-action]");
    if (action) {
        const quill = getActiveTab()?.quillEditor;
        if (!quill) return;
        if (action.dataset.formatAction === "undo") quill.history.undo();
        else quill.history.redo();
        return;
    }
    if (!e.target.closest(".block-select")) closeBlockMenus();
});

// Arrow keys, Home, End and Esc in the block-style menu.
document.addEventListener("keydown", (e) => {
    const toggle = e.target.closest?.("[data-block-toggle]");
    if (toggle && e.key === "ArrowDown") {
        e.preventDefault();
        if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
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
    if (!settings.auto_save || settings.auto_save_mode !== "after_delay" || !tab?.dirty) return;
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
        if (!tab.dirty || tab.saving) continue;
        await saveTabToDisk(tab);
    }
}
setInterval(autoSaveDirtyTabs, AUTO_SAVE_INTERVAL_MS);

// ── File watching ───────────────────────────────────────────────────────────

let folderRescanTimer = null;
let pendingFolderRescan = false;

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
    if (!tabs.includes(tab) || tab.content === null) return;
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
    const tab = getTabByPath(payload.path);
    if (tab) await syncTabWithDisk(tab);
}

async function initFileWatching() {
    try {
        await listen("folder-changed", ({ payload }) => {
            if (!sameRoot(payload.folder)) return;
            scheduleFolderRescan();
        });
        await listen("file-changed", ({ payload }) => onExternalFileEvent(payload));
        await listen("file-removed", ({ payload }) => onExternalFileEvent(payload));
    } catch (error) {
        console.warn("File watching unavailable (browser preview?):", error);
    }
}

// ── Status bar ──────────────────────────────────────────────────────────────

function currentSaveState() {
    const tab = getActiveTab();
    if (!tab) return { state: "saved", text: "" };
    if (tab.saving) return { state: "saving", text: t("status.saving") };
    if (lastSaveFailed) return { state: "failed", text: t("status.saveFailed") };
    if (tab.dirty) return { state: "dirty", text: t("status.unsaved") };
    return { state: "saved", text: t("status.saved") };
}

function updateStatusBar() {
    const info = currentSaveState();
    saveStateEl.className = `status-item save-state ${info.state}`;
    saveStateText.textContent = info.text || t("status.saved");
    saveStateEl.title = info.text || t("status.saved");
    autosaveBtn.textContent = settings.auto_save ? t("status.autoSaveOn") : t("status.autoSaveOff");
    autosaveBtn.title = settings.auto_save ? t("status.autoSaveOn") : t("status.autoSaveOff");

    const tab = getActiveTab();
    if (!tab) {
        cursorPos.hidden = true;
        wordCount.hidden = true;
        lineEndings.textContent = "—";
        maybeFlushRescan();
        return;
    }
    const md = getTabMarkdown(tab);
    const words = md.trim() ? md.trim().split(/\s+/).length : 0;
    wordCount.hidden = false;
    wordCount.textContent = t("status.words", { count: words });
    lineEndings.textContent = (tab.content || md).includes("\r\n") ? "CRLF" : "LF";
    if (tabMode(tab) === "source") {
        const ta = tab.pane?.querySelector("textarea.source-editor-pane");
        if (ta) {
            const before = ta.value.slice(0, ta.selectionStart);
            const line = before.split("\n").length;
            const col = before.length - before.lastIndexOf("\n");
            cursorPos.hidden = false;
            cursorPos.textContent = t("status.lineCol", { line, col });
        } else cursorPos.hidden = true;
    } else cursorPos.hidden = true;
    maybeFlushRescan();
}

function maybeFlushRescan() {
    if (!pendingFolderRescan || anyDialogOpen() || !currentFolder) return;
    pendingFolderRescan = false;
    scheduleFolderRescan();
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
    persistSettings();
});

// Update Ln/Col as the caret moves in Source mode.
document.addEventListener("keyup", (e) => {
    if (!modalDialogOpen()) menuBar?.handleAltKeyUp(e);
    if (e.target.matches?.("textarea.source-editor-pane")) updateStatusBar();
});
document.addEventListener("click", (e) => {
    if (e.target.matches?.("textarea.source-editor-pane")) updateStatusBar();
});

// ── Keyboard shortcuts ──────────────────────────────────────────────────────

function cycleTab(delta) {
    if (tabs.length < 2) return;
    const index = tabs.findIndex((t) => t.id === activeTabId);
    activateTab(tabs[(index + delta + tabs.length) % tabs.length].id);
}
function isTextEntry(target) {
    if (!(target instanceof HTMLElement)) return false;
    return target.tagName === "INPUT" || target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" || target.isContentEditable;
}

let lastCtrlK = 0;
const shortcutsInFields = new Set([
    "file.save", "file.saveAs", "file.closeTab", "go.toFile", "go.commands",
    "go.nextTab", "go.prevTab", "view.zoomIn", "view.zoomOut", "view.resetZoom",
]);
// Mode and heading keys also work while typing in the document itself.
// Ctrl+E / Ctrl+/ are the documented way out of Edit and into Source.
const shortcutsInEditor = new Set([
    "view.read", "view.edit", "view.source",
    "format.h1", "format.h2", "format.h3",
]);

/** Keeps the WebView from acting on an app shortcut that is unavailable here. */
function blockShortcut(e) {
    const cmd = commands.match(e);
    if (cmd && !cmd.id.startsWith("edit.")) e.preventDefault();
}

document.addEventListener("keydown", (e) => {
    const modifier = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    // Reloading the WebView would throw away every unsaved edit.
    if (key === "f5" || (modifier && key === "r")) e.preventDefault();
    // Modal dialogs own the keyboard, including the menu bar's Alt keys;
    // shortcuts must not replace a pending dialog promise or act behind it.
    if (modalDialogOpen()) { blockShortcut(e); return; }
    if (menuBar?.handleKey(e)) return;
    if (palette.isOpen()) { blockShortcut(e); return; }

    // Ctrl+K Ctrl+S opens the shortcut list (plain S, after Ctrl+K).
    if (modifier && !e.shiftKey && key === "k") { e.preventDefault(); lastCtrlK = Date.now(); return; }
    if (modifier && !e.shiftKey && key === "s" && Date.now() - lastCtrlK < 1200) {
        e.preventDefault(); lastCtrlK = 0; commands.run("help.shortcuts"); return;
    }
    // Re-pressing Ctrl for the second chord key must not cancel the chord.
    if (!(modifier && key === "k") && !["control", "meta", "shift", "alt"].includes(key)) lastCtrlK = 0;
    if (modifier && e.shiftKey && key === "f") {
        e.preventDefault();
        if (settingsPage.isOpen()) settingsPage.close();
        switchSidebarPane("files"); sidebarFilter.focus(); return;
    }

    const cmd = commands.match(e);
    if (!cmd) return;
    if (isTextEntry(e.target)) {
        // Let the browser handle editing keys inside Quill / the source editor.
        if (cmd.id.startsWith("edit.")) return;
        const inEditor = e.target.closest(".ql-editor, textarea.source-editor-pane");
        if (!cmd.always && !shortcutsInFields.has(cmd.id) && !(inEditor && shortcutsInEditor.has(cmd.id))) return;
    }
    // On the settings page these keys belong to the page, not the hidden document.
    if (settingsPage.isOpen() && cmd.id.startsWith("edit.")) return;

    // Ctrl+E toggles Read ↔ Edit; Ctrl+/ toggles Source.
    if (cmd.id === "view.read" || cmd.id === "view.edit" || cmd.id === "view.source") {
        e.preventDefault();
        if (settingsPage.isOpen()) settingsPage.close();
        const tab = getActiveTab();
        const target = cmd.id === "view.source" ? "source" : "edit";
        const other = cmd.id === "view.source" ? "edit" : "read";
        if (tab) setTabMode(tab, tabMode(tab) === target ? other : target);
        return;
    }
    e.preventDefault();
    commands.run(cmd.id, cmd.id === "file.save");
});

document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (palette.isOpen()) { palette.close(); return; }
    if (!$("shortcuts-overlay").classList.contains("hidden")) { closeShortcutsDialog(); return; }
    // This Escape answered a dialog; it must not also leave the settings page.
    if (e.target.closest?.(".confirm-overlay")) return;
    if (settingsPage.handleEscape()) return;
});

// ── Close handler ───────────────────────────────────────────────────────────

async function setupWindowCloseHandler() {
    try {
        const appWindow = getCurrentWindow();
        await appWindow.onCloseRequested(async (event) => {
            if (closeDialogOpen) { event.preventDefault(); return; }
            // The shortcut list holds nothing; any other dialog is a question
            // that has to be answered first.
            closeShortcutsDialog();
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
    updateFolderSwitch();
    setupWindowCloseHandler();
    initFileWatching();
    if (settings.restore_tabs !== false && !settings.folder_closed && (settings.recent_folders || []).length) {
        // A stale recent folder is silent at startup; opening one by hand
        // still reports the error.
        await openFolderByPath(settings.recent_folders[0], true);
    }
    if (!getActiveTab()) showWelcomeState();
}
init();

import "highlight.js/styles/atom-one-dark.css";
