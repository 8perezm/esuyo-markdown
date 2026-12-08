// The table tools work from where cells are on screen and take the first column
// to be the leftmost. These put that right for a right-to-left table.

const isMirrored = (cell) => getComputedStyle(cell.closest("table")).direction === "rtl";

/** `tools` is the editor's quill-table-better module. */
export function mirrorTableTools({ tableMenus, operateLine }) {
    const insert = tableMenus.insertColumn;
    tableMenus.insertColumn = function (cell, offset) {
        if (!isMirrored(cell)) return insert.call(this, cell, offset);
        // Lay the table out the usual way while the column goes in. On screen,
        // "left" of a cell is then after it.
        const table = cell.closest("table");
        const style = table.getAttribute("style");
        table.style.direction = "ltr";
        try {
            insert.call(this, cell, offset ? 0 : 1);
        } finally {
            if (style === null) table.removeAttribute("style");
            else table.setAttribute("style", style);
        }
    };

    const resize = operateLine.setCellLevelRect;
    operateLine.setCellLevelRect = function (cell, clientX) {
        const before = isMirrored(cell) ? cell.previousElementSibling : null;
        if (!before) return resize.call(this, cell, clientX);
        // The edge dragged is shared with the column before, which is the one on
        // its right: move it from that column's side.
        const moved = clientX - cell.getBoundingClientRect().right;
        resize.call(this, before, before.getBoundingClientRect().right - moved);
    };
}
