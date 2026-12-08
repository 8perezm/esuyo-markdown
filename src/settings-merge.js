// Several windows share settings.json. Each one writes only what it changed
// itself, so a window that has been open a while does not put old values back.

/** Equal in value, whatever order the keys are in. */
function same(a, b) {
    const text = (value) => JSON.stringify(value, (key, item) =>
        item && typeof item === "object" && !Array.isArray(item)
            ? Object.fromEntries(Object.keys(item).sort().map((k) => [k, item[k]]))
            : item);
    return text(a) === text(b);
}

function mergeKeys(onDisk, base, mine) {
    const merged = { ...onDisk };
    for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
        if (same(base[key], mine[key])) continue;
        if (mine[key] === undefined) delete merged[key];
        else merged[key] = mine[key];
    }
    return merged;
}

/**
 * `base` is what this window last read or wrote, `mine` is what it holds now.
 * Open tabs are merged folder by folder.
 */
export function mergeSettings(onDisk, base, mine) {
    return {
        ...mergeKeys(onDisk, base, mine),
        folder_tabs: mergeKeys(onDisk.folder_tabs || {}, base.folder_tabs || {}, mine.folder_tabs || {}),
    };
}
