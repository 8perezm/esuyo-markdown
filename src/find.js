// Find and Replace in the open document.
//
// Read:   matches are painted with the CSS Custom Highlight API, so the
//         rendered DOM is never changed.
// Edit:   positions are Quill indexes taken from the document delta, and
//         replacing goes through the delta (one undo step, formatting kept).
// Source: a hidden mirror behind the textarea carries the highlights, and
//         replacing goes through the browser's own editing, so Ctrl+Z works.

const $ = (id) => document.getElementById(id);

const BLOCKS = "p,li,h1,h2,h3,h4,h5,h6,pre,td,th,blockquote,div,dt,dd,summary";
const canHighlight = typeof CSS !== "undefined" && Boolean(CSS.highlights) && typeof Highlight !== "undefined";
const MIRRORED_STYLES = [
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariant", "letterSpacing", "wordSpacing",
    "lineHeight", "textIndent", "textTransform", "tabSize", "whiteSpace", "wordBreak", "overflowWrap",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
];

/** Start offsets of every non-overlapping match of `query` in `text`. */
function findAll(text, query, matchCase) {
    if (!query) return [];
    // An escaped, case-insensitive pattern keeps offsets exact; lower-casing
    // the text can change its length.
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), matchCase ? "gu" : "giu");
    const found = [];
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
        found.push({ start: m.index, end: m.index + m[0].length });
    }
    return found;
}

/** The rendered text with a line break between blocks, and where it came from. */
function readText(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts = [];
    let text = "";
    let block = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement?.closest(BLOCKS);
        if (text && parent !== block) text += "\n";
        block = parent;
        parts.push({ node, start: text.length });
        text += node.nodeValue;
    }
    return { text, parts };
}

function domPoint(parts, offset, isEnd) {
    let low = 0;
    let high = parts.length - 1;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (isEnd ? parts[mid].start < offset : parts[mid].start <= offset) low = mid;
        else high = mid - 1;
    }
    const part = parts[low];
    return [part.node, Math.min(offset - part.start, part.node.nodeValue.length)];
}

function makeRange(start, end) {
    const range = document.createRange();
    range.setStart(...start);
    range.setEnd(...end);
    return range;
}

