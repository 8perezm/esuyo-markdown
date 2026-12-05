// Phase 3 command registry. One definition per action; the menu bar, the
// command palette, the shortcuts table and the key dispatcher all read it.

function combo(e) {
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push("mod");
    if (e.altKey) parts.push("alt");
    if (e.shiftKey) parts.push("shift");
    let key = e.key.toLowerCase();
    if (key === "=") key = "+";
    if (key === "_") key = "-";
    if (/^numpad/.test(e.code || "")) {
        const digit = e.code.replace("Numpad", "");
        key = digit === "Add" ? "+" : digit === "Subtract" ? "-" : digit === "Decimal" ? "." : digit;
    }
    parts.push(key);
    return parts.join("+");
}

export function createCommands(ctx) {
    const t = ctx.t;
    const active = () => ctx.activeTab();
    const hasTab = () => Boolean(active());
    const dirty = () => Boolean(active()?.dirty);

    const list = [
        // ── File ──────────────────────────────────────────────────────────────
        { id: "file.new", labelKey: "menu.file.new", shortcut: "Ctrl+N", keys: ["mod+n"], icon: "file-plus", run: () => ctx.newFile() },
        { id: "file.openFolder", labelKey: "menu.file.openFolder", shortcut: "Ctrl+O", keys: ["mod+o"], icon: "folder-open", run: () => ctx.openFolder() },
        { id: "file.openRecent", labelKey: "menu.file.openRecent", icon: "folder", sub: "recent" },
        { id: "file.save", labelKey: "action.save", shortcut: "Ctrl+S", keys: ["mod+s"], icon: "check", when: dirty, run: () => ctx.save() },
        { id: "file.saveAs", labelKey: "menu.file.saveAs", shortcut: "Ctrl+Shift+S", keys: ["mod+shift+s"], when: hasTab, run: () => ctx.saveAs() },
        { id: "file.revert", labelKey: "menu.file.revert", icon: "undo", when: dirty, run: () => ctx.revert() },
        { id: "file.closeTab", labelKey: "menu.file.closeTab", shortcut: "Ctrl+W", keys: ["mod+w"], when: hasTab, run: () => ctx.closeTab() },
        { id: "file.closeFolder", labelKey: "folder.close", run: () => ctx.closeFolder() },
        { id: "file.reveal", labelKey: "menu.file.reveal", icon: "reveal", when: hasTab, run: () => ctx.reveal() },
        // Del is deliberately scoped to the focused file tree (see the tree's
        // keydown handler). A global binding would delete the active document
        // from anywhere, including while the Settings page is open.
        { id: "file.delete", labelKey: "menu.file.delete", shortcut: "Del", icon: "trash", danger: true, when: hasTab, run: () => ctx.deleteFile() },
        { id: "file.settings", labelKey: "settings.title", shortcut: "Ctrl+,", keys: ["mod+,"], icon: "settings", always: true, run: () => ctx.openSettings() },
        { id: "file.exit", labelKey: "menu.file.exit", run: () => ctx.exit(), shortcut: "Alt+F4" },

        // ── Edit ──────────────────────────────────────────────────────────────
        { id: "edit.undo", labelKey: "menu.edit.undo", shortcut: "Ctrl+Z", keys: ["mod+z"], icon: "undo", run: () => ctx.editorCommand("undo") },
        { id: "edit.redo", labelKey: "menu.edit.redo", shortcut: "Ctrl+Y", keys: ["mod+y"], icon: "redo", run: () => ctx.editorCommand("redo") },
        { id: "edit.cut", labelKey: "menu.edit.cut", shortcut: "Ctrl+X", keys: ["mod+x"], run: () => ctx.editorCommand("cut") },
        { id: "edit.copy", labelKey: "menu.edit.copy", shortcut: "Ctrl+C", keys: ["mod+c"], run: () => ctx.editorCommand("copy") },
        { id: "edit.paste", labelKey: "menu.edit.paste", shortcut: "Ctrl+V", keys: ["mod+v"], run: () => ctx.editorCommand("paste") },
        { id: "edit.selectAll", labelKey: "menu.edit.selectAll", shortcut: "Ctrl+A", keys: ["mod+a"], run: () => ctx.editorCommand("selectAll") },
        // Find and replace are provided by the WebView (Ctrl+F / Ctrl+H);
        // the app must not capture those keystrokes or expose dead stubs.

        // ── View ──────────────────────────────────────────────────────────────
        { id: "view.read", labelKey: "mode.read", shortcut: "Ctrl+E", keys: ["mod+e"], radio: () => ctx.tabMode() === "read", when: hasTab, run: () => ctx.setMode("read") },
        { id: "view.edit", labelKey: "mode.edit", shortcut: "Ctrl+E", keys: ["mod+e"], radio: () => ctx.tabMode() === "edit", when: hasTab, run: () => ctx.setMode("edit") },
        { id: "view.source", labelKey: "menu.view.source", shortcut: "Ctrl+/", keys: ["mod+/"], radio: () => ctx.tabMode() === "source", when: hasTab, run: () => ctx.setMode("source") },
        { id: "view.sidebar", labelKey: "menu.view.sidebar", shortcut: "Ctrl+Shift+L", keys: ["mod+shift+l"], checked: () => ctx.sidebarVisible(), always: true, run: () => ctx.toggleSidebar() },
        { id: "view.outline", labelKey: "sidebar.outline", checked: () => ctx.sidebarPane() === "outline", always: true, run: () => ctx.toggleOutline() },
        { id: "view.theme", labelKey: "menu.view.theme", icon: "sun", sub: "theme", always: true },
        { id: "theme.system", labelKey: "command.theme.system", radio: () => ctx.theme() === "system", run: () => ctx.setTheme("system") },
        { id: "theme.light", labelKey: "settings.theme.light", radio: () => ctx.theme() === "light", run: () => ctx.setTheme("light") },
        { id: "theme.dark", labelKey: "settings.theme.dark", radio: () => ctx.theme() === "dark", run: () => ctx.setTheme("dark") },
        { id: "view.zoom", labelKey: "menu.view.zoom", sub: "zoom", always: true },
        { id: "view.zoomIn", labelKey: "status.zoomIn", shortcut: "Ctrl++", keys: ["mod++", "mod+shift++"], always: true, run: () => ctx.zoom(1) },
        { id: "view.zoomOut", labelKey: "status.zoomOut", shortcut: "Ctrl+−", keys: ["mod+-", "mod+shift+-"], always: true, run: () => ctx.zoom(-1) },
        { id: "view.resetZoom", labelKey: "status.resetZoom", shortcut: "Ctrl+0", keys: ["mod+0"], always: true, run: () => ctx.zoom(0) },
        // Ctrl+0 resets zoom; headings use 1/2/3 and Paragraph has no shortcut.
        { id: "format.h1", labelKey: "format.heading1", shortcut: "Ctrl+1", keys: ["mod+1"], run: () => ctx.setHeading(1) },
        { id: "format.h2", labelKey: "format.heading2", shortcut: "Ctrl+2", keys: ["mod+2"], run: () => ctx.setHeading(2) },
        { id: "format.h3", labelKey: "format.heading3", shortcut: "Ctrl+3", keys: ["mod+3"], run: () => ctx.setHeading(3) },
        { id: "view.refresh", labelKey: "menu.view.refresh", shortcut: "F5", keys: ["f5"], icon: "refresh", always: true, run: () => ctx.rescan() },

        // ── Go ────────────────────────────────────────────────────────────────
        { id: "go.toFile", labelKey: "settings.shortcuts.goToFile", shortcut: "Ctrl+P", keys: ["mod+p"], icon: "search", always: true, run: () => ctx.palette("files") },
        { id: "go.commands", labelKey: "settings.shortcuts.commandPalette", shortcut: "Ctrl+Shift+P", keys: ["mod+shift+p"], icon: "command", always: true, run: () => ctx.palette("commands") },
        { id: "go.nextTab", labelKey: "settings.shortcuts.nextTab", shortcut: "Ctrl+Tab", keys: ["mod+tab", "mod+pagedown"], always: true, run: () => ctx.cycleTab(1) },
        { id: "go.prevTab", labelKey: "menu.go.prevTab", shortcut: "Ctrl+PageUp", keys: ["mod+pageup", "mod+shift+tab"], always: true, run: () => ctx.cycleTab(-1) },

        // ── Help ──────────────────────────────────────────────────────────────
        { id: "help.shortcuts", labelKey: "menu.help.shortcuts", shortcut: "Ctrl+K Ctrl+S", icon: "keyboard", always: true, run: () => ctx.shortcutsDialog() },
        { id: "help.markdownGuide", labelKey: "menu.help.markdownGuide", run: () => ctx.openMarkdownGuide() },
        { id: "help.reportIssue", labelKey: "settings.about.issues", icon: "reveal", run: () => ctx.reportIssue() },
        { id: "help.github", labelKey: "menu.help.github", icon: "reveal", run: () => ctx.openGitHub() },
        { id: "help.about", labelKey: "menu.help.about", icon: "info", run: () => ctx.openAbout() },

        // ── Palette-only aliases (whole-sentence labels) ─────────────────────
        { id: "command.view.toggleSidebar", labelKey: "command.view.toggleSidebar", run: () => ctx.toggleSidebar() },
        { id: "command.view.showOutline", labelKey: "command.view.showOutline", run: () => ctx.showOutline() },
        { id: "command.file.revert", labelKey: "command.file.revert", run: () => ctx.revert() },
        { id: "command.file.reveal", labelKey: "command.file.reveal", run: () => ctx.reveal() },
        { id: "command.preferences.settings", labelKey: "command.preferences.settings", run: () => ctx.openSettings() },
        { id: "command.help.shortcuts", labelKey: "command.help.shortcuts", run: () => ctx.shortcutsDialog() },
    ];

    const byId = new Map(list.map((cmd) => [cmd.id, cmd]));
    const shortcutMap = new Map();
    for (const cmd of list) for (const key of cmd.keys || []) if (!shortcutMap.has(key)) shortcutMap.set(key, cmd);

    function isEnabled(cmd) {
        return !cmd.when || Boolean(cmd.when());
    }

    function label(cmd) { return t(cmd.labelKey); }

    function run(id, force = false) {
        const cmd = byId.get(id);
        if (!cmd || cmd.sub || (!force && !isEnabled(cmd))) return false;
        cmd.run();
        return true;
    }

    /** Returns the command for a keyboard event, or null. */
    function match(event) {
        return shortcutMap.get(combo(event)) || null;
    }

    /** Shortcut table for Settings / the Help dialog. */
    function table() {
        const rows = [
            ["menuBar.file", "file.new", "file.openFolder", "file.save", "file.saveAs", "file.closeTab"],
            ["menuBar.edit", "edit.undo", "edit.redo", "edit.cut", "edit.copy", "edit.paste", "edit.selectAll"],
            ["menuBar.view", "view.read", "view.edit", "view.source", "view.sidebar", "view.zoomIn", "view.zoomOut", "view.resetZoom"],
            ["menuBar.go", "go.toFile", "go.commands", "go.nextTab", "go.prevTab"],
            ["menuBar.help", "help.shortcuts", "file.settings"],
        ];
        return rows.map(([headingKey, ...ids]) => ({
            heading: t(headingKey),
            rows: ids.map((id) => {
                const cmd = byId.get(id);
                return { label: label(cmd), shortcut: cmd.shortcut || "" };
            }),
        }));
    }

    return {
        all: () => list,
        get: (id) => byId.get(id),
        isEnabled,
        label,
        run,
        match,
        table,
    };
}
