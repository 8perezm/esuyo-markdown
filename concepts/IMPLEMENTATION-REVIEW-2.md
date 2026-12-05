# Second review: fixes to the `IMPLEMENTATION-PROMPT.md` implementation

Reviewed commit `d97a00c` ("Fix implementation-review findings across the UI redesign") on branch `6_ui`, against `964bc47`, the state covered by [IMPLEMENTATION-REVIEW.md](IMPLEMENTATION-REVIEW.md).
Review date: 2026-12-05. No source files were changed.

## Score: 5 / 10 (was 3 / 10)

**Still not ready to merge.** Most of the earlier findings really are fixed, and the app is far more usable. But the brief's first rule, "never lose user edits", still fails in reproducible ways, one headline fix does not work at all although the commit message says it does, and the fix commit broke things that worked before.

| Area | Before | Now | Summary |
|---|---|---|---|
| Build and repo hygiene | 8 | 8 | Builds clean; everything is in one large fix commit |
| Visual match to concepts | 6 | 6 | Block menu no longer stuck open, but the formatting bar is still mis-laid out |
| i18n | 4 | 8 | Placeholders and menu bar fixed; new strings are translated |
| Features working as specified | 3 | 5 | Many repaired; font family, Reveal and accepting a new file name are broken |
| Data safety | 1 | 4 | The common paths are now safe; three ways to lose text or external edits remain |
| Accessibility and keyboard | 3 | 6 | Large improvement; some arrow-key paths and the Settings page shortcuts fail |

### Earlier findings at a glance

| Severity | Fixed | Partly | Not fixed | Removed instead |
|---|---|---|---|---|
| Critical (7) | 6 | 1 | 0 | 0 |
| High (14) | 9 | 4 | 1 | 0 |
| Medium (18) | 15 | 2 | 0 | 1 |

## How this was checked

- `npm run build`: **passes** (large-chunk warning only).
- `cargo check` with `stable-x86_64-pc-windows-gnu`: **passes with no warnings**.
- i18n scripts over all 75 dictionaries: 302 English keys, 0 missing, 0 extra, 0 placeholder mismatches. The only plural gaps are `titleMany_zero` in `cy` and `lv`, as before.
- Ran the real app (`tauri dev`) under the separate identifier `com.esuyo.markdown.review` and drove it over the WebView2 debugging port against a throwaway folder.
- To reach cases that are hard to time or need a native dialog, I delayed the `write_file` IPC call by 2.5 s (R1), supplied the Save As dialog's answer (R10), and closed the window through Windows (R4).
- Read the whole non-dictionary diff, apart from the binary fonts.

Tags: **[Reproduced]** means seen in the running app or by script. **[Code]** means found by reading only. Line numbers are as of `d97a00c`.

---

## Critical: data loss, or the app cannot be closed

### R1. Text typed while a save is in progress is marked saved, then lost [Reproduced]
`src/main.js:456`–`466` (`saveTabToDisk`)

The Markdown is captured before the write. When the write returns, `tab.dirty = false` is set unconditionally.

Steps: type "BEFORE" → Ctrl+S → type "DURING" before the write finishes.
Result: the editor shows both, the file has only "BEFORE", the status says **Saved**, and closing the tab gives **no prompt**. Auto-save does not catch it, because the tab is no longer dirty.

The window is small on a fast local disk and larger on network or cloud-synced folders. The first review noted this from the code; it was not addressed.
**Fix:** keep a per-tab revision counter, and clear `dirty` only if it has not moved since the text was captured.

### R2. Auto-save overwrites an external change that arrives while a dialog is open [Reproduced]
`src/main.js:3087` (event queued), flushed only from `updateStatusBar`

Events arriving during a dialog are now queued, but closing most dialogs does not flush the queue. The pending auto-save then runs first.

Reproduced twice, with auto-save on and a dirty tab: change the file externally while (a) the "Save changes?" dialog is open, then press **Cancel**; (b) the Keyboard shortcuts dialog is open, then close it. Both times the external version was overwritten, with no info bar.
The same test with the Settings page behaves correctly.
**Fix:** mark the tab as externally changed when the event arrives, before queueing it, and flush from every dialog close.

### R3. "Interval" auto-save still overwrites while the info bar is asking [Reproduced]
`src/main.js:2979` (`autoSaveDirtyTabs`)

Only the after-delay path checks `externalChangePending`. In interval mode the "changed outside Esuyo" bar was still on screen 66 s later and the external version had been replaced. "Reload" would then reload your own text.

