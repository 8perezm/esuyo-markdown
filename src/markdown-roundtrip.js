// Keeps Markdown intact through the rich-text editor.
//
// Two layers. First, the editor learns the constructs Quill drops on its own
// (dividers, hard line breaks, task lists) and Turndown writes them back.
// Second, because no HTML round trip is faithful, a save only converts the
// blocks that were actually edited: every other block is copied from the
// original text, byte for byte. When an edited block holds something the editor
// cannot represent, it is reported so the app can ask before saving.

import { Marked } from "marked";
import { mathExtensions } from "./math.js";

const plain = new Marked({ extensions: mathExtensions });
const ALERT = "(NOTE|TIP|IMPORTANT|WARNING|CAUTION)";
const HARD_BREAK_CLASS = "ql-hardbreak";

// ── Editor formats ──────────────────────────────────────────────────────────

export function registerEditorFormats(Quill) {
    const BlockEmbed = Quill.import("blots/block/embed");
    const Embed = Quill.import("blots/embed");

    class Divider extends BlockEmbed {
        static blotName = "divider";
        static tagName = "HR";
    }

    /** A line break inside a paragraph or list item ("two spaces" in Markdown). */
    class HardBreak extends Embed {
        static blotName = "hardbreak";
        static tagName = "SPAN";
        static className = HARD_BREAK_CLASS;

        static create() {
            const node = super.create();
            node.appendChild(document.createElement("br"));
            return node;
        }

        html() {
            return "<br>";
        }
    }

    Quill.register(Divider, true);
    Quill.register(HardBreak, true);
    // Where a numbered list starts, kept on its items as "depth-number".
    const { Attributor, Scope } = Quill.import("parchment");
    Quill.register(new Attributor("list-start", "data-start", { scope: Scope.BLOCK }), true);
}

// ── Numbered lists that do not start at 1 ───────────────────────────────────

/** The number a list starts at, if `mark` was made for this depth. */
function startAt(mark, depth) {
    const [level, number] = String(mark ?? "").split("-");
    return number !== undefined && Number(level) === depth ? Number(number) : null;
}

const depthOf = (item) => Number(item.className.match(/ql-indent-(\d)/)?.[1] ?? 0);

/** Quill's HTML drops what is on the list items, so take it from the editor. */
export function restoreListStarts(doc, editor) {
    const lines = editor.getLines().filter((line) => line.statics.blotName === "list");
    let items = [...doc.querySelectorAll("li")];
    // Quill adds an empty item to hold a list indented two levels at once.
    if (items.length !== lines.length) items = items.filter((item) => !/^(OL|UL)$/.test(item.firstChild?.nodeName));
    // If they cannot be matched, the save warns that numbering would change.
    if (items.length !== lines.length) return;
    for (const list of doc.querySelectorAll("ol")) {
        const line = lines[items.indexOf(list.firstElementChild)];
        if (!line) continue;
        const formats = line.formats();
        const start = startAt(formats["list-start"], formats.indent || 0);
        if (start !== null) list.setAttribute("start", String(start));
    }
}

/** Makes the editor's numbering begin where the list does. */
export function showListStarts(root) {
    // A line that has stopped being a list item must not start the next list.
    root.querySelectorAll("[data-start]:not(li)").forEach((line) => line.removeAttribute("data-start"));
    for (const item of root.querySelectorAll("li[data-start], li[style*='counter-set']")) {
        const depth = depthOf(item);
        const start = item.dataset.list === "ordered" ? startAt(item.dataset.start, depth) : null;
        let first = start !== null;
        for (let above = item.previousElementSibling; first && above; above = above.previousElementSibling) {
            if (depthOf(above) > depth) continue;
            first = depthOf(above) < depth || above.dataset.list !== "ordered";
            break;
        }
        // Deeper levels begin again, as the editor's own style has it.
        const value = first
            ? [`list-${depth} ${start}`, ...Array.from({ length: 9 - depth }, (_, i) => `list-${depth + i + 1} 0`)].join(" ")
            : "";
        if (item.style.counterSet !== value) item.style.counterSet = value;
    }
}

// ── Markdown → editor ───────────────────────────────────────────────────────

