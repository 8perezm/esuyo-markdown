// ```mermaid fences, drawn in Read mode and print. The drawing is shown as an
// image, so nothing in a diagram can run, restyle the app or load anything.

const FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';
// What a diagram may not change with its own %%{init}%% line.
const LOCKED = [
    "secure", "securityLevel", "startOnLoad", "maxTextSize", "maxEdges", "suppressErrorRendering",
    "dompurifyConfig", "themeCSS", "fontFamily", "htmlLabels",
];

// Drawings already made, by theme and source.
const drawings = new Map();
// Mermaid's settings are global, so one drawing at a time.
let queue = Promise.resolve();
let count = 0;

async function toImage(source, theme) {
    const { default: mermaid } = await import("mermaid");
    mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: theme === "dark" ? "dark" : "default",
        fontFamily: FONT,
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        suppressErrorRendering: true,
        secure: LOCKED,
    });
    const { svg } = await mermaid.render(`mermaid-drawing-${++count}`, source);
    // Parsed as HTML, which forgives what labels may hold, then written as XML.
    const drawing = new DOMParser().parseFromString(svg, "text/html").querySelector("svg");
    const [, , width, height] = (drawing.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
    if (width && height) {
        drawing.setAttribute("width", Math.ceil(width));
        drawing.setAttribute("height", Math.ceil(height));
        drawing.style.maxWidth = "";
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(drawing))}`;
}

function drawingFor(source, theme) {
    const key = `${theme}\n${source}`;
    if (!drawings.has(key)) {
        const made = queue.then(() => toImage(source, theme));
        queue = made.catch(() => {});
        drawings.set(key, made);
        if (drawings.size > 100) drawings.delete(drawings.keys().next().value);
    }
    return drawings.get(key);
}

async function draw(figure, theme, t) {
    const source = figure.dataset.source;
    figure.dataset.theme = theme;
    try {
        const image = document.createElement("img");
        image.src = await drawingFor(source, theme);
        image.alt = t("diagram.alt");
        await image.decode();
        // The theme may have changed while this was being drawn.
        if (figure.dataset.theme === theme) figure.replaceChildren(image);
    } catch (error) {
        console.warn("Could not draw a diagram:", error);
        if (figure.querySelector(".diagram-error")) return;
        const note = document.createElement("p");
        note.className = "diagram-error";
        note.textContent = t("diagram.error");
        figure.append(note);
    }
}

/**
 * Draws the diagrams under `root`, which is HTML already cleaned, and again those
 * drawn for another theme. What is to be drawn is picked out at once, so `root`
 * may be moved meanwhile. The source shows until its drawing is ready.
 */
export function renderDiagrams(root, theme, t) {
    for (const code of root.querySelectorAll("pre > code.language-mermaid")) {
        const figure = document.createElement("div");
        figure.className = "md-diagram";
        figure.dataset.source = code.textContent;
        code.parentElement.replaceWith(figure);
        figure.append(code.parentElement);
    }
    const stale = [...root.querySelectorAll(".md-diagram[data-source]")].filter((figure) => figure.dataset.theme !== theme);
    return Promise.all(stale.map((figure) => draw(figure, theme, t)));
}
