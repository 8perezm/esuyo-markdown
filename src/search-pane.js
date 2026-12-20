// The sidebar's Search pane: text search across every file in the open folder.

const DELAY_MS = 250;

/**
 * `highlight(text, query)` returns escaped HTML with the match marked.
 * `open(path, hit, query)` shows a result in the document view.
 */
export function createSearchPane({ invoke, t, folder, useGitignore, hideHiddenFolders, highlight, open }) {
    const input = document.getElementById("search-input");
    const summary = document.getElementById("search-summary");
    const results = document.getElementById("search-results");
    let timer = null;
    // Only the newest search may show its results.
    let latest = 0;

    function say(message) {
        summary.textContent = message;
        summary.hidden = !message;
    }

    function clear(message = "") {
        results.replaceChildren();
        say(message);
    }

    function element(tag, className, text) {
        const el = document.createElement(tag);
        el.className = className;
        if (text !== undefined) el.textContent = text;
        return el;
    }

    function render(found, query) {
        const top = results.scrollTop;
        results.replaceChildren();
        let count = 0;
        for (const file of found.files) {
            const heading = element("div", "search-file", file.relative_path);
            heading.title = file.relative_path;
            results.appendChild(heading);
            for (const hit of file.hits) {
                count += 1;
                const row = element("button", "search-hit");
                row.type = "button";
                row.title = hit.text;
                const text = element("span", "search-text");
                text.innerHTML = highlight(hit.text, query);
                row.append(element("span", "search-line", String(hit.line)), text);
                row.addEventListener("click", () => {
                    results.querySelector(".current")?.classList.remove("current");
                    row.classList.add("current");
                    open(file.path, hit, query);
                });
                results.appendChild(row);
            }
        }
        if (found.truncated) results.appendChild(element("p", "search-more", t("search.truncated")));
        say(count ? t("search.summary", { count, files: found.files.length }) : t("palette.noResults"));
        results.scrollTop = top;
    }

    async function refresh() {
        clearTimeout(timer);
        const ticket = ++latest;
        const root = folder();
        const query = input.value.trim();
        if (!root) return clear(t("empty.noFolderSelected"));
        if (!query) return clear();
        try {
            const found = await invoke("search_files", { folderPath: root, query, useGitignore: useGitignore(), hideHiddenFolders: typeof hideHiddenFolders === "function" ? hideHiddenFolders() : true });
            if (ticket === latest) render(found, query);
        } catch (error) {
            console.error("Search failed:", error);
            if (ticket === latest) clear(String(error?.message || error));
        }
    }

    input.addEventListener("input", () => {
        clearTimeout(timer);
        latest += 1;
        timer = setTimeout(refresh, DELAY_MS);
    });
    input.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter") {
            e.preventDefault();
            refresh();
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            results.querySelector(".search-hit")?.focus();
        } else if (e.key === "Escape" && input.value) {
            e.preventDefault();
            input.value = "";
            refresh();
        }
    });
    results.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const rows = [...results.querySelectorAll(".search-hit")];
        const index = rows.indexOf(e.target);
        if (index < 0) return;
        e.preventDefault();
        if (e.key === "ArrowUp" && index === 0) input.focus();
        else rows[Math.max(0, Math.min(rows.length - 1, index + (e.key === "ArrowDown" ? 1 : -1)))].focus();
    });

    return {
        refresh,
        /** Another folder: the old query and results no longer apply. */
        reset() {
            clearTimeout(timer);
            latest += 1;
            input.value = "";
            clear();
        },
        focus() {
            input.focus();
            input.select();
        },
    };
}