export function createFind(ctx) {
    const t = ctx.t;
    const bar = $("find-bar");
    const input = $("find-input");
    const replaceRow = $("find-replace-row");
    const replaceInput = $("find-replace-input");
    const count = $("find-count");
    const caseBtn = $("find-case");
    const toggleBtn = $("find-toggle-replace");
    let matches = [];
    let current = -1;
    let matchCase = false;
    let mirror = null;
    let timer = null;
    let shownFor = "";

    const isOpen = () => !bar.classList.contains("hidden");
    const mode = () => (ctx.activeTab() ? ctx.tabMode(ctx.activeTab()) : "none");
    const sourceBox = () => ctx.activeTab()?.pane?.querySelector("textarea.source-editor-pane") || null;
    const documentKey = () => `${ctx.activeTab()?.id}:${mode()}`;

    function removeMirror() {
        mirror?.remove();
        mirror = null;
    }

    function clearHighlights() {
        if (canHighlight) {
            CSS.highlights.delete("find-match");
            CSS.highlights.delete("find-current");
        }
        removeMirror();
    }

    /** Lays a copy of the textarea's text exactly behind it. */
    function buildMirror(box) {
        removeMirror();
        mirror = document.createElement("div");
        mirror.className = "find-mirror";
        mirror.setAttribute("aria-hidden", "true");
        // A trailing space keeps a final empty line as tall as in the textarea.
        mirror.textContent = `${box.value} `;
        const style = getComputedStyle(box);
        for (const name of MIRRORED_STYLES) mirror.style[name] = style[name];
        box.parentElement.insertBefore(mirror, box);
        const scrollbar = box.offsetWidth - box.clientWidth;
        mirror.style.left = `${box.offsetLeft}px`;
        mirror.style.top = `${box.offsetTop}px`;
        mirror.style.width = `${box.offsetWidth - scrollbar}px`;
        mirror.style.height = `${box.offsetHeight}px`;
        mirror.scrollTop = box.scrollTop;
        mirror.scrollLeft = box.scrollLeft;
        if (!box.dataset.findScroll) {
            box.dataset.findScroll = "true";
            box.addEventListener("scroll", () => {
                if (!mirror || mirror.nextElementSibling !== box) return;
                mirror.scrollTop = box.scrollTop;
                mirror.scrollLeft = box.scrollLeft;
            });
        }
    }

    function collect() {
        clearHighlights();
        const tab = ctx.activeTab();
        const query = input.value;
        if (!tab || !query) return [];
        if (mode() === "read") {
            const { text, parts } = readText(ctx.readRoot);
            return findAll(text, query, matchCase).map((m) => ({
                ...m, range: makeRange(domPoint(parts, m.start, false), domPoint(parts, m.end, true)),
            }));
        }
        if (mode() === "source") {
            const box = sourceBox();
            if (!box) return [];
            buildMirror(box);
            const node = mirror.firstChild;
            return findAll(box.value, query, matchCase).map((m) => ({
                ...m, range: makeRange([node, m.start], [node, m.end]),
            }));
        }
        const quill = tab.quillEditor;
        if (!quill) return [];
        // Embeds take one index each, like the placeholder character here.
        const text = quill.getContents().ops
            .map((op) => (typeof op.insert === "string" ? op.insert : "￼")).join("");
        return findAll(text, query, matchCase).map((m) => {
            const [first, firstOffset] = quill.getLeaf(m.start);
            const [last, lastOffset] = quill.getLeaf(m.end - 1);
            let range = null;
            if (first?.domNode?.nodeType === Node.TEXT_NODE && last?.domNode?.nodeType === Node.TEXT_NODE) {
                range = makeRange(
                    [first.domNode, Math.min(firstOffset, first.domNode.nodeValue.length)],
                    [last.domNode, Math.min(lastOffset + 1, last.domNode.nodeValue.length)],
                );
            }
            return { ...m, range };
        });
    }

    function paint() {
        if (canHighlight) {
            const all = matches.filter((m, i) => m.range && i !== current).map((m) => m.range);
            CSS.highlights.set("find-match", new Highlight(...all));
            const active = matches[current]?.range;
            CSS.highlights.set("find-current", active ? new Highlight(active) : new Highlight());
        }
        const query = input.value;
        count.textContent = !query ? ""
            : matches.length ? t("find.count", { current: current + 1, total: matches.length })
                : t("palette.noResults");
        const none = matches.length === 0;
        for (const id of ["find-prev", "find-next", "find-replace-one", "find-replace-all"]) {
            // A button that is disabled while focused would drop the keyboard.
            if (none && document.activeElement === $(id)) (id.startsWith("find-replace") ? replaceInput : input).focus();
            $(id).disabled = none;
        }
    }

    function scrollToCurrent() {
        const range = matches[current]?.range;
        if (!range) return;
        const tab = ctx.activeTab();
        const scroller = mode() === "read" ? ctx.readScroller
            : mode() === "source" ? sourceBox() : tab.pane?.querySelector(".ql-container");
        if (!scroller) return;
        // The mirror is scrolled with the textarea, so measure against it.
        const frame = (mode() === "source" ? mirror : scroller).getBoundingClientRect();
        const rect = range.getBoundingClientRect();
        if (rect.top < frame.top + 8 || rect.bottom > frame.bottom - 8) {
            scroller.scrollTop += rect.top - frame.top - frame.height / 3;
            if (mirror) mirror.scrollTop = scroller.scrollTop;
        }
        // Wide code blocks and tables scroll on their own.
        if (mode() === "read") range.startContainer.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
        if (!canHighlight && mode() === "read") {
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        }
    }

    /** Recounts, keeping the current match at or after `from`. */
    function search(from = null, scroll = true) {
        const previous = from ?? matches[current]?.start ?? 0;
        shownFor = documentKey();
        matches = collect();
        current = matches.length ? matches.findIndex((m) => m.start >= previous) : -1;
        if (matches.length && current < 0) current = 0;
        paint();
        if (scroll) scrollToCurrent();
    }

    function step(delta) {
        if (!isOpen()) { open(false); return; }
        if (shownFor !== documentKey()) search(0, false);
        if (!matches.length) return;
        current = (current + delta + matches.length) % matches.length;
        paint();
        scrollToCurrent();
    }

    function selectedText() {
        const tab = ctx.activeTab();
        let text = "";
        const box = sourceBox();
        if (mode() === "source" && box) text = box.value.slice(box.selectionStart, box.selectionEnd);
        else if (mode() === "edit") {
            const range = tab.quillEditor?.getSelection();
            if (range?.length) text = tab.quillEditor.getText(range.index, range.length);
        } else if (mode() === "read") {
            const selection = window.getSelection();
            if (selection.rangeCount && ctx.readRoot.contains(selection.anchorNode)) text = selection.toString();
        }
        return /\n/.test(text) || text.length > 200 ? "" : text;
    }

    function showReplace(show) {
        replaceRow.classList.toggle("hidden", !show);
        toggleBtn.setAttribute("aria-expanded", String(show));
    }

    async function open(replace) {
        if (!ctx.activeTab()) return;
        const seed = selectedText();
        // Replacing needs an editor.
        if (replace && mode() === "read") await ctx.startEditing();
        const wasOpen = isOpen();
        bar.classList.remove("hidden");
        if (replace || !wasOpen) showReplace(replace);
        if (seed) input.value = seed;
        search(0);
        input.focus();
        input.select();
    }

    /** Opens the bar on a given match, leaving the keyboard where it is. */
    function show(query, index) {
        if (!ctx.activeTab()) return;
        if (!isOpen()) showReplace(false);
        bar.classList.remove("hidden");
        input.value = query;
        matchCase = false;
        caseBtn.setAttribute("aria-pressed", "false");
        search(0, false);
        if (!matches.length) return;
        current = Math.min(index, matches.length - 1);
        paint();
        scrollToCurrent();
    }

    function close() {
        if (!isOpen()) return;
        const hadFocus = bar.contains(document.activeElement);
        const match = matches[current];
        bar.classList.add("hidden");
        clearHighlights();
        matches = [];
        current = -1;
        if (!hadFocus || !ctx.activeTab()) return;
        // Back into the document, on the match that was being looked at.
        const box = sourceBox();
        if (mode() === "source" && box) {
            box.focus();
            if (match) box.setSelectionRange(match.start, match.end);
        } else if (mode() === "edit") {
            const quill = ctx.activeTab().quillEditor;
            quill?.focus();
            if (match) quill?.setSelection(match.start, match.end - match.start, "user");
        } else {
            ctx.readScroller.focus({ preventScroll: true });
        }
    }

    function replaceMatches(targets) {
        const tab = ctx.activeTab();
        const text = replaceInput.value;
        if (!tab || !targets.length) return;
        if (mode() === "source") {
            const box = sourceBox();
            if (!box) return;
            const focused = document.activeElement;
            const top = box.scrollTop;
            let start = targets[0].start;
            let end = targets[0].end;
            let insert = text;
            if (targets.length > 1) {
                // One edit over the whole span, so one Ctrl+Z takes it back.
                end = targets[targets.length - 1].end;
                insert = "";
                let at = start;
                for (const m of targets) {
                    insert += box.value.slice(at, m.start) + text;
                    at = m.end;
                }
            }
            box.focus();
            box.setSelectionRange(start, end);
            document.execCommand(insert ? "insertText" : "delete", false, insert);
            box.scrollTop = top;
            focused?.focus?.();
        } else if (mode() === "edit") {
            const quill = tab.quillEditor;
            if (!quill) return;
            const change = new ctx.Delta();
            let at = 0;
            for (const m of targets) {
                const attributes = quill.getContents(m.start, 1).ops[0]?.attributes;
                change.retain(m.start - at).insert(text, attributes).delete(m.end - m.start);
                at = m.end;
            }
            quill.history.cutoff();
            quill.updateContents(change, "user");
            quill.history.cutoff();
        }
    }

    async function replaceOne() {
        if (mode() === "read") { await ctx.startEditing(); search(0); return; }
        const match = matches[current];
        if (!match) return;
        const next = match.start + replaceInput.value.length;
        replaceMatches([match]);
        search(next);
    }

    async function replaceAll() {
        if (mode() === "read") await ctx.startEditing();
        search(0, false);
        replaceMatches(matches);
        search(0);
    }

    /** The document or its mode changed under the bar. */
    function documentChanged() {
        if (!isOpen()) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (isOpen()) search(shownFor === documentKey() ? null : 0, false);
        }, 120);
    }

    input.addEventListener("input", () => search(0));
    input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        step(e.shiftKey ? -1 : 1);
    });
    replaceInput.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        if (e.ctrlKey && e.altKey) replaceAll();
        else replaceOne();
    });
    $("find-prev").addEventListener("click", () => step(-1));
    $("find-next").addEventListener("click", () => step(1));
    $("find-close").addEventListener("click", () => { input.focus(); close(); });
    caseBtn.addEventListener("click", () => {
        matchCase = !matchCase;
        caseBtn.setAttribute("aria-pressed", String(matchCase));
        search(0);
    });
    toggleBtn.addEventListener("click", async () => {
        const show = replaceRow.classList.contains("hidden");
        if (show && mode() === "read") await ctx.startEditing();
        showReplace(show);
        search(null, false);
    });
    $("find-replace-one").addEventListener("click", replaceOne);
    $("find-replace-all").addEventListener("click", replaceAll);
    window.addEventListener("resize", documentChanged);

    return { open, show, close, isOpen, step, documentChanged, refresh: () => { if (isOpen()) paint(); } };
}
