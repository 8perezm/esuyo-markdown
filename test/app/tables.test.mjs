// Tables in Read mode: short columns (a date, "ID", "Status") must not be
// starved by a long-note column, and a table too wide for the page scrolls
// inside its wrapper instead of squishing or stretching the page.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApp } from "./harness.mjs";

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const SETTINGS_TABLE = `# Settings

| Setting | Value | Since | Owner's words / note |
|---|---|---|---|
| Target number of live workers | 6 | 2026-12-18 | Kanban CLI worker done 14:19 (\`tools/kanban\`), back to 6 (owner: 7 only until it was completed). Before: 7 until the docs split was done; merged \`a07e4e54\` 2026-12-18 11:55 UTC, back to 6. (was 7, before that 6 from 2026-12-17: "Increase sub agents to 6. Maintain 6 live sub agents at all times.") |
| Main model for building | \`opencode-go/muse-ember-1.1\` (#high normal, #xhigh hardest) | 2026-12-17 | "Use Ember for most of the work" |
`;

const REQUIREMENTS_TABLE = `# Requirements

| ID | requirement | Status | evidence (file + key number) |
|---|---|---|---|
| R1 | Splitter tool (\`split_rs.py\` or Rust \`syn\` tool): parse top-level items; write module folder with \`mod.rs\` + re-exports preserving all paths; visibility edits machine-readable; handle impl splits, \`#[cfg]\`, macros before first use, \`use\` via \`use super::*\`, \`#[cfg(test)]\` mod tests → own tests.rs | DONE | \`tools/restructure/split_rs.py\`; unit tests \`tools/restructure/tests/test_split_rs.py\` 16 tests OK; 8 server dry runs compiled (below) |
`;

/** Line count of an element's text, and its rendered width, in the page. */
const layout = (selector) => app.run((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set([...range.getClientRects()].filter((r) => r.height > 0).map((r) => Math.round(r.top)));
    return { width: el.getBoundingClientRect().width, lines: tops.size };
}, selector);

describe("tables in Read mode", () => {
    test("a date column beside a long note keeps its header on one line", async () => {
        await app.open({ "t.md": SETTINGS_TABLE }, "t.md", { page_width: "wide" });
        const since = await layout("th:nth-of-type(3)");
        assert.equal(since.lines, 1, `"Since" header wrapped over ${since.lines} lines at ${since.width}px`);
        assert.ok(since.width >= 60, `"Since" column starved to ${since.width}px`);
        const date = await layout("tbody tr:first-child td:nth-of-type(3)");
        assert.ok(date.lines <= 2, `the date broke over ${date.lines} lines`);
    });

    test("ID and Status columns do not wrap letter by letter", async () => {
        await app.open({ "t.md": REQUIREMENTS_TABLE }, "t.md", { page_width: "wide" });
        for (const selector of ["th:nth-of-type(1)", "th:nth-of-type(3)"]) {
            const header = await layout(selector);
            assert.equal(header.lines, 1, `${selector} wrapped over ${header.lines} lines`);
        }
        const status = await layout("tbody tr:first-child td:nth-of-type(3)");
        assert.equal(status.lines, 1, `"DONE" broke over ${status.lines} lines`);
    });

    test("every table sits in a wrapper that scrolls instead of the page", async () => {
        const wide = `# Wide

| Alpha | Bravo | Charlie | Delta | Echo | Foxtrot | Golf | Hotel | India | Juliett | Kilo | Lima |
|---|---|---|---|---|---|---|---|---|---|---|---|
| configuration | documentation | implementation | performance | architecture | infrastructure | authentication | authorization | transformation | instrumentation | parameterization | reconciliation |
`;
        await app.open({ "t.md": wide }, "t.md", { page_width: "wide" });
        const wrap = await app.run(() => {
            const el = document.querySelector(".md-table-wrap");
            return el && { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, inWrap: !!el.querySelector("table") };
        });
        assert.ok(wrap?.inWrap, "the table is not inside .md-table-wrap");
        assert.ok(wrap.scrollWidth > wrap.clientWidth, "the wide table does not overflow its wrapper");
        const page = await app.run(() => {
            const el = document.querySelector("#rendered-content");
            return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
        });
        assert.ok(page.scrollWidth <= page.clientWidth + 1, "the page itself gained a horizontal scrollbar");
    });
});