/** Rewrites marked's HTML into shapes the editor can load without loss. */
export function prepareEditorHtml(doc) {
    doc.querySelectorAll("ol[start]").forEach((list) => {
        let depth = 0;
        for (let el = list.parentElement; el; el = el.parentElement) if (/^(OL|UL)$/.test(el.tagName)) depth += 1;
        for (const item of list.children) item.setAttribute("data-start", `${depth}-${list.getAttribute("start")}`);
    });
    // Task lists: Quill has checklist lines, but ignores checkbox inputs.
    doc.querySelectorAll('li input[type="checkbox"]').forEach((box) => {
        const item = box.closest("li");
        item.setAttribute("data-list", box.hasAttribute("checked") ? "checked" : "unchecked");
        const next = box.nextSibling;
        if (next?.nodeType === Node.TEXT_NODE) next.data = next.data.replace(/^\s+/, "");
        box.remove();
    });
    // GitHub-style alerts need their marker to stay on a line of its own.
    doc.querySelectorAll("blockquote > p:first-child").forEach((p) => {
        const first = p.firstChild;
        const match = first?.nodeType === Node.TEXT_NODE
            && first.data.match(new RegExp(`^\\[!${ALERT}\\][ \\t]*\\n`, "i"));
        if (!match) return;
        const rest = doc.createTextNode(first.data.slice(match[0].length));
        first.data = `[!${match[1]}]`;
        first.after(doc.createElement("br"), rest);
    });
    // Two quotes in a row would run together; an empty line keeps them apart.
    doc.querySelectorAll("blockquote + blockquote").forEach((quote) => quote.before(doc.createElement("p")));
    // A bare <br> would split the paragraph in two; tables handle their own.
    doc.querySelectorAll("br").forEach((br) => {
        if (br.closest("pre, table")) return;
        const marker = doc.createElement("span");
        marker.className = HARD_BREAK_CLASS;
        const next = br.nextSibling;
        if (next?.nodeType === Node.TEXT_NODE) next.data = next.data.replace(/^\n/, "");
        br.replaceWith(marker);
    });
}

// ── Editor → Markdown ───────────────────────────────────────────────────────

/** Quill writes every space as a non-breaking space; put ordinary ones back. */
export function restoreSpaces(html) {
    return html.replaceAll("&nbsp;", " ");
}

/** Joins the per-line lists and quotes Quill emits back into whole blocks. */
export function joinSplitBlocks(doc) {
    const joinable = new Set(["UL", "OL", "BLOCKQUOTE"]);
    let el = doc.body.firstElementChild;
    while (el) {
        const next = el.nextElementSibling;
        if (next && joinable.has(el.tagName) && next.tagName === el.tagName) {
            if (el.tagName === "BLOCKQUOTE") {
                if (el.firstElementChild?.tagName !== "P") wrapInParagraph(doc, el);
                if (next.firstElementChild?.tagName !== "P") wrapInParagraph(doc, next);
            }
            el.append(...next.childNodes);
            next.remove();
        } else {
            el = next;
        }
    }
}

function wrapInParagraph(doc, element) {
    const p = doc.createElement("p");
    p.append(...element.childNodes);
    element.appendChild(p);
}

export function configureTurndown(turndown) {
    turndown.options.hr = "---";
    // One space after the marker, and "[x]" for checklist lines.
    turndown.addRule("listItem", {
        filter: "li",
        replacement(content, node, options) {
            const parent = node.parentNode;
            let marker = `${options.bulletListMarker} `;
            if (parent.nodeName === "OL") {
                const start = Number(parent.getAttribute("start") || 1);
                marker = `${start + Array.prototype.indexOf.call(parent.children, node)}. `;
            }
            const state = node.getAttribute("data-list");
            const box = state === "checked" ? "[x] " : state === "unchecked" ? "[ ] " : "";
            const body = content
                .replace(/^\n+/, "")
                .replace(/\n+$/, "")
                .replace(/\n/g, `\n${" ".repeat(marker.length)}`)
                .replace(/\n +(?=\n)/g, "\n");
            return marker + box + body + (node.nextSibling ? "\n" : "");
        },
    });
}

// Turndown escapes brackets, which would break alert and footnote marks.
const ESCAPED_ALERT = new RegExp(`^(> ?)\\\\\\[!${ALERT}\\\\\\] *$`, "gim");
const ESCAPED_FOOTNOTE = /\\\[\^([^\]\\\s]+)\\\]/g;

export function finishMarkdown(markdown) {
    return markdown.replace(ESCAPED_ALERT, "$1[!$2]").replace(ESCAPED_FOOTNOTE, "[^$1]");
}

// ── Keeping untouched text ──────────────────────────────────────────────────

