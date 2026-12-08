// Math written the way GitHub reads it: $x$ within a line, $$ x $$ for a formula
// of its own. The parser hands it on exactly as written, so the editor shows the
// source; only Read mode and print draw it, with KaTeX.

// One "$" opens before a non-space and closes after one, and not before a letter
// or digit, which leaves prices and shell variables alone.
const SINGLE = String.raw`\$(?![\s$])(?:\\.|[^\\$\n])*?(?:\\.|[^\\$\s])\$(?![A-Za-z0-9$])`;
const DOUBLE = String.raw`\$\$(?:\\[\s\S]|[^\\$])+?\$\$`;
const AT_START = new RegExp(`^(?:${DOUBLE}|${SINGLE})`);
const ANYWHERE = new RegExp(String.raw`(?<![A-Za-z0-9\\$])(?:${DOUBLE}|${SINGLE})`, "g");
// A formula on lines of its own. It cannot hold an empty line.
const BLOCK = /^ {0,3}\$\$(?:(?!\n[ \t]*\n|\$\$)[\s\S])+?\$\$[ \t]*(?=\n|$)/;

const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const mathExtensions = [
    {
        name: "mathBlock",
        level: "block",
        start: (src) => src.match(/(?<=\n) {0,3}\$\$/)?.index,
        tokenizer(src) {
            const raw = BLOCK.exec(src)?.[0];
            if (raw) return { type: "mathBlock", raw };
        },
        renderer: ({ raw }) => `<p class="md-math md-math-display">${raw.split("\n").map((line) => escapeHtml(line.trim())).join("<br>")}</p>\n`,
    },
    {
        name: "mathInline",
        level: "inline",
        start: (src) => src.match(/(?<![A-Za-z0-9\\$])\$/)?.index,
        tokenizer(src) {
            const raw = AT_START.exec(src)?.[0];
            if (raw) return { type: "mathInline", raw };
        },
        renderer: ({ raw }) => `<span class="md-math">${escapeHtml(raw)}</span>`,
    },
];

/** Stops the editor's converter escaping what is inside math. */
export function keepMath(turndown) {
    const escape = turndown.escape;
    turndown.escape = (text) => {
        const kept = [];
        const held = text.replace(ANYWHERE, (math) => `\u0000${kept.push(math) - 1}\u0000`);
        return escape.call(turndown, held).replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]);
    };
    turndown.addRule("mathBlock", {
        filter: (node) => node.hasAttribute("data-math"),
        replacement: (content, node) => node.getAttribute("data-math"),
    });
}

const textWithBreaks = (nodes) => [...nodes]
    .map((node) => (node.nodeName === "BR" ? "\n" : node.textContent))
    .join("");

/** Replaces formulas that run over several lines in `run` with holders. */
function holdFormulas(doc, run) {
    const pieces = textWithBreaks(run).split(/(\$\$(?:(?!\$\$)[\s\S])+?\$\$)/);
    const formula = (piece, i) => i % 2 === 1 && piece.includes("\n");
    if (!pieces.some(formula)) return;
    const out = doc.createDocumentFragment();
    pieces.forEach((piece, i) => {
        if (formula(piece, i)) {
            const holder = doc.createElement("span");
            holder.setAttribute("data-math", piece);
            // The converter drops elements with nothing in them.
            holder.textContent = "math";
            out.append(holder);
            return;
        }
        piece.split("\n").forEach((line, n) => {
            if (n) out.append(doc.createElement("br"));
            out.append(line);
        });
    });
    run[0].before(out);
    run.forEach((node) => node.remove());
}

/**
 * Keeps the lines of formulas in the editor's HTML from being escaped, whatever
 * else shares their paragraph.
 */
export function keepMathBlocks(doc) {
    for (const element of doc.querySelectorAll("p, li, blockquote")) {
        let run = [];
        for (const node of [...element.childNodes, null]) {
            if (node && (node.nodeType === Node.TEXT_NODE || node.nodeName === "BR")) {
                run.push(node);
                continue;
            }
            if (run.length) holdFormulas(doc, run);
            run = [];
        }
    }
}

/**
 * Draws the math under `root`, which is HTML already cleaned. What is to be drawn
 * is picked out at once, so `root` may be moved while KaTeX loads.
 */
export async function renderMath(root) {
    // ```math fences are GitHub's other spelling.
    const fenced = [...root.querySelectorAll("pre > code.language-math")].map((code) => {
        const holder = document.createElement("p");
        holder.className = "md-math md-math-display";
        holder.textContent = `$$${code.textContent.trim()}$$`;
        code.parentElement.replaceWith(holder);
        return holder;
    });
    const found = [...new Set([...fenced, ...root.querySelectorAll(".md-math")])];
    if (!found.length) return;
    const [{ default: katex }] = await Promise.all([import("katex"), import("katex/dist/katex.min.css")]);
    for (const element of found) {
        const source = textWithBreaks(element.childNodes).trim();
        const marks = source.startsWith("$$") ? 2 : 1;
        if (!source.startsWith("$")) continue;
        katex.render(source.slice(marks, -marks), element, {
            displayMode: marks === 2,
            throwOnError: false,
            // No links, pictures or raw HTML from a formula, and no runaway macros.
            trust: false,
            strict: "ignore",
            maxExpand: 1000,
            maxSize: 100,
        });
    }
}
