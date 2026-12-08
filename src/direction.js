// Right-to-left text. Each block of a document takes its direction from its own
// first letter. This is for display only: it is never written to a file.

/** Present on every `dir` this module sets, so it can be taken off again. */
const MARK = "data-auto-dir";

const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}‏؜]/u;
// A letter, or one of the invisible marks that force a direction.
const STRONG = /[\p{L}‎‏؜]/u;
// In the editor a callout's marker is ordinary text, and says nothing.
const CALLOUT_MARKER = /\[!(?:note|tip|important|warning|caution)\]/gi;

/** Left to right whatever they hold, or not part of the author's text. */
const SKIPPED = "pre, code, .md-math, .katex, .md-diagram, .ql-code-block-container, .ql-ui, .callout-title, svg, script, style";
const BLOCKS = "p, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, table, td, th, dl, dt, dd, div, details, summary, figcaption";

/** "rtl", "ltr", or null for text with no letters. */
export function directionOf(text) {
    const letter = STRONG.exec(text)?.[0];
    if (!letter) return null;
    return RIGHT_TO_LEFT.test(letter) ? "rtl" : "ltr";
}

/**
 * The elements under `element`, parents first, each with the direction of the
 * first letter in it. One pass, since this runs as the user types.
 */
function scan(element, found) {
    const entry = [element, null];
    found.push(entry);
    for (const child of element.childNodes) {
        let own = null;
        if (child.nodeType === Node.ELEMENT_NODE) {
            if (!child.matches(SKIPPED)) own = scan(child, found);
        } else if (child.nodeType === Node.TEXT_NODE && !entry[1]) {
            own = directionOf(child.data.replace(CALLOUT_MARKER, ""));
        }
        entry[1] ??= own;
    }
    return entry[1];
}

/**
 * Gives the document under `root` its directions. Only blocks that differ from
 * what surrounds them are marked, so a left-to-right document is left alone.
 */
export function applyDirections(root) {
    // Most documents have nothing to do.
    if (!RIGHT_TO_LEFT.test(root.textContent) && !root.querySelector(`[${MARK}]`)) {
        if (root.getAttribute("dir") !== "ltr") root.setAttribute("dir", "ltr");
        return;
    }
    const found = [];
    // Set even when left to right: the interface may run the other way.
    const base = scan(root, found) ?? "ltr";
    if (root.getAttribute("dir") !== base) root.setAttribute("dir", base);
    const shown = new Map([[root, base]]);
    for (const [element, own] of found.slice(1)) {
        const around = shown.get(element.parentElement);
        const marked = element.hasAttribute(MARK);
        // The author's own `dir` stands.
        if (element.matches(BLOCKS) && (marked || !element.hasAttribute("dir"))) {
            if (own && own !== around) {
                if (element.getAttribute("dir") !== own) element.setAttribute("dir", own);
                if (!marked) element.setAttribute(MARK, "");
            } else if (marked) {
                element.removeAttribute("dir");
                element.removeAttribute(MARK);
            }
        }
        shown.set(element, element.getAttribute("dir") ?? around);
    }
}

/** Takes the marks off HTML that is about to be turned back into Markdown. */
export function removeDirections(doc) {
    for (const block of doc.querySelectorAll(`[${MARK}]`)) {
        block.removeAttribute("dir");
        block.removeAttribute(MARK);
    }
}

/** A Quill clipboard matcher: a copied block does not keep its direction. */
export function forgetPastedDirection(node, delta) {
    if (node.hasAttribute(MARK)) {
        for (const op of delta.ops) delete op.attributes?.direction;
    }
    return delta;
}
