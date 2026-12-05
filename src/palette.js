// Phase 3 quick open / command palette. A single input: plain text finds
// files, a leading ">" switches to commands. No framework, no dependencies.

const $ = (id) => document.getElementById(id);

/** Case-insensitive subsequence match with a small score (earlier and
 *  contiguous matches win). Returns null when the query does not match. */
function fuzzyScore(text, query) {
    if (!query) return { score: 0, indices: [] };
    const hay = text.toLowerCase();
    const needle = query.toLowerCase();
    const indices = [];
    let score = 0;
    let pos = 0;
    let last = -2;
    for (const ch of needle) {
        if (ch === " ") continue;
        const found = hay.indexOf(ch, pos);
        if (found < 0) return null;
        indices.push(found);
        score += found === last + 1 ? 3 : 1;
        if (found === 0 || /[\/\\\s\-_.]/.test(hay[found - 1] || "")) score += 2;
        last = found;
        pos = found + 1;
    }
    score -= Math.max(0, hay.length - needle.length) / 100;
    return { score, indices };
}

function highlight(text, indices) {
    if (!indices || !indices.length) return document.createTextNode(text);
    const frag = document.createDocumentFragment();
    const set = new Set(indices);
    let buffer = "";
    const flush = () => {
        if (!buffer) return;
        frag.appendChild(document.createTextNode(buffer));
        buffer = "";
    };
    for (let i = 0; i < text.length; i++) {
        if (set.has(i)) {
            flush();
            const mark = document.createElement("mark");
            mark.textContent = text[i];
            frag.appendChild(mark);
        } else {
            buffer += text[i];
        }
    }
    flush();
    return frag;
}

export function createPalette(ctx) {
    const overlay = $("palette-overlay");
    const input = $("palette-input");
    const list = $("palette-results");
    const hint = $("palette-hint");
    const t = ctx.t;
    let mode = "files";
    let items = [];
    let selected = 0;
    const recent = [];

    function setMode(next) {
        mode = next;
        input.placeholder = mode === "commands" ? t("palette.commandsPlaceholder") : t("palette.filesPlaceholder");
        hint.textContent = mode === "commands"
            ? t("palette.commandsHint")
            : t("palette.filesHint");
        input.value = "";
        render();
    }

    function recordOpen(path) {
        const i = recent.indexOf(path);
        if (i >= 0) recent.splice(i, 1);
        recent.unshift(path);
        if (recent.length > 30) recent.length = 30;
    }

    function collect() {
        const query = input.value.trim();
        if (mode === "commands") {
            return ctx.commands()
                .filter((cmd) => cmd.id !== "help.shortcuts" || query) // keep the table clean
                .map((cmd) => {
                    const label = t(cmd.labelKey);
                    const result = fuzzyScore(label + " " + cmd.id, query);
                    if (!result) return null;
                    return { kind: "command", label, cmd, score: result.score, indices: result.indices.slice(0, label.length) };
                })
                .filter(Boolean)
                .sort((a, b) => b.score - a.score);
        }
        return ctx.files().map((file, index) => {
            const name = file.name || (file.path || "").split(/[\\/]/).pop() || "";
            const rel = file.relative_path || file.path || "";
            const path = file.path || rel;
            const nameMatch = fuzzyScore(name, query);
            const pathMatch = fuzzyScore(rel, query);
            if (!nameMatch && !pathMatch) return null;
            const match = nameMatch || pathMatch;
            const recency = recent.indexOf(path);
            const recentBoost = recency < 0 ? 0 : 100 - recency;
            return {
                kind: "file", index, name, rel, path,
                score: match.score + recentBoost + (nameMatch ? 5 : 0),
                indices: nameMatch ? match.indices : [],
            };
        }).filter(Boolean).sort((a, b) => b.score - a.score);
    }

    function render() {
        items = collect();
        selected = Math.max(0, Math.min(selected, items.length - 1));
        list.innerHTML = "";
        if (!items.length) {
            const empty = document.createElement("div");
            empty.className = "palette-empty";
            empty.textContent = t("palette.noResults");
            list.appendChild(empty);
            return;
        }
        items.forEach((item, i) => {
            const row = document.createElement("button");
            row.type = "button";
            row.className = "palette-item" + (i === selected ? " selected" : "");
            row.setAttribute("role", "option");
            row.setAttribute("aria-selected", String(i === selected));
            const icon = document.createElement("span");
            icon.className = "palette-item-icon";
            icon.dataset.icon = item.kind === "command" ? (item.cmd.icon || "command") : "file";
            const label = document.createElement("span");
            label.className = "palette-item-label";
            if (item.kind === "command") label.appendChild(highlight(item.label, item.indices));
            else label.appendChild(highlight(item.name, item.indices));
            row.appendChild(icon);
            row.appendChild(label);
            if (item.kind === "command" && item.cmd.shortcut) {
                const kbd = document.createElement("kbd");
                kbd.textContent = item.cmd.shortcut;
                row.appendChild(kbd);
            } else if (item.kind === "file") {
                const path = document.createElement("span");
                path.className = "palette-item-path";
                path.textContent = item.rel;
                row.appendChild(path);
            }
            row.addEventListener("click", () => activate(i));
            list.appendChild(row);
            ctx.hydrateIcons?.(row);
        });
    }

    function activate(i) {
        const item = items[i];
        if (!item) return;
        close();
        if (item.kind === "command") ctx.runCommand(item.cmd.id);
        else {
            ctx.recordOpen?.(item.path || item.rel || item.name);
            ctx.openFile(item.index);
        }
    }

    function onInput() {
        const value = input.value;
        const wanted = value.startsWith(">") ? "commands" : "files";
        if (wanted !== mode) {
            mode = wanted;
            input.value = value.replace(/^>\s*/, "");
            input.placeholder = mode === "commands" ? t("palette.commandsPlaceholder") : t("palette.filesPlaceholder");
            hint.textContent = mode === "commands" ? t("palette.commandsHint") : t("palette.filesHint");
        }
        selected = 0;
        render();
    }

    function onKeydown(e) {
        if (e.key === "Escape") {
            e.preventDefault();
            close();
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            selected = Math.min(selected + 1, items.length - 1);
            render();
            list.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            selected = Math.max(selected - 1, 0);
            render();
            list.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
        } else if (e.key === "Enter") {
            e.preventDefault();
            activate(selected);
        }
    }

    function open(initialMode) {
        setMode(initialMode);
        overlay.classList.remove("hidden");
        requestAnimationFrame(() => input.focus());
    }

    function close() {
        overlay.classList.add("hidden");
        input.value = "";
    }

    input.addEventListener("input", onInput);
    input.addEventListener("keydown", onKeydown);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });

    return {
        open,
        close,
        isOpen: () => !overlay.classList.contains("hidden"),
        recordOpen,
        refresh: render,
    };
}
