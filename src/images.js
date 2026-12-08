// Pictures stored with a document. The page cannot load files from disk itself,
// so the backend reads them and they are shown through blob: URLs. The path as
// written stays in `data-document-src`, and is what gets saved.

const KEEP = "data-document-src";
/** Loaded by the browser itself. */
const REMOTE = /^(https?:|data:|\/\/)/i;
const TYPES = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
    bmp: "image/bmp", svg: "image/svg+xml", avif: "image/avif", ico: "image/x-icon",
};
/** The kinds that can be pasted or dropped, with the extension each gets. */
export const ADDABLE = {
    "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp",
};

const extensionOf = (path) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();

/**
 * The file a relative link or picture points at, or null when it is not a path.
 * A leading "/" means the top of the open folder, as on GitHub.
 */
export function resolveRelativePath(src, documentPath, folder) {
    if (!src || !documentPath || /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src)) return null;
    let target = src.split(/[?#]/)[0].replace(/\\/g, "/");
    try { target = decodeURIComponent(target); } catch { /* keep as written */ }
    const split = (path) => path.replace(/\\/g, "/").replace(/\/$/, "").split("/");
    let parts = split(documentPath).slice(0, -1);
    if (target.startsWith("/")) {
        if (!folder) return null;
        parts = split(folder);
    }
    for (const part of target.split("/")) {
        if (!part || part === ".") continue;
        if (part !== "..") parts.push(part);
        else if (parts.length > 1) parts.pop();
        else return null;
    }
    return parts.join("/");
}

/**
 * What Save As has to copy for the pictures to still show: `copy` holds their
 * paths relative to the document, `lost` counts those outside its folder.
 */
export function picturesToCopy(sources, oldPath, newPath, folder) {
    const home = oldPath.replace(/\\/g, "/").replace(/[^/]*$/, "");
    const copy = new Set();
    let lost = 0;
    for (const src of sources) {
        const before = resolveRelativePath(src, oldPath, folder);
        if (!before || before === resolveRelativePath(src, newPath, folder)) continue;
        if (before.startsWith(home)) copy.add(before.slice(home.length));
        else lost += 1;
    }
    return { copy: [...copy], lost };
}

/** A file name as a Markdown link target: only what would break it is encoded. */
export function linkTo(name) {
    return name.replace(/[ ()<>#?%[\]]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()}`);
}

/** The file name to ask for. A clipboard picture is named after its document. */
export function nameFor(file, documentName) {
    const extension = ADDABLE[file.type];
    const clean = (text) => text.replace(/[\u0000-\u001f<>:"/\\|?*]/g, "-").replace(/^\.+/, "").trim();
    let stem = clean((file.name || "").replace(/\.[^.]*$/, "")).replace(/[. ]+$/, "");
    if (!stem || /^image$/i.test(stem)) {
        stem = `${clean(documentName.replace(/\.(md|markdown)$/i, ""))}-image`;
    }
    // The backend limits names by their length in bytes.
    while (new TextEncoder().encode(stem).length > 150) stem = stem.slice(0, -1);
    stem = stem.replace(/[. ]+$/, "");
    if (!stem || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) stem = "image";
    return `${stem}.${extension}`;
}

export function createImages({ invoke }) {
    // path → { url: Promise<string|null>, ready: string|null, stale: boolean }
    const cache = new Map();

    function load(path) {
        const known = cache.get(path);
        if (known && !known.stale) return known;
        const entry = { ready: null, stale: false };
        entry.url = invoke("read_image", { path })
            .then((bytes) => {
                entry.ready = URL.createObjectURL(new Blob([bytes], { type: TYPES[extensionOf(path)] }));
                // The old copy may still be on screen for a moment.
                if (known?.ready) setTimeout(() => URL.revokeObjectURL(known.ready), 10000);
                return entry.ready;
            })
            .catch((error) => {
                console.warn("Could not load a picture:", error);
                cache.delete(path);
                return null;
            });
        cache.set(path, entry);
        return entry;
    }

    /** Sets one <img>'s source. Resolves once it has loaded or failed. */
    function show(img, context) {
        const written = img.getAttribute(KEEP);
        const path = context && resolveRelativePath(written, context.path, context.folder);
        if (!path) {
            if (context) img.setAttribute("src", "data:,");
            return Promise.resolve();
        }
        const entry = load(path);
        const apply = (url) => {
            const next = url || "data:,";
            if (img.getAttribute("src") !== next) img.setAttribute("src", next);
            return img.decode().catch(() => {});
        };
        // A picture already loaded goes in at once, so the page does not jump.
        return entry.ready ? apply(entry.ready) : entry.url.then(apply);
    }

    /**
     * Loads the local pictures under `root`, which should not be in the page
     * yet: there their paths would be requested from the app itself.
     */
    function fill(root, context) {
        const waiting = [];
        for (const img of root.querySelectorAll("img[src]")) {
            const src = img.getAttribute("src");
            if (REMOTE.test(src)) continue;
            img.setAttribute(KEEP, src);
            img.removeAttribute("src");
            img.removeAttribute("srcset");
            waiting.push(show(img, context));
        }
        return waiting.length ? Promise.all(waiting) : null;
    }

    /** Loads the pictures an editor has added since the last call. */
    function hydrate(root, context) {
        for (const img of root.querySelectorAll(`img[${KEEP}]:not([src])`)) show(img, context);
    }

    return {
        fill,
        hydrate,
        /** Read files again the next time they are shown. */
        refresh() { for (const entry of cache.values()) entry.stale = true; },
        /** Saves a pasted or dropped picture; returns the link to write. */
        async add(file, documentPath, documentName) {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const name = await invoke("save_image", bytes, {
                headers: {
                    "x-document": encodeURIComponent(documentPath),
                    "x-name": encodeURIComponent(nameFor(file, documentName)),
                },
            });
            return linkTo(name);
        },
    };
}

/**
 * Quill's own picture format only keeps web addresses everywhere: on macOS and
 * Linux it would turn a relative path into "//:0".
 */
export function registerEditorImage(Quill) {
    const Image = Quill.import("formats/image");

    class DocumentImage extends Image {
        static create(value) {
            if (typeof value !== "string" || REMOTE.test(value)) return super.create(value);
            const node = super.create();
            node.setAttribute(KEEP, value);
            return node;
        }

        static value(node) {
            return node.getAttribute(KEEP) ?? node.getAttribute("src");
        }

        /** What the editor hands to Turndown and to the clipboard. */
        html() {
            // Copied into a detached document, so the path is never requested.
            const copy = document.implementation.createHTMLDocument("").importNode(this.domNode);
            const written = copy.getAttribute(KEEP);
            if (written !== null) {
                copy.removeAttribute(KEEP);
                copy.setAttribute("src", written);
            }
            return copy.outerHTML;
        }
    }

    Quill.register(DocumentImage, true);
}
