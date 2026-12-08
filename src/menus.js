// The menu bar, and the popup used by context menus and drop-down buttons.
// The item lists live here; every command's label, state and action comes from
// the shared command registry.
//
// An item is a command id, "-" for a separator, `{ cmd, labelKey }` for a
// command under another label, `{ heading }`, or a plain entry
// `{ label, hint, checked, disabled, run }` such as a recent folder.

import { isRtl, logicalKey } from "./i18n/index.js";

export const MENUS = {
    File: [
        "file.new", "file.openFolder", "file.openRecent", "-",
        "file.save", "file.saveAs", "file.revert", "-",
        "file.closeTab", "file.closeFolder", "-",
        "file.reveal", "file.delete", "-",
        "file.settings", "-", "file.exit",
    ],
    Edit: [
        "edit.undo", "edit.redo", "-",
        "edit.cut", "edit.copy", "edit.paste", "edit.selectAll", "-",
        "edit.find", "edit.replace", "edit.searchFiles",
    ],
    View: [
        "view.read", "view.edit", "view.source", "-",
        "go.back", "go.forward", "-",
        "view.sidebar", "view.outline", "-",
        "view.theme", "view.zoom", "-",
        "view.refresh",
    ],
    Help: [
        "help.shortcuts", "help.markdownGuide", "-",
        "help.reportIssue", "help.github", "-",
        "help.about",
    ],
};

const SUBMENUS = {
    theme: ["theme.system", "theme.light", "theme.dark"],
    zoom: ["view.zoomIn", "view.zoomOut", "view.resetZoom"],
};

export const CONTEXT_MENUS = {
    file: [
        "file.open", "file.editFile", "-",
        "file.rename", "file.duplicate", "-",
        "file.copyPath", "file.copyRelativePath", { cmd: "file.reveal", labelKey: "context.reveal" }, "-",
        { cmd: "file.delete", labelKey: "dialog.recycle.confirm" },
    ],
    dir: [
        "dir.newFile", "-",
        { cmd: "file.reveal", labelKey: "context.reveal" }, "file.copyPath", "-",
        "view.collapseAll",
    ],
    tab: [
        { cmd: "file.closeTab", labelKey: "action.close" }, "tab.closeOthers", "tab.closeRight", "-",
        "file.copyPath", "tab.revealInSidebar", { cmd: "file.reveal", labelKey: "context.reveal" },
    ],
    document: [
        "file.save", "file.saveAs", "file.revert", "-",
        "file.copyPath", { cmd: "file.reveal", labelKey: "context.reveal" }, "file.print", "-",
        { cmd: "file.delete", labelKey: "dialog.recycle.confirm" },
    ],
};

/** The enabled items directly in a menu, including submenu parents. */
function enabledItems(menu) {
    return Array.from(menu.querySelectorAll(":scope > .menu-item, :scope > .menu-sub > .menu-item"))
        .filter((b) => !b.hasAttribute("aria-disabled"));
}

/** ↑/↓/Home/End inside one menu. Returns true when the key was handled. */
function moveWithin(menu, e) {
    const items = enabledItems(menu);
    if (!items.length) return false;
    const index = items.indexOf(document.activeElement);
    let next = null;
    if (e.key === "ArrowDown") next = items[(index + 1) % items.length];
    else if (e.key === "ArrowUp") next = items[(index <= 0 ? items.length : index) - 1];
    else if (e.key === "Home") next = items[0];
    else if (e.key === "End") next = items[items.length - 1];
    if (!next) return false;
    e.preventDefault();
    next.focus();
    return true;
}

