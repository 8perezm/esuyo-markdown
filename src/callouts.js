// GitHub-style callouts: a quote whose first line is [!NOTE], [!TIP],
// [!IMPORTANT], [!WARNING] or [!CAUTION]. Only the rendered view changes; the
// editor shows the marker as written.

import { icon } from "./icons.js";

const ICONS = { note: "info", tip: "lightbulb", important: "message", warning: "triangle", caution: "octagon" };
const MARKER = /^\[!(note|tip|important|warning|caution)\][ \t]*(\n|$)/i;

/** Restyles the callouts under `root`, which is HTML already cleaned. */
export function decorateCallouts(root, t) {
    for (const quote of root.querySelectorAll("blockquote")) {
        const first = quote.firstElementChild;
        const text = first?.tagName === "P" ? first.firstChild : null;
        if (text?.nodeType !== Node.TEXT_NODE) continue;
        const match = text.data.match(MARKER);
        if (!match) continue;
        // The marker must have a line to itself.
        const after = text.nextSibling;
        if (!match[2] && after && after.nodeName !== "BR") continue;
        // A quote holding nothing but the marker stays as written.
        const rest = text.data.slice(match[0].length);
        if (!rest.trim() && !after && !first.nextElementSibling) continue;

        text.data = rest;
        if (!match[2] && after) after.remove();
        if (!first.textContent.trim() && !first.firstElementChild) first.remove();

        const kind = match[1].toLowerCase();
        const title = quote.ownerDocument.createElement("p");
        title.className = "callout-title";
        title.innerHTML = icon(ICONS[kind]);
        title.append(t(`callout.${kind}`));
        quote.prepend(title);
        quote.classList.add("callout", `callout-${kind}`);
    }
}