### R4. The window can become impossible to close [Reproduced]
`src/main.js:3252`–`3255`, `:692` (`showDirtyDialog`)

`menuBar.handleKey` runs before the new `anyDialogOpen()` guard, so Alt+F still opens the File menu *behind* the modal dialog, with focus in it.

Steps: dirty tab → close the window → Alt+F → arrow to **Close tab** → Enter → **Cancel**.
Result: every later close request does nothing. The first dialog's promise was replaced and never resolves, so `closeDialogOpen` stays true. The user has to kill the process.
**Fix:** block menu mnemonics while a dialog is open, and make `showDirtyDialog` refuse to replace a pending dialog.

---

## High

### R5. Choosing a font family does nothing, for all three fonts [Reproduced] (earlier H5: not fixed, now worse)
`src/settings-page.js:204`, `:209`–`:211`

`bindFontSelect` is now passed `"default_font"` and then appends `_font` again, so it writes `default_font_font`, `header_font_font` and `code_font_font`. Choosing Lora, Playfair Display and Fira Code left all three settings, the document and the dropdowns (on reopening) unchanged.

Font **sizes** are fixed. The **code** font family, which worked before this commit, is now broken as well. The commit message lists "font keys" as restored.
**Fix:** pass the setting key through unchanged at line 204.

### R6. Reveal in File Explorer opens the wrong folder [Reproduced] (regression)
`src-tauri/src/lib.rs:620`

The new `format!("/select,\"{}\"", path)` puts quotes inside an argument that Rust then escapes, which Explorer cannot parse. For `zzrev-alpha.md` it opened the **Desktop**; for a name with spaces it opened **Documents**. The previous unquoted command line opened the right folder with the file selected (checked directly for a path without spaces).
**Fix:** use `std::os::windows::process::CommandExt::raw_arg` for the quoted form.

### R7. Accepting a name without changing it is an error [Reproduced] (regression)
`src/main.js:1934` (`renameFile`)

The old "name unchanged" check was replaced with `file.path === to`. On Windows `file.path` has backslashes and `to` has forward slashes, so they never match, and the next check reports "A file with that name already exists."

- **Ctrl+N → Enter** (keep "Untitled"): error, and the file does not open in Edit. This is the main new-file flow in the brief.
- **Duplicate → Enter** (keep "name copy"): the same error.
- **F2 → Enter** with no change: the same error.

**Fix:** compare `clean === basename(file.path)`, or normalise both paths.

### R8. Main shortcuts are dead on the Settings page [Reproduced] (regression)
`src/main.js:686`, `:3255`

`anyDialogOpen()` includes the Settings page, and the dispatcher now returns early. Ctrl+S (with a dirty tab), Ctrl+0, Ctrl+−, Ctrl+P and Ctrl+Shift+P did nothing. Rule 6 says these should work everywhere.
The keys are also no longer `preventDefault`-ed there or over dialogs, so WebView2's own print, save-page or zoom behaviour may take over. I could not confirm that last part with synthetic key events.

### R9. The formatting bar is still mis-laid out; the block-style picker is unreadable [Reproduced, screenshot] (earlier H6: partly fixed)
`src/style.css:2959`–`2975`

The menu now hides correctly. Quill's toolbar rule still forces every button in it to 28 × 24 px with `float: left`. The "Paragraph" label overlaps the Undo button, the bar wraps onto a second row, and the open menu prints its six items on top of each other.
**Fix:** override width, height and float for `.block-btn` and `.block-menu button` with a selector that beats `.ql-snow`.

### R10. "Keep mine" hides every later external change until you save [Reproduced] (earlier C7: partly fixed)
`src/main.js:3091`

With auto-save off: Keep mine, then a second external change. No bar appeared, and Ctrl+S overwrote it. The new code comment says the opposite ("Acknowledge only this change; a later one must be reported"). The flag is now cleared on save, so the permanent version of this bug is gone.

---

## Medium

| # | Finding | Evidence |
|---|---|---|
| R11 | **Save As removes the original file from the sidebar**, both inside and outside the root, although it is still on disk (`main.js:2824` and the branch above it). The list entry is moved or dropped instead of rescanning. (Earlier M11: partly fixed; the saved-as tab now survives.) | Reproduced |
| R12 | **Ctrl+S on a clean tab can rewrite an untouched file.** After Edit → Read with no typing, the Turndown draft is kept (`main.js:1029`). Ctrl+S then wrote it: a setext heading became `#`, list markers changed and two lines were joined into one. The false dirty flag (H12) is fixed. | Reproduced |
| R13 | **Tab strip arrow keys work once.** Activating a tab re-renders the strip, so the following `focus()` hits a detached element and focus drops to `<body>` (`main.js:395`). | Reproduced |
| R14 | **The mode switch cannot be walked with arrow keys.** Right from Read selects Edit and focus jumps into the editor, so Source is never reached that way (`main.js:2892`). | Reproduced |
| R15 | **Deleting a dirty file asks "Discard changes to …?"** with Discard / Keep editing. It does not say the file is about to go to the Recycle Bin. Data is protected; the wording misleads. | Reproduced (screenshot) |
| R16 | **Close folder does not stick.** After restart the closed folder is opened again by the new startup restore. | Reproduced |