const FRONT_MATTER = /^---\n(?=[\w"'-]+[ \t]*:)[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n+|$)/;

/**
 * Splits Markdown into top-level blocks. Each keeps the whitespace that follows
 * it. Returns null when the blocks cannot be located in the text.
 */
function splitBlocks(markdown) {
    const found = [];
    let cursor = 0;
    for (const token of plain.lexer(markdown)) {
        if (token.type === "space") continue;
        const text = token.raw.replace(/\n+$/, "");
        if (!text.trim()) continue;
        const at = markdown.indexOf(text, cursor);
        if (at < 0) return null;
        // Text the lexer swallowed (repeated link definitions) is kept as is.
        const skipped = markdown.slice(cursor, at);
        if (skipped.trim()) found.push({ type: "def", start: cursor + skipped.indexOf(skipped.trim()), text: skipped.trim() });
        found.push({ type: token.type, start: at, text });
        cursor = at + text.length;
    }
    const tail = markdown.slice(cursor);
    if (tail.trim()) found.push({ type: "def", start: cursor + tail.indexOf(tail.trim()), text: tail.trim() });
    return {
        prefix: found.length ? markdown.slice(0, found[0].start) : markdown,
        blocks: found.map((block, i) => {
            const end = block.start + block.text.length;
            const sep = markdown.slice(end, i + 1 < found.length ? found[i + 1].start : markdown.length);
            return { type: block.type, text: block.text, sep };
        }),
    };
}

/** Blocks the editor never shows: they are always carried over unchanged. */
const isInvisible = (block) => block.type === "def" || (block.type === "html" && /^\s*<!--[\s\S]*-->\s*$/.test(block.text));

function renderDocument(markdown, definitions) {
    const html = plain.parse(definitions ? `${markdown}\n\n${definitions}` : markdown);
    return new DOMParser().parseFromString(html, "text/html");
}

/** What a block says, ignoring how it is written; used to pair blocks up. */
function contentKey(block, definitions) {
    const body = renderDocument(block.text, definitions).body;
    const sources = Array.from(body.querySelectorAll("img"), (img) => img.getAttribute("src")).join(" ");
    return `${block.type}|${body.textContent.replace(/\s+/g, "")}|${sources}`;
}

/** The rendered form of some blocks, with differences nobody can see removed. */
function renderedShape(blocks, definitions) {
    const doc = renderDocument(blocks.map((b) => b.text).join("\n\n"), definitions);
    doc.querySelectorAll("li > p").forEach((p) => p.replaceWith(...p.childNodes));
    doc.querySelectorAll("pre code").forEach((code) => { code.textContent = code.textContent.replace(/\n+$/, ""); });
    doc.body.normalize();
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const texts = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node);
    for (const node of texts) {
        if (node.parentElement.closest("pre")) continue;
        node.data = node.data.replace(/[\s ]+/g, " ");
        if (!node.data.trim() && (!node.previousSibling || !node.nextSibling || isBlockElement(node.previousSibling) || isBlockElement(node.nextSibling))) node.remove();
        else {
            if (!node.previousSibling || isBreak(node.previousSibling)) node.data = node.data.replace(/^ /, "");
            if (!node.nextSibling || isBreak(node.nextSibling) || isBlockElement(node.nextSibling)) node.data = node.data.replace(/ $/, "");
        }
    }
    return doc.body.innerHTML.replace(/>\n+</g, "><").trim();
}

const isBreak = (node) => node.nodeName === "BR";
const isBlockElement = (node) => /^(P|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|THEAD|TBODY|TR|TD|TH|H[1-6]|HR|DIV)$/.test(node.nodeName);

/** Longest common subsequence, as a Map from indexes in `a` to indexes in `b`. */
function matchSequences(a, b) {
    const pairs = new Map();
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) { pairs.set(start, start); start++; }
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) pairs.set(--endA, --endB);
    const rows = endA - start;
    const cols = endB - start;
    const table = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
    for (let i = rows - 1; i >= 0; i--) {
        for (let j = cols - 1; j >= 0; j--) {
            table[i][j] = a[start + i] === b[start + j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
        }
    }
    for (let i = 0, j = 0; i < rows && j < cols;) {
        if (a[start + i] === b[start + j]) { pairs.set(start + i, start + j); i++; j++; }
        else if (table[i + 1][j] >= table[i][j + 1]) i++;
        else j++;
    }
    return pairs;
}

/**
 * Pairs the original blocks with the converter's rendering of the unedited
 * document. Identical content pairs one to one; whatever lies between two pairs
 * forms one group.
 */
