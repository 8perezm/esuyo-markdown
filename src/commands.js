// The command registry. One definition per action; the menu bar, the context
// menus, the command palette, the key dispatcher, the tooltips and the
// shortcuts table all read it.
//
// A command may take a `target`: `{ file }`, `{ dir }` or `{ tab }`, naming
// what a context menu or a focused row points at. Without one it acts on the
// active document.
//
// Keyboard flags:
//   always    works wherever focus is, including text fields
//   inFields  the same, for commands that only make sense with a document
//   inEditor  also works while typing in the document (Edit or Source)
//   editorOnly only fires while typing in the rich-text editor
//   scope     "files": only while a row in the file list or tree has focus
//   native    the editor or the WebView performs it; never intercepted
//
// `staysOnSettings` commands run without leaving the settings page.

const DIGIT = /^Digit(\d)$/;
const NUMPAD = /^Numpad(.+)$/;
const LETTER = /^Key([A-Z])$/;
const PUNCTUATION = { Comma: ",", Period: ".", Slash: "/", BracketLeft: "[", BracketRight: "]" };

/**
 * The key of a shortcut. An Arabic, Hebrew or Cyrillic layout types its own
 * letters with Ctrl held, so then it is the one printed on a US keyboard.
 * Hebrew also has punctuation on Q, W and the slash key, and Arabic and Persian
 * on some letter keys with Shift.
 */
export function latinKey(e) {
    const key = (e.key || "").toLowerCase();
    if (!(e.ctrlKey || e.metaKey)) return key;
    // Not only single characters: one Arabic key types two letters.
    const foreign = key.charCodeAt(0) > 127;
    const letter = LETTER.exec(e.code || "")?.[1];
    if (letter && !/^[a-z]$/.test(key)) {
        const shifted = e.shiftKey && !["+", "=", "-", "_"].includes(key);
        if (foreign || shifted || ("QW".includes(letter) && (key === "/" || key === "'"))) return letter.toLowerCase();
    }
    if (foreign && PUNCTUATION[e.code]) return PUNCTUATION[e.code];
    if (e.code === "Slash" && key === ".") return "/";
    return key;
}

export function combo(e) {
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push("mod");
    if (e.altKey) parts.push("alt");
    if (e.shiftKey) parts.push("shift");
    let key = latinKey(e);
    if (key === "=") key = "+";
    if (key === "_") key = "-";
    const digit = DIGIT.exec(e.code || "");
    const numpad = NUMPAD.exec(e.code || "");
    // Shifted digits report punctuation, which differs between layouts.
    if (digit && (e.ctrlKey || e.metaKey)) key = digit[1];
    else if (numpad) {
        const named = { Add: "+", Subtract: "-", Decimal: "." }[numpad[1]];
        if (named) key = named;
        else if (/^\d$/.test(numpad[1])) key = numpad[1];
    }
    if (e.code === "Backquote" && (e.ctrlKey || e.metaKey)) key = "`";
    if (e.code === "Space") key = "space";
    parts.push(key);
    return parts.join("+");
}