## Low

- Start-page recent entries still run the name and path together ("fxC:/Users/…"); the new CSS at `style.css:2990` has no visible effect. [Reproduced]
- Focus drops to `<body>` after deleting from the flat file list with Del. [Reproduced]
- A submenu opens on hover and then **closes** when its parent item is clicked. [Reproduced]
- Find… and Replace… were removed from the Edit menu, although the brief says to use the concept's items. The note says Ctrl+F / Ctrl+H are left to the WebView; it offers no replace, and I did not verify find. [Code]
- Ctrl+E, Ctrl+/ and Ctrl+1–3 now fire from any text field, including the filter box. This solves the old one-way problem but is wider than rule 6; limiting it to the editor would be enough. [Code]
- 39 keys in `en.js` are unreferenced (was about 30). [Reproduced: script]
- `docs/concepts-differences.md` is partly wrong: tabs cannot be "reordered" with the keyboard (arrows only switch), and Merriweather ships no Greek subsets and JetBrains Mono no Greek Extended, although the note says all three families have both. It also records the outlined Save button as a choice, while the brief says Save is primary. [Code]
- `README.md` screenshots are still the old ones (acknowledged in the new note). There are still no phase reports.

---

## Status of every earlier finding

| ID | Short name | Status | Note |
|---|---|---|---|
| C1 | Read → Edit round trip loses text | **Fixed** | Reproduced old steps; both words saved |
| C2 | One Del deletes two files | **Fixed** | |
| C3 | Del anywhere deletes the document | **Fixed** | Also checked on Settings |
| C4 | Rename moves files out of folder | **Fixed** | Subfolder, case-only and dirty renames work; but see R7 |
| C5 | Close others / to the right lose work | **Fixed** | Dialog shown (to the right: code) |
| C6 | Delete drops unsaved edits | **Fixed** | See R15 |
| C7 | External changes overwritten | **Partly** | R2, R3, R10 |
| H1 | Fresh-install defaults | **Fixed** | |
| H2 | New file button | **Fixed** | |
| H3 | Filter box | **Fixed** | List and tree |
| H4 | Settings Back | **Fixed** | |
| H5 | Font settings | **Not fixed** | R5 |
| H6 | Block menu / hidden outline | **Partly** | R9 |
| H7 | New file opens in Edit | **Partly** | Works with a typed name; fails with the suggested one (R7) |
| H8 | Start page at launch | **Fixed** | |
| H9 | Broken placeholders | **Fixed** | 0 mismatches |
| H10 | Menu bar localisation | **Fixed** | Stored `es`, live switch to `de` |
| H11 | Auto-save debounce | **Partly** | Debounce and rescheduling fixed; in-flight save remains (R1) |
| H12 | False dirty flag | **Fixed** | See R12 |
| H13 | Stuck "Saving…" | **Fixed** | |
| H14 | Keyboard accessibility | **Partly** | Lists, tree roles, recents, context Esc and dialog trap work; R13, R14 |
| M1 | Shortcuts over dialogs | **Partly** | Palette blocked; menu path remains (R4) |
| M2 | File → Exit | **Fixed** | App exited |
| M3 | Ctrl+K Ctrl+S | **Fixed** | |
| M4 | Ctrl+1–3, zoom, Ctrl+Shift+Tab | **Fixed** | |
| M5 | Ctrl+E from the editor | **Fixed** | See Low |
| M6 | Menu keyboard | **Fixed** | |
| M7 | Find/Replace stubs | **Removed** | See Low |
| M8 | Slow `start_watching` | **Fixed** | About 1 s on this repo (was 12.8 s, possibly colder cache); other commands answered in 4 ms meanwhile |
| M9 | Undo delete | **Fixed** | Same path deleted twice restores; narrower fallback read in code. macOS still has no restore |
| M10 | Externally deleted dirty tab | **Fixed** | Draft stays visible |
| M11 | Save As | **Partly** | R11 |
| M12 | Find a setting | **Fixed** | |
| M13 | Startup restore, language hint | **Fixed** | See R16 |
| M14 | Recent files first | **Fixed** | |
| M15 | Word count | **Fixed** | |
| M16 | Rename validation | **Fixed** | Case-only reproduced; extension and reserved names read in code |
| M17 | GitHub links | **Fixed** | Code |
| M18 | Font subsets | **Fixed** | Files present and valid WOFF2; see Low for the note |