function alignBlocks(original, converted, definitions) {
    const visible = original.map((block, i) => ({ block, i })).filter(({ block }) => !isInvisible(block));
    const pairs = matchSequences(
        visible.map(({ block }) => contentKey(block, definitions)),
        converted.map((block) => contentKey(block, definitions)),
    );
    const groups = [];
    let o = 0;
    let b = 0;
    const group = (oEnd, bEnd) => {
        if (oEnd > o || bEnd > b) groups.push({ o: [o, oEnd], b: [b, bEnd] });
        o = oEnd;
        b = bEnd;
    };
    for (const [v, converterIndex] of [...pairs].sort((x, y) => x[0] - y[0])) {
        group(visible[v].i, converterIndex);
        group(visible[v].i + 1, converterIndex + 1);
    }
    group(original.length, converted.length);
    return groups;
}

/**
 * `source` is the text the editor is opened with. Load `body` into the editor,
 * pass the converter's output for the untouched document to `start()`, then
 * `merge()` turns any later output into the text to save.
 */
export function createSourcePreserver(source) {
    const bom = source.startsWith("﻿") ? "﻿" : "";
    const normalized = source.slice(bom.length).replace(/\r\n?/g, "\n");
    const frontMatter = normalized.match(FRONT_MATTER)?.[0] ?? "";
    const body = normalized.slice(frontMatter.length);
    const crlf = source.includes("\r\n");
    const original = splitBlocks(body);
    const definitions = original?.blocks.filter((x) => x.type === "def").map((x) => x.text).join("\n") ?? "";
    let baseline = null;
    let converted = null;
    let groups = null;
    const risks = new Map();

    const finish = (text) => {
        const whole = bom + frontMatter + text;
        return crlf ? whole.replace(/\n/g, "\r\n") : whole;
    };

    /** The original text of a group the editor cannot reproduce, otherwise null. */
    function riskOf(group) {
        const key = group.o.join(":");
        if (!risks.has(key)) {
            const before = original.blocks.slice(...group.o).filter((x) => !isInvisible(x));
            const after = converted.blocks.slice(...group.b);
            const faithful = renderedShape(before, definitions) === renderedShape(after, definitions);
            risks.set(key, faithful ? null : before.map((x) => x.text).join("\n\n"));
        }
        return risks.get(key);
    }

    function start(markdown) {
        baseline = markdown;
        converted = splitBlocks(markdown);
        groups = original && converted ? alignBlocks(original.blocks, converted.blocks, definitions) : null;
    }

    function merge(markdown) {
        if (markdown === baseline) return { markdown: source, risks: [] };
        const current = splitBlocks(markdown);
        if (!groups || !current) {
            // Nothing to line up with: save the converter's text, and ask first.
            return { markdown: finish(markdown), risks: [body] };
        }
        const kept = matchSequences(converted.blocks.map((x) => x.text), current.blocks.map((x) => x.text));
        const out = [];
        const found = [];
        let held = [];
        let next = 0;
        let pending = false;
        const fromOriginal = (i) => out.push({ block: original.blocks[i], list: original, i });
        const flush = (end) => {
            for (; next < end; next++) out.push({ block: current.blocks[next], list: current, i: next });
            held.forEach(fromOriginal);
            held = [];
            pending = false;
        };
        for (const group of groups) {
            const [oStart, oEnd] = group.o;
            const [bStart, bEnd] = group.b;
            const indexes = Array.from({ length: oEnd - oStart }, (_, k) => oStart + k);
            if (bStart === bEnd) {
                // Only in the original: the editor never showed it, so keep it.
                if (pending) held.push(...indexes);
                else indexes.forEach(fromOriginal);
                continue;
            }
            const at = Array.from({ length: bEnd - bStart }, (_, k) => kept.get(bStart + k));
            if (at.every((c, k) => c !== undefined && c === at[0] + k)) {
                flush(at[0]);
                indexes.forEach(fromOriginal);
                next = at[0] + at.length;
                continue;
            }
            pending = true;
            held.push(...indexes.filter((i) => isInvisible(original.blocks[i])));
            const risk = riskOf(group);
            if (risk !== null) found.push(risk);
        }
        flush(current.blocks.length);

        let text = original.prefix;
        out.forEach((item, k) => {
            if (k > 0) {
                const prev = out[k - 1];
                const adjacent = prev.list === item.list && prev.i + 1 === item.i;
                text += adjacent ? prev.block.sep : "\n\n";
            }
            text += item.block.text;
        });
        // The file ends as before; a new last block gets a single newline.
        const last = out.at(-1);
        if (last?.list === original && last.i === original.blocks.length - 1) text += last.block.sep;
        else if (last && original.blocks.at(-1)?.sep.includes("\n")) text += "\n";
        return { markdown: finish(text), risks: found };
    }

    return { body, start, merge };
}