function createRenderer(ctx, commands) {
    const t = ctx.t;

    function mark(role, checked, icon) {
        const span = document.createElement("span");
        span.className = "mi-icon";
        if (role !== "menuitem") {
            span.classList.add("check");
            span.textContent = role === "menuitemradio" ? "●" : "✓";
        } else if (icon) {
            span.dataset.icon = icon;
        }
        span.setAttribute("aria-hidden", "true");
        return span;
    }

    function button({ role = "menuitem", checked = false, icon, label, hint, shortcut, disabled, danger }) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "menu-item" + (danger ? " danger" : "");
        el.tabIndex = -1;
        el.setAttribute("role", role);
        if (role !== "menuitem") el.setAttribute("aria-checked", String(checked));
        if (disabled) el.setAttribute("aria-disabled", "true");
        el.appendChild(mark(role, checked, icon));
        const text = document.createElement("span");
        text.className = "label";
        text.textContent = label;
        el.appendChild(text);
        if (hint) {
            const span = document.createElement("span");
            span.className = "hint";
            span.textContent = hint;
            el.title = hint;
            el.appendChild(span);
        }
        if (shortcut) {
            const kbd = document.createElement("kbd");
            kbd.textContent = shortcut;
            el.appendChild(kbd);
        }
        return el;
    }

    function commandButton(cmd, { labelKey, target, onActivate }) {
        const role = cmd.radio ? "menuitemradio" : cmd.checked ? "menuitemcheckbox" : "menuitem";
        const checked = cmd.radio ? Boolean(cmd.radio(target)) : cmd.checked ? Boolean(cmd.checked(target)) : false;
        const disabled = !commands.isEnabled(cmd, target);
        const el = button({
            role, checked, disabled, icon: cmd.icon, danger: cmd.danger,
            label: commands.label(cmd, labelKey), shortcut: cmd.shortcut,
        });
        el.dataset.cmd = cmd.id;
        if (!cmd.sub) el.addEventListener("click", () => { if (!disabled) onActivate(() => commands.run(cmd.id, { target })); });
        return el;
    }

    /** Builds a menu element. `onSubmenu` wraps commands that open one. */
    function build(items, { target, onActivate, onSubmenu } = {}) {
        const menu = document.createElement("div");
        menu.className = "menu";
        menu.setAttribute("role", "menu");
        for (const item of items) {
            if (item === "-") {
                const sep = document.createElement("div");
                sep.className = "menu-sep";
                sep.setAttribute("role", "separator");
                menu.appendChild(sep);
            } else if (item.heading) {
                const heading = document.createElement("div");
                heading.className = "menu-heading";
                heading.setAttribute("role", "presentation");
                heading.textContent = item.heading;
                menu.appendChild(heading);
            } else if (item.run || item.disabled) {
                const el = button({
                    role: item.checked === undefined ? "menuitem" : "menuitemradio",
                    checked: Boolean(item.checked), label: item.label, hint: item.hint, disabled: item.disabled,
                });
                el.addEventListener("click", () => { if (!item.disabled) onActivate(item.run); });
                menu.appendChild(el);
            } else {
                const id = typeof item === "string" ? item : item.cmd;
                const cmd = commands.get(id);
                if (!cmd) continue;
                const el = commandButton(cmd, { labelKey: item.labelKey, target, onActivate });
                if (cmd.sub && onSubmenu) {
                    const wrapper = document.createElement("div");
                    wrapper.className = "menu-sub";
                    wrapper.appendChild(el);
                    onSubmenu(el, cmd);
                    menu.appendChild(wrapper);
                } else menu.appendChild(el);
            }
        }
        ctx.hydrateIcons(menu);
        return menu;
    }

    /** Recent folders as plain entries, current one marked. */
    function recentItems() {
        const folders = ctx.recentFolders();
        if (!folders.length) return [{ label: t("menu.noRecentFolders"), disabled: true }];
        return folders.map((folder) => ({
            label: folder.name,
            hint: folder.path,
            checked: folder.current,
            run: () => ctx.openFolderByPath(folder.path),
        }));
    }

    return { build, recentItems };
}