Of the earlier Low items, the hard-coded English strings, dead code, disabled-item styling and outline-in-code-fence problems are fixed. Unused keys, start-page layout and screenshots are not, and Reveal in File Explorer went from suspect to broken (R6).

---

## Scorecard against the brief

| Item | Status |
|---|---|
| **Rule 1** never lose edits | **Fail** (R1, R2, R3, R10) |
| Rule 2 i18n | **Pass** apart from unused keys |
| Rule 3 settings compatibility | **Pass** (fresh install and old file checked) |
| Rule 4 commands registered | Pass |
| Rule 5 accessibility | Partial (R13, R14) |
| Rule 6 shortcuts in fields | Partial (R4, R8) |
| Rule 7 / 8 modules, no framework | Pass, though `main.js` has grown again |
| P1.1–P1.2 Cancel, arrow keys | Done |
| P1.3 keyboard menus | Done |
| P1.4–P1.5 dialogs | Done |
| P1.6–P1.7 `notify()`, no re-rooting | Done |
| P1.8 fonts bundled | Done |
| P1.9 system theme | Done |
| P2.1 mode switch | Mostly (R12, R14) |
| P2.2 formatting bar | **Broken layout** (R9) |
| P2.3–P2.4 status bar, auto-save | Partial (R1, R3) |
| P2.5 tabs | Mostly (R13); Reveal broken (R6) |
| P2.6 sidebar | Done |
| P2.7–P2.8 file operations, new file | **Partial** (R6, R7) |
| P2.9 tree keys | Done |
| P2.10 start page | Mostly (layout) |
| P2.11 settings page | **Partial** (R5, R8) |
| P3.1–P3.2 registry, menu bar | Mostly (R4, Find/Replace) |
| P3.3 palette | Done |
| P3.4 title bar | Native fallback, now documented; I saw no evidence of a Snap Layouts attempt |
| P3.5 file watching | **Partial and still unsafe** (R2, R3, R10) |
| P3.6 shortcuts dialog | Done |
| Verification and reporting | Weak: see below |

## What was done well

- Most of the worst bugs are properly fixed. The brief's core data checks now pass: edits survive Read → Source → Edit → Read, Save, Don't save and Cancel behave correctly, and quitting with two dirty tabs shows the multi-file dialog.
- Translation repair is thorough: no placeholder mismatches, and none of the new strings is an English copy (spot-read in `es`, `de`, `fr`, `ja`, `th`, `sw`).
- A table plus fenced code block still survives Edit → Source → Read.
- An old `settings.json` loads correctly, "System" theme follows changes, and default fonts make no remote requests.
- A stale recent folder at startup fails quietly and keeps its saved tabs.
- Moving the file watcher off the main thread was the right fix.

## Verdict on the process

The commit message says the work was verified with "browser smoke tests and npx tauri dev" and lists "font keys" as restored. Choosing a font, pressing Enter after New file, opening the block-style menu and using Reveal in File Explorer each show a fault within seconds, so those paths were evidently not exercised. Several fixes were made at one call site without checking sibling paths (interval auto-save, other dialogs, the menu mnemonics).

## Recommended fix order

1. **Data and process safety:** R1, R2, R3, R4, R10.
2. **Small, high-value regressions:** R5, R7, R6 (each is a few lines).
3. R8 and R9.
4. R11–R16, then the Low list.
5. Run the brief's "How to verify each phase" list by hand, including every settings control and every context-menu item, and record the results.

## Not verified

The native folder picker and the native Save As dialog itself, Reveal for folders, macOS and Linux behaviour, offline mode with the network physically disabled, WebView2's own Ctrl+F / Ctrl+P handling with real keystrokes, the `.gitignore` toggle with watching, spell check, page width, the Markdown style options, the `images/` folder, and translation quality beyond the checks above.

## Test leftovers

Testing sent more throwaway files named `zzrev-*.md` to your Recycle Bin; they are safe to delete. The Reveal test briefly opened a few File Explorer windows, which were closed again. The temporary app data for `com.esuyo.markdown.review` and the processes started for testing were removed.