export function createCommands(ctx) {
    const t = ctx.t;
    // Option + arrow moves by word in macOS text fields.
    const mac = /Mac/.test(navigator.platform);
    const hasTab = () => Boolean(ctx.activeTab());
    const editing = () => ctx.tabMode() === "edit";
    const file = (target) => Boolean(ctx.fileFor(target));
    const path = (target) => Boolean(ctx.pathFor(target));
    const format = (id, labelKey, shortcut, keys, extra = {}) => ({
        id, labelKey, shortcut, keys, editorOnly: true, when: editing, palette: false,
        run: () => ctx.format(id.slice("format.".length)), ...extra,
    });

    const list = [
        // ── File ──────────────────────────────────────────────────────────────
        { id: "file.new", labelKey: "menu.file.new", shortcut: "Ctrl+N", keys: ["mod+n"], icon: "file-plus", run: (target) => ctx.newFile(target?.dir) },
        { id: "dir.newFile", labelKey: "context.newFileHere", icon: "file-plus", palette: false, when: () => ctx.hasFolder(), run: (target) => ctx.newFile(target?.dir ?? "") },
        { id: "file.openFolder", labelKey: "menu.file.openFolder", shortcut: "Ctrl+O", keys: ["mod+o"], icon: "folder-open", staysOnSettings: true, run: () => ctx.openFolder() },
        { id: "file.openRecent", labelKey: "menu.file.openRecent", icon: "folder", sub: "recent", staysOnSettings: true },
        { id: "file.save", labelKey: "action.save", shortcut: "Ctrl+S", keys: ["mod+s"], inFields: true, icon: "check", staysOnSettings: true, when: () => ctx.canSave(), run: () => ctx.save() },
        { id: "file.saveAs", labelKey: "menu.file.saveAs", shortcut: "Ctrl+Shift+S", keys: ["mod+shift+s"], inFields: true, staysOnSettings: true, when: hasTab, run: () => ctx.saveAs() },
        { id: "file.revert", labelKey: "menu.file.revert", paletteKey: "command.file.revert", icon: "undo", when: () => ctx.canRevert(), run: () => ctx.revert() },
        { id: "file.closeTab", labelKey: "menu.file.closeTab", shortcut: "Ctrl+W", keys: ["mod+w"], inFields: true, when: (target) => Boolean(target?.tab) || hasTab(), run: (target) => ctx.closeTab(target?.tab) },
        { id: "tab.closeOthers", labelKey: "context.closeOthers", icon: "files", palette: false, when: (target) => ctx.hasOtherTabs(target?.tab), run: (target) => ctx.closeOthers(target?.tab) },
        { id: "tab.closeRight", labelKey: "context.closeToRight", palette: false, when: (target) => ctx.hasTabsRight(target?.tab), run: (target) => ctx.closeRight(target?.tab) },
        { id: "tab.revealInSidebar", labelKey: "context.revealInSidebar", icon: "sidebar", palette: false, when: file, run: (target) => ctx.revealInSidebar(target) },
        { id: "file.closeFolder", labelKey: "folder.close", when: () => ctx.hasFolder(), run: () => ctx.closeFolder() },
        { id: "folder.reveal", labelKey: "context.reveal", icon: "reveal", palette: false, staysOnSettings: true, when: () => ctx.hasFolder(), run: () => ctx.reveal({ dir: "" }) },
        { id: "file.open", labelKey: "context.open", icon: "eye", palette: false, when: file, run: (target) => ctx.openFile(target) },
        { id: "file.editFile", labelKey: "mode.edit", shortcut: "Ctrl+E", icon: "pencil", palette: false, when: file, run: (target) => ctx.editFile(target) },
        { id: "file.rename", labelKey: "context.rename", shortcut: "F2", keys: ["f2"], scope: "files", icon: "rename", paletteKey: "command.file.rename", when: file, run: (target) => ctx.renameFile(target) },
        { id: "file.duplicate", labelKey: "context.duplicate", icon: "copy", paletteKey: "command.file.duplicate", when: file, run: (target) => ctx.duplicateFile(target) },
        { id: "file.copyPath", labelKey: "context.copyPath", shortcut: "Ctrl+Shift+C", keys: ["mod+shift+c"], icon: "copy", paletteKey: "command.file.copyPath", staysOnSettings: true, when: path, run: (target) => ctx.copyPath(target) },
        { id: "file.copyRelativePath", labelKey: "context.copyRelativePath", icon: "copy", palette: false, when: file, run: (target) => ctx.copyRelativePath(target) },
        { id: "file.reveal", labelKey: "menu.file.reveal", shortcut: "Shift+Alt+R", keys: ["alt+shift+r"], inFields: true, icon: "reveal", paletteKey: "command.file.reveal", when: path, run: (target) => ctx.reveal(target) },
        { id: "file.print", labelKey: "menu.file.print", icon: "printer", paletteKey: "command.file.print", when: hasTab, run: () => ctx.print() },
        // Del only acts on the focused row: a global binding would delete the
        // active document from anywhere.
        { id: "file.delete", labelKey: "menu.file.delete", paletteKey: "command.file.delete", shortcut: "Del", keys: ["delete"], scope: "files", icon: "trash", danger: true, when: file, run: (target) => ctx.deleteFile(target) },
        { id: "file.settings", labelKey: "settings.title", paletteKey: "command.preferences.settings", shortcut: "Ctrl+,", keys: ["mod+,"], icon: "settings", always: true, staysOnSettings: true, run: () => ctx.openSettings() },
        { id: "file.exit", labelKey: "menu.file.exit", shortcut: "Alt+F4", palette: false, staysOnSettings: true, run: () => ctx.exit() },

        // ── Edit ──────────────────────────────────────────────────────────────
        { id: "edit.undo", labelKey: "menu.edit.undo", shortcut: "Ctrl+Z", keys: ["mod+z"], native: true, icon: "undo", palette: false, run: () => ctx.editorCommand("undo") },
        { id: "edit.redo", labelKey: "menu.edit.redo", shortcut: "Ctrl+Y", keys: ["mod+y"], native: true, icon: "redo", palette: false, run: () => ctx.editorCommand("redo") },
        { id: "edit.cut", labelKey: "menu.edit.cut", shortcut: "Ctrl+X", keys: ["mod+x"], native: true, palette: false, run: () => ctx.editorCommand("cut") },
        { id: "edit.copy", labelKey: "menu.edit.copy", shortcut: "Ctrl+C", keys: ["mod+c"], native: true, palette: false, run: () => ctx.editorCommand("copy") },
        { id: "edit.paste", labelKey: "menu.edit.paste", shortcut: "Ctrl+V", keys: ["mod+v"], native: true, palette: false, run: () => ctx.editorCommand("paste") },
        { id: "edit.selectAll", labelKey: "menu.edit.selectAll", shortcut: "Ctrl+A", keys: ["mod+a"], native: true, palette: false, run: () => ctx.editorCommand("selectAll") },
        { id: "edit.find", labelKey: "menu.edit.find", paletteKey: "command.edit.find", shortcut: "Ctrl+F", keys: ["mod+f"], inFields: true, icon: "search", staysOnSettings: true, when: () => ctx.onSettings() || hasTab(), run: () => ctx.find(false) },
        { id: "edit.replace", labelKey: "menu.edit.replace", paletteKey: "command.edit.replace", shortcut: "Ctrl+H", keys: ["mod+h"], inFields: true, when: hasTab, run: () => ctx.find(true) },
        { id: "edit.searchFiles", labelKey: "search.placeholder", shortcut: "Ctrl+Shift+F", keys: ["mod+shift+f"], icon: "search", always: true, run: () => ctx.searchFiles() },
        { id: "edit.findNext", labelKey: "find.next", shortcut: "F3", keys: ["f3", "mod+g"], inFields: true, palette: false, when: hasTab, run: () => ctx.findStep(1) },
        { id: "edit.findPrev", labelKey: "find.previous", shortcut: "Shift+F3", keys: ["shift+f3", "mod+shift+g"], inFields: true, palette: false, when: hasTab, run: () => ctx.findStep(-1) },

        // ── View ──────────────────────────────────────────────────────────────
        { id: "view.read", labelKey: "mode.read", paletteKey: "command.view.read", shortcut: "Ctrl+E", radio: () => ctx.tabMode() === "read", when: hasTab, run: () => ctx.setMode("read") },
        { id: "view.edit", labelKey: "mode.edit", paletteKey: "command.view.edit", shortcut: "Ctrl+E", radio: () => ctx.tabMode() === "edit", when: hasTab, run: () => ctx.setMode("edit") },
        { id: "view.source", labelKey: "menu.view.source", paletteKey: "command.view.source", shortcut: "Ctrl+/", radio: () => ctx.tabMode() === "source", when: hasTab, run: () => ctx.setMode("source") },
        { id: "view.toggleEdit", labelKey: "shortcuts.readEdit", shortcut: "Ctrl+E", keys: ["mod+e"], inEditor: true, palette: false, when: hasTab, run: () => ctx.toggleMode("edit", "read") },
        { id: "view.toggleSource", labelKey: "menu.view.source", shortcut: "Ctrl+/", keys: ["mod+/"], inEditor: true, palette: false, when: hasTab, run: () => ctx.toggleMode("source", "edit") },
        { id: "view.sidebar", labelKey: "menu.view.sidebar", paletteKey: "command.view.toggleSidebar", shortcut: "Ctrl+Shift+L", keys: ["mod+shift+l"], checked: () => ctx.sidebarVisible(), always: true, staysOnSettings: true, run: () => ctx.toggleSidebar() },
        { id: "view.filter", labelKey: "filter.placeholder", icon: "files", run: () => ctx.focusFilter() },
        { id: "view.outline", labelKey: "sidebar.outline", palette: false, checked: () => ctx.sidebarPane() === "outline", always: true, run: () => ctx.toggleOutline() },
        { id: "view.showOutline", labelKey: "command.view.showOutline", run: () => ctx.showOutline() },
        { id: "view.theme", labelKey: "menu.view.theme", icon: "sun", sub: "theme", staysOnSettings: true },
        { id: "theme.system", labelKey: "settings.theme.system", paletteKey: "command.theme.system", radio: () => ctx.theme() === "system", staysOnSettings: true, run: () => ctx.setTheme("system") },
        { id: "theme.light", labelKey: "settings.theme.light", paletteKey: "command.theme.light", radio: () => ctx.theme() === "light", staysOnSettings: true, run: () => ctx.setTheme("light") },
        { id: "theme.dark", labelKey: "settings.theme.dark", paletteKey: "command.theme.dark", radio: () => ctx.theme() === "dark", staysOnSettings: true, run: () => ctx.setTheme("dark") },
        { id: "view.zoom", labelKey: "menu.view.zoom", sub: "zoom", staysOnSettings: true },
        { id: "view.zoomIn", labelKey: "status.zoomIn", shortcut: "Ctrl++", keys: ["mod++", "mod+shift++"], always: true, staysOnSettings: true, run: () => ctx.zoom(1) },
        { id: "view.zoomOut", labelKey: "status.zoomOut", shortcut: "Ctrl+−", keys: ["mod+-", "mod+shift+-"], always: true, staysOnSettings: true, run: () => ctx.zoom(-1) },
        { id: "view.resetZoom", labelKey: "status.resetZoom", shortcut: "Ctrl+0", keys: ["mod+0"], always: true, staysOnSettings: true, run: () => ctx.zoom(0) },
        { id: "view.refresh", labelKey: "menu.view.refresh", shortcut: "F5", keys: ["f5"], icon: "refresh", always: true, staysOnSettings: true, run: () => ctx.rescan() },

        // ── Sidebar view options ─────────────────────────────────────────────
        { id: "view.collapseAll", labelKey: "sidebar.collapseAll", icon: "collapse", palette: false, when: () => ctx.hasFolder(), run: () => ctx.collapseAll() },
        { id: "view.asTree", labelKey: "view.treeView", palette: false, radio: () => ctx.fileView() === "tree", run: () => ctx.setFileView("tree") },
        { id: "view.asList", labelKey: "view.flatList", palette: false, radio: () => ctx.fileView() === "list", run: () => ctx.setFileView("list") },
        { id: "view.allDirs", labelKey: "settings.showAllDirs", palette: false, checked: () => ctx.showAllDirs(), run: () => ctx.toggleAllDirs() },
        { id: "view.gitignore", labelKey: "settings.useGitignore", palette: false, checked: () => ctx.useGitignore(), run: () => ctx.toggleGitignore() },
        { id: "view.sortName", labelKey: "sort.name", palette: false, radio: () => ctx.fileSort() === "name", run: () => ctx.setFileSort("name") },
        { id: "view.sortModified", labelKey: "sort.modified", palette: false, radio: () => ctx.fileSort() === "modified", run: () => ctx.setFileSort("modified") },

        // ── Formatting (Edit mode) ───────────────────────────────────────────
        // Bold, italic, underline and link are bound by the editor itself.
        format("format.bold", "format.bold", "Ctrl+B", ["mod+b"], { native: true }),
        format("format.italic", "format.italic", "Ctrl+I", ["mod+i"], { native: true }),
        format("format.underline", "format.underline", "Ctrl+U", ["mod+u"], { native: true }),
        format("format.strike", "format.strike", "Ctrl+Shift+X", ["mod+shift+x"]),
        format("format.inlineCode", "format.inlineCode", "Ctrl+`", ["mod+`"]),
        format("format.link", "format.link", "Ctrl+K", ["mod+k"], { native: true }),
        format("format.h1", "format.heading1", "Ctrl+1", ["mod+1"]),
        format("format.h2", "format.heading2", "Ctrl+2", ["mod+2"]),
        format("format.h3", "format.heading3", "Ctrl+3", ["mod+3"]),
        format("format.bulletList", "format.bulletList", "Ctrl+Shift+8", ["mod+shift+8"]),
        format("format.numberedList", "format.numberedList", "Ctrl+Shift+7", ["mod+shift+7"]),
        format("format.quote", "format.quote", "Ctrl+Shift+Q", ["mod+shift+q"]),
        format("format.clearFormatting", "format.clearFormatting", "Ctrl+Space", ["mod+space"]),

        // ── Go ────────────────────────────────────────────────────────────────
        { id: "go.back", labelKey: "nav.back", shortcut: mac ? "⌘[" : "Alt+←", keys: [mac ? "mod+[" : "alt+arrowleft"], icon: "arrow-left", always: true, when: () => ctx.canGoBack(), run: () => ctx.back() },
        { id: "go.forward", labelKey: "nav.forward", shortcut: mac ? "⌘]" : "Alt+→", keys: [mac ? "mod+]" : "alt+arrowright"], icon: "arrow-right", always: true, when: () => ctx.canGoForward(), run: () => ctx.forward() },
        { id: "go.toFile", labelKey: "settings.shortcuts.goToFile", shortcut: "Ctrl+P", keys: ["mod+p"], icon: "search", always: true, staysOnSettings: true, palette: false, run: () => ctx.palette("files") },
        { id: "go.commands", labelKey: "settings.shortcuts.commandPalette", shortcut: "Ctrl+Shift+P", keys: ["mod+shift+p"], icon: "command", always: true, staysOnSettings: true, palette: false, run: () => ctx.palette("commands") },
        { id: "go.nextTab", labelKey: "settings.shortcuts.nextTab", shortcut: "Ctrl+Tab", keys: ["mod+tab", "mod+pagedown"], always: true, run: () => ctx.cycleTab(1) },
        { id: "go.prevTab", labelKey: "menu.go.prevTab", shortcut: "Ctrl+PageUp", keys: ["mod+pageup", "mod+shift+tab"], always: true, run: () => ctx.cycleTab(-1) },

        // ── Help ──────────────────────────────────────────────────────────────
        { id: "help.shortcuts", labelKey: "menu.help.shortcuts", paletteKey: "command.help.shortcuts", shortcut: "Ctrl+K Ctrl+S", icon: "keyboard", always: true, staysOnSettings: true, run: () => ctx.shortcutsDialog() },
        { id: "help.markdownGuide", labelKey: "menu.help.markdownGuide", staysOnSettings: true, run: () => ctx.openMarkdownGuide() },
        { id: "help.reportIssue", labelKey: "settings.about.issues", icon: "reveal", staysOnSettings: true, run: () => ctx.reportIssue() },
        { id: "help.github", labelKey: "menu.help.github", icon: "reveal", staysOnSettings: true, run: () => ctx.openGitHub() },
        { id: "help.about", labelKey: "menu.help.about", icon: "info", staysOnSettings: true, run: () => ctx.openAbout() },
    ];

    const byId = new Map(list.map((cmd) => [cmd.id, cmd]));
    const shortcutMap = new Map();
    for (const cmd of list) for (const key of cmd.keys || []) if (!shortcutMap.has(key)) shortcutMap.set(key, cmd);

    function isEnabled(cmd, target) {
        return !cmd.when || Boolean(cmd.when(target));
    }

    function label(cmd, labelKey = cmd.labelKey) { return t(labelKey); }

    /** "Bold (Ctrl+B)": the label with its shortcut, for tooltips. */
    function title(id) {
        const cmd = byId.get(id);
        if (!cmd) return "";
        return cmd.shortcut ? `${label(cmd)} (${cmd.shortcut})` : label(cmd);
    }

    function run(id, { target, force = false } = {}) {
        const cmd = byId.get(id);
        if (!cmd || cmd.sub || (!force && !isEnabled(cmd, target))) return false;
        ctx.beforeRun?.(cmd);
        cmd.run(target);
        return true;
    }

    /** Returns the command for a keyboard event, or null. */
    function match(event) {
        return shortcutMap.get(combo(event)) || null;
    }

    /** Commands offered by the palette, with their sentence labels. */
    function forPalette() {
        return list
            .filter((cmd) => !cmd.sub && cmd.palette !== false && isEnabled(cmd))
            .map((cmd) => ({ id: cmd.id, label: t(cmd.paletteKey || cmd.labelKey), shortcut: cmd.shortcut, icon: cmd.icon }));
    }

    /** Shortcut table for Settings and the Help dialog. */
    function table() {
        const groups = [
            ["menuBar.file", "file.new", "file.openFolder", "file.save", "file.saveAs", "file.closeTab", "go.toFile", "go.commands", "go.nextTab", "go.prevTab", "file.rename", "file.delete", "file.copyPath", "file.reveal", "file.settings"],
            ["menuBar.view", "go.back", "go.forward", "view.toggleEdit", "view.toggleSource", "view.sidebar", "view.zoomIn", "view.zoomOut", "view.resetZoom", "view.refresh", "help.shortcuts"],
            ["menuBar.edit", "edit.undo", "edit.redo", "edit.cut", "edit.copy", "edit.paste", "edit.selectAll", "edit.find", "edit.replace", "edit.searchFiles", "edit.findNext", "edit.findPrev"],
            ["shortcuts.formatting", "format.bold", "format.italic", "format.underline", "format.strike", "format.inlineCode", "format.link", "format.h1", "format.h2", "format.h3", "format.bulletList", "format.numberedList", "format.quote", "format.clearFormatting"],
        ];
        return groups.map(([headingKey, ...ids]) => ({
            heading: t(headingKey),
            rows: ids.map((id) => {
                const cmd = byId.get(id);
                return { label: label(cmd), shortcut: cmd.shortcut || "" };
            }),
        }));
    }

    return {
        get: (id) => byId.get(id),
        isEnabled,
        label,
        title,
        run,
        match,
        forPalette,
        table,
    };
}
