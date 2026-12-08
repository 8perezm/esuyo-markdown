// Links between the Markdown files of a folder: which files link to one, and
// rewriting those links when it is renamed.

import { Marked } from "marked";
import { linkTo, resolveRelativePath } from "./images.js";
import { mathExtensions } from "./math.js";

const parser = new Marked({ extensions: mathExtensions });

// Where a link's target is written: [a](here), [id]: here and <a href="here">.
const PLACES = [
    /(\]\(\s*)(<[^<>\n]*>|(?:\\.|[^()\s\\]|\([^()\s]*\))+)/g,
    /(^[ \t>]*\[[^\]\n]+\]:[ \t]*)(<[^<>\n]*>|\S+)/gm,
    /(<a\s[^<>]*?(?<![\w-])href\s*=\s*["'])([^"'<>]*)/gi,
];

const unescape = (text) => text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);

/** True when changing this text changes where a link goes and nothing else. */
function isLink(markdown, place) {
    const changed = markdown.slice(0, place.start) + "esuyo-probe.md" + markdown.slice(place.start + place.text.length);
    const [before, after] = [parser.parse(markdown), parser.parse(changed)];
    const withoutTargets = (html) => html.replace(/(<a\b[^>]*?\shref=)("[^"]*"|'[^']*')/gi, "$1");
    // Text that only looks like a link, such as in code, shows up as a change.
    return before !== after && withoutTargets(before) === withoutTargets(after);
}

/** Where `markdown`, the document at `from`, links to the file `target`. */
function linksTo(markdown, from, folder, target) {
    const found = [];
    for (const pattern of PLACES) {
        for (const match of markdown.matchAll(pattern)) {
            const angled = match[2].startsWith("<");
            const place = {
                start: match.index + match[1].length + (angled ? 1 : 0),
                text: angled ? match[2].slice(1, -1) : match[2],
                angled,
            };
            if (resolveRelativePath(unescape(place.text), from, folder) === target && isLink(markdown, place)) found.push(place);
        }
    }
    return found;
}

/**
 * `markdown` with its links to `oldPath` pointing at `newPath`, a new name in
 * the same folder. Nothing else changes.
 */
export function retarget(markdown, from, folder, oldPath, newPath) {
    let out = markdown;
    for (const place of linksTo(markdown, from, folder, oldPath).sort((a, b) => b.start - a.start)) {
        const [path] = place.text.split(/[?#]/);
        const parent = path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
        const name = place.angled ? nameOf(newPath) : linkTo(nameOf(newPath));
        out = out.slice(0, place.start) + parent + name + place.text.slice(path.length) + out.slice(place.start + place.text.length);
    }
    return out;
}

/**
 * Which files of a folder link to one of them. The files are read once, until
 * `invalidate()` says they may have changed; `update()` takes a file just saved.
 */
export function createBacklinks({ read }) {
    let texts = null;

    async function readAll(paths) {
        const all = new Map();
        for (let i = 0; i < paths.length; i += 20) {
            await Promise.all(paths.slice(i, i + 20).map(async (path) => {
                // A file that cannot be read cannot be shown to link anywhere.
                try { all.set(path, await read(path)); } catch { /* skip */ }
            }));
        }
        return all;
    }

    return {
        invalidate() {
            texts = null;
        },
        update(path, text) {
            texts?.then((all) => { if (all.has(path)) all.set(path, text); });
        },
        /** The paths among `paths` of the other files that link to `target`. */
        async find(paths, target, folder) {
            texts ||= readAll(paths);
            const all = await texts;
            const name = nameOf(target);
            return paths.filter((path) => {
                const text = path !== target && all.get(path);
                // Parsing is the slow part: skip files that cannot name it.
                return !!text && (text.includes(name) || text.includes("%")) && linksTo(text, path, folder, target).length > 0;
            });
        },
    };
}