export function createMenuBar(ctx, commands) {
    const bar = document.getElementById("menu-bar");
    const t = ctx.t;
    const renderer = createRenderer(ctx, commands);
    let openItem = null;
    let invoker = null;
    let openedByHover = false;
    // Set by anything that makes a following bare Alt release not mean
    // "focus the menu bar": a mnemonic, or another key pressed with Alt.
    let altUsed = false;

    bar.innerHTML = "";
    bar.setAttribute("role", "menubar");

    function onActivate(run) {
        close(false);
        run();
    }

    function submenuItems(cmd) {
        if (cmd.sub !== "recent") return SUBMENUS[cmd.sub] || [];
        const items = [{ heading: t("menu.folders.heading") }, ...renderer.recentItems()];
        if (ctx.recentFolders().length) items.push("-", { label: t("menu.file.clearRecent"), run: () => ctx.clearRecent() });
        return items;
    }

    function showSubmenu(button, cmd, focusFirst = false) {
        const wrapper = button.parentElement;
        let sub = wrapper.querySelector(":scope > .menu");
        if (!sub) {
            sub = renderer.build(submenuItems(cmd), { onActivate });
            wrapper.appendChild(sub);
            button.setAttribute("aria-expanded", "true");
        }
        if (focusFirst) enabledItems(sub)[0]?.focus();
    }

    function hideSubmenu(button) {
        button.parentElement.querySelector(":scope > .menu")?.remove();
        button.setAttribute("aria-expanded", "false");
    }

    function wireSubmenu(button, cmd) {
        button.setAttribute("aria-haspopup", "menu");
        button.setAttribute("aria-expanded", "false");
        button.addEventListener("mouseenter", () => showSubmenu(button, cmd));
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            // Hovering has usually opened it already; a click must not shut
            // it again. detail is 0 for keyboard activation.
            showSubmenu(button, cmd, e.detail === 0);
        });
    }

    function open(name, focus = false, byHover = false) {
        close(false);
        const item = bar.querySelector(`.mb-item[data-menu="${name}"]`);
        if (!item) return;
        ctx.beforeOpen?.();
        openedByHover = byHover;
        invoker = item.querySelector(".mb-btn");
        invoker.setAttribute("aria-expanded", "true");
        const menu = renderer.build(MENUS[name], { onActivate, onSubmenu: wireSubmenu });
        // Pointing at another entry closes an open submenu.
        menu.addEventListener("mouseover", (e) => {
            const entry = e.target.closest(".menu-item");
            if (!entry || entry.closest(".menu") !== menu) return;
            menu.querySelectorAll(":scope > .menu-sub > .menu-item").forEach((parent) => {
                if (parent !== entry) hideSubmenu(parent);
            });
        });
        item.appendChild(menu);
        openItem = item;
        if (focus) enabledItems(menu)[0]?.focus();
    }

    function close(restore = true) {
        bar.querySelectorAll(".menu").forEach((m) => m.remove());
        bar.querySelectorAll(".mb-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
        openItem = null;
        openedByHover = false;
        if (restore && invoker) invoker.focus();
        invoker = null;
    }

    function relabel() {
        bar.querySelectorAll(".mb-btn").forEach((b) => {
            b.textContent = t("menuBar." + b.parentElement.dataset.menu.toLowerCase());
        });
    }

    for (const name of Object.keys(MENUS)) {
        const item = document.createElement("div");
        item.className = "mb-item";
        item.dataset.menu = name;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "mb-btn";
        button.setAttribute("role", "menuitem");
        button.setAttribute("aria-haspopup", "menu");
        button.setAttribute("aria-expanded", "false");
        // Let applyTranslations() relabel the top-level buttons whenever the
        // locale changes, just like the rest of the static shell.
        button.dataset.i18n = "menuBar." + name.toLowerCase();
        button.textContent = t(button.dataset.i18n);
        // Clicking a menu must not take the selection out of the document.
        button.addEventListener("mousedown", (e) => e.preventDefault());
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            if (openItem === item && !openedByHover) close(false);
            else open(name, e.detail === 0);
        });
        button.addEventListener("mouseenter", () => { if (openItem && openItem !== item) open(name, false, true); });
        item.appendChild(button);
        bar.appendChild(item);
    }
    bar.addEventListener("mousedown", (e) => { if (e.target.closest(".menu")) e.preventDefault(); });

    function switchMenu(direction) {
        if (!openItem) return;
        const menus = Array.from(bar.querySelectorAll(".mb-item"));
        const i = menus.indexOf(openItem);
        const next = menus[(i + direction + menus.length) % menus.length];
        close(false);
        open(next.dataset.menu, true);
    }

    bar.addEventListener("keydown", (e) => {
        const active = document.activeElement;
        if (active?.classList?.contains("mb-btn")) {
            const name = active.parentElement.dataset.menu;
            if (e.key === "ArrowDown") { e.preventDefault(); open(name, true); }
            else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                const key = logicalKey(e.key);
                e.preventDefault();
                const buttons = Array.from(bar.querySelectorAll(".mb-btn"));
                const i = buttons.indexOf(active);
                const next = buttons[(i + (key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length];
                const wasOpen = Boolean(openItem);
                close(false);
                next.focus();
                if (wasOpen) open(next.parentElement.dataset.menu, true);
            }
            return;
        }
        if (!openItem) return;
        const inSubmenu = Boolean(active?.closest(".menu-sub > .menu"));
        const menu = active?.closest(".menu") || openItem.querySelector(":scope > .menu");
        if (!menu || moveWithin(menu, e)) return;
        const key = logicalKey(e.key);
        if (key === "ArrowLeft") {
            e.preventDefault();
            if (inSubmenu) {
                const parent = active.closest(".menu-sub").querySelector(":scope > .menu-item");
                hideSubmenu(parent);
                parent.focus();
            } else switchMenu(-1);
        } else if (key === "ArrowRight") {
            e.preventDefault();
            if (active?.getAttribute("aria-haspopup") === "menu") showSubmenu(active, commands.get(active.dataset.cmd), true);
            else switchMenu(1);
        }
    });

    document.addEventListener("click", (e) => {
        if (openItem && !openItem.contains(e.target)) close(false);
    });

    return {
        open,
        close,
        isOpen: () => Boolean(openItem),
        /** Alt+F/E/V/H. Returns true when the key opened a menu. */
        handleKey(e) {
            if (e.key !== "Alt") altUsed = e.altKey;
            else if (!e.repeat) altUsed = false;
            if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.key.length !== 1) return false;
            const map = { KeyF: "File", KeyE: "Edit", KeyV: "View", KeyH: "Help" };
            const name = map[e.code];
            if (!name) return false;
            e.preventDefault();
            open(name, true);
            return true;
        },
        /** Alt on its own moves focus to the menu bar, and back. */
        handleAltKeyUp(e) {
            if (e.key !== "Alt" || altUsed) return;
            e.preventDefault();
            if (openItem) { close(); return; }
            const first = bar.querySelector(".mb-btn");
            if (bar.contains(document.activeElement)) { document.activeElement.blur(); return; }
            first?.focus();
        },
        /** Re-reads labels and state, keeping an open menu open. */
        refresh() {
            relabel();
            if (!openItem) return;
            const name = openItem.dataset.menu;
            const focused = document.activeElement?.dataset?.cmd;
            close(false);
            open(name);
            if (focused) openItem.querySelector(`[data-cmd="${focused}"]`)?.focus();
        },
    };
}

