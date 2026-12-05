// Phase 3 menu bar. The item lists live here; every command's label, state
// and action comes from the shared command registry.

const MENUS = {
    File: [
        "file.new", "file.openFolder", "file.openRecent", "-",
        "file.save", "file.saveAs", "file.revert", "-",
        "file.closeTab", "file.closeFolder", "-",
        "file.reveal", "file.delete", "-",
        "file.settings", "-", "file.exit",
    ],
    Edit: [
        "edit.undo", "edit.redo", "-",
        "edit.cut", "edit.copy", "edit.paste", "edit.selectAll",
        // Find lives in the WebView's own Ctrl+F bar; no in-app stub.
    ],
    View: [
        "view.read", "view.edit", "view.source", "-",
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

export function createMenuBar(ctx, commands) {
    const bar = document.getElementById("menu-bar");
    const t = ctx.t;
    let openItem = null;
    let invoker = null;
    let openedByHover = false;
    let mnemonicUsed = false;

    bar.innerHTML = "";
    bar.setAttribute("role", "menubar");
    bar.setAttribute("aria-label", t("menuBar.ariaLabel"));

    function iconMark(cmd) {
        const span = document.createElement("span");
        span.className = "mi-icon";
        if (cmd.radio !== undefined || cmd.checked !== undefined) {
            span.classList.add("check");
            span.textContent = cmd.radio ? "●" : "✓";
        } else if (cmd.icon) {
            span.dataset.icon = cmd.icon;
        }
        return span;
    }

    function makeItem(cmd, inSubmenu = false) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "menu-item" + (cmd.danger ? " danger" : "");
        button.dataset.cmd = cmd.id;
        const isRadio = cmd.radio !== undefined;
        const isCheck = !isRadio && cmd.checked !== undefined;
        button.setAttribute("role", isRadio ? "menuitemradio" : isCheck ? "menuitemcheckbox" : "menuitem");
        const checked = isRadio ? Boolean(cmd.radio?.()) : isCheck ? Boolean(cmd.checked?.()) : false;
        if (isRadio || isCheck) button.setAttribute("aria-checked", String(checked));
        const enabled = commands.isEnabled(cmd);
        if (!enabled) button.setAttribute("aria-disabled", "true");
        button.appendChild(iconMark(cmd));
        const label = document.createElement("span");
        label.className = "label";
        label.textContent = commands.label(cmd);
        button.appendChild(label);
        if (cmd.shortcut) {
            const kbd = document.createElement("kbd");
            kbd.textContent = cmd.shortcut;
            button.appendChild(kbd);
        }
        if (cmd.sub) {
            button.setAttribute("aria-haspopup", "menu");
            button.setAttribute("aria-expanded", "false");
            button.addEventListener("mouseenter", () => showSubmenu(button, cmd));
            button.addEventListener("click", (e) => {
                e.stopPropagation();
                // Hovering has usually opened it already; a click must not shut
                // it again. detail is 0 for keyboard activation.
                showSubmenu(button, cmd, e.detail === 0);
            });
        } else {
            button.addEventListener("mouseenter", () => {
                button.parentElement.querySelectorAll(":scope > .menu").forEach((m) => {
                    if (m !== button.parentElement) m.remove();
                });
                bar.querySelectorAll(".mb-btn[aria-expanded='true']").forEach((b) => {
                    if (b !== button.closest(".mb-item")?.querySelector(".mb-btn")) b.setAttribute("aria-expanded", "false");
                });
            });
            button.addEventListener("click", () => {
                if (!enabled) return;
                close(false);
                commands.run(cmd.id);
            });
        }
        if (inSubmenu) tabIndex(button, -1);
        ctx.hydrateIcons?.(button);
        return button;
    }

    function tabIndex(el, value) { el.tabIndex = value; }

    function buildMenu(items, inSubmenu = false) {
        const menu = document.createElement("div");
        menu.className = "menu";
        menu.setAttribute("role", "menu");
        for (const id of items) {
            if (id === "-") {
                const sep = document.createElement("div");
                sep.className = "menu-sep";
                sep.setAttribute("role", "separator");
                menu.appendChild(sep);
                continue;
            }
            const cmd = commands.get(id);
            if (!cmd) continue;
            if (cmd.sub) {
                const wrapper = document.createElement("div");
                wrapper.className = "menu-sub";
                wrapper.appendChild(makeItem(cmd, inSubmenu));
                menu.appendChild(wrapper);
                continue;
            }
            menu.appendChild(makeItem(cmd, inSubmenu));
        }
        return menu;
    }

    function buildRecentSub(wrapper, parent) {
        const sub = document.createElement("div");
        sub.className = "menu";
        sub.setAttribute("role", "menu");
        const heading = document.createElement("div");
        heading.className = "menu-heading";
        heading.textContent = t("menu.folders.heading");
        sub.appendChild(heading);
        ctx.recentFolders().forEach((folder) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "menu-item";
            b.setAttribute("role", "menuitem");
            b.textContent = folder.name;
            b.title = folder.path || "";
            b.addEventListener("click", () => { close(false); ctx.openFolderByPath(folder.path); });
            sub.appendChild(b);
        });
        const clear = document.createElement("button");
        clear.type = "button";
        clear.className = "menu-item";
        clear.setAttribute("role", "menuitem");
        clear.textContent = t("menu.file.clearRecent");
        clear.addEventListener("click", () => { close(false); ctx.clearRecent(); });
        sub.appendChild(clear);
        wrapper.appendChild(sub);
        parent.setAttribute("aria-expanded", "true");
    }

    function visible(menu) { return Array.from(menu.querySelectorAll(":scope > .menu-item, :scope > .menu-sub > .menu-item")).filter((b) => !b.hasAttribute("aria-disabled")); }

    function showSubmenu(button, cmd, focusFirst = false) {
        const wrapper = button.parentElement;
        let sub = wrapper.querySelector(":scope > .menu");
        if (!sub) {
            if (cmd.sub === "recent") buildRecentSub(wrapper, button);
            else {
                sub = buildMenu(SUBMENUS[cmd.sub] || [], true);
                wrapper.appendChild(sub);
                button.setAttribute("aria-expanded", "true");
            }
        }
        sub = wrapper.querySelector(":scope > .menu");
        if (focusFirst) visible(sub)[0]?.focus();
    }

    function hideSubmenu(button) {
        const wrapper = button.parentElement;
        wrapper.querySelector(":scope > .menu")?.remove();
        button.setAttribute("aria-expanded", "false");
    }

    function focusFirst(item) {
        visible(item.querySelector(":scope > .menu"))[0]?.focus();
    }

    function open(name, focus = false, byHover = false) {
        close(false);
        const item = bar.querySelector(`.mb-item[data-menu="${name}"]`);
        if (!item) return;
        openedByHover = byHover;
        invoker = item.querySelector(".mb-btn");
        invoker.setAttribute("aria-expanded", "true");
        const menu = buildMenu(MENUS[name]);
        item.appendChild(menu);
        openItem = item;
        ctx.hydrateIcons?.(menu);
        if (focus) focusFirst(item);
    }

    function close(restore = true) {
        bar.querySelectorAll(".menu").forEach((m) => m.remove());
        bar.querySelectorAll(".mb-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
        openItem = null;
        openedByHover = false;
        if (restore && invoker) invoker.focus();
        invoker = null;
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
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            if (openItem === item && !openedByHover) close();
            else open(name);
        });
        button.addEventListener("mouseenter", () => { if (openItem && openItem !== item) open(name, false, true); });
        item.appendChild(button);
        bar.appendChild(item);
    }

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
                e.preventDefault();
                const buttons = Array.from(bar.querySelectorAll(".mb-btn"));
                const i = buttons.indexOf(active);
                const next = buttons[(i + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length];
                const wasOpen = Boolean(openItem);
                close(false);
                next.focus();
                if (wasOpen) open(next.parentElement.dataset.menu, true);
            }
            return;
        }
        if (!openItem) return;
        const inSubmenu = Boolean(active?.closest(".menu-sub"));
        const menu = active?.closest(".menu") || openItem.querySelector(":scope > .menu");
        if (!menu) return;
        const items = visible(menu);
        const index = items.indexOf(active);
        if (e.key === "ArrowDown") {
            e.preventDefault();
            items[(index + 1) % items.length]?.focus();
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            items[(index - 1 + items.length) % items.length]?.focus();
        } else if (e.key === "Home") {
            e.preventDefault();
            items[0]?.focus();
        } else if (e.key === "End") {
            e.preventDefault();
            items[items.length - 1]?.focus();
        } else if (e.key === "Escape") {
            e.preventDefault();
            close();
        } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            if (inSubmenu) {
                const parentBtn = active.closest(".menu-sub").querySelector(":scope > .menu-item");
                hideSubmenu(parentBtn);
                parentBtn.focus();
            } else switchMenu(-1);
        } else if (e.key === "ArrowRight") {
            e.preventDefault();
            const parent = active?.closest(".menu-sub");
            if (parent) showSubmenu(parent.querySelector(".menu-item"), commands.get(parent.querySelector(".menu-item").dataset.cmd), true);
            else if (active?.getAttribute("aria-haspopup") === "menu") showSubmenu(active, commands.get(active.dataset.cmd), true);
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
        focusBar: () => bar.querySelector(".mb-btn")?.focus(),
        handleKey(e) {
            // Only letter mnemonics on keydown; bare Alt must not cancel
            // Alt+Tab or Alt+numeric sequences.
            if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.length === 1) {
                const map = { KeyF: "File", KeyE: "Edit", KeyV: "View", KeyH: "Help" };
                const name = map[e.code] || map["Key" + e.key.toUpperCase()];
                if (name) {
                    mnemonicUsed = true;
                    e.preventDefault();
                    open(name, true);
                    return true;
                }
            }
            return false;
        },
        handleAltKeyUp(e) {
            if (e.key !== "Alt") return false;
            if (mnemonicUsed) { mnemonicUsed = false; return false; }
            if (openItem) return false;
            bar.querySelector(".mb-btn")?.focus();
            return false;
        },
        refresh() {
            bar.querySelectorAll(".mb-btn").forEach((b) => {
                b.textContent = t("menuBar." + b.parentElement.dataset.menu.toLowerCase());
            });
            if (!openItem) return;
            const name = openItem.dataset.menu;
            const focused = document.activeElement?.dataset?.cmd;
            close(false);
            open(name);
            if (focused) openItem.querySelector(`[data-cmd="${focused}"]`)?.focus();
        },
    };
}