/** One popup at a time, for context menus and drop-down buttons. */
export function createPopup(ctx, commands) {
    const renderer = createRenderer(ctx, commands);
    let menu = null;
    let invoker = null;

    function close(restore = false) {
        if (!menu) return;
        menu.remove();
        menu = null;
        const from = invoker;
        invoker = null;
        if (from) {
            if (from.hasAttribute("aria-haspopup")) from.setAttribute("aria-expanded", "false");
            if (restore && from.isConnected) from.focus();
        }
    }

    /**
     * @param {Array} items see the item forms above
     * @param {object} opts `anchor` (button to drop from) or `x`/`y`; `invoker`
     *   gets focus back; `target` is handed to the commands; `label` names the
     *   menu for assistive technology.
     */
    function open(items, { anchor = null, x = 0, y = 0, align = "start", invoker: from = anchor, target, label = "" } = {}) {
        close(false);
        ctx.beforeOpen?.();
        invoker = from;
        menu = renderer.build(items, {
            target,
            onActivate: (run) => { close(true); run(); },
        });
        menu.classList.add("popup-menu");
        if (label) menu.setAttribute("aria-label", label);
        document.body.appendChild(menu);
        if (anchor) {
            const rect = anchor.getBoundingClientRect();
            x = (align === "end") !== isRtl() ? rect.right - menu.offsetWidth : rect.left;
            y = rect.bottom + 4;
            anchor.setAttribute("aria-expanded", "true");
        } else if (isRtl()) {
            // A context menu opens away from the pointer, to the left.
            x -= menu.offsetWidth;
        }
        menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8))}px`;
        menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8))}px`;
        menu.addEventListener("keydown", (e) => {
            if (moveWithin(menu, e)) return;
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
            else if (e.key === "Tab") { e.preventDefault(); close(true); }
        });
        menu.addEventListener("contextmenu", (e) => e.preventDefault());
        (enabledItems(menu)[0] || menu).focus();
    }

    document.addEventListener("mousedown", (e) => {
        if (menu && !menu.contains(e.target) && !invoker?.contains(e.target)) close(false);
    }, true);
    window.addEventListener("resize", () => close(false));
    window.addEventListener("blur", () => close(false));

    return {
        open,
        close,
        isOpen: () => Boolean(menu),
        isOpenFrom: (el) => Boolean(menu) && invoker === el,
        recentItems: renderer.recentItems,
    };
}
