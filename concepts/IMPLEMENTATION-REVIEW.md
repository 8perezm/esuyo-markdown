# Review: implementation of `IMPLEMENTATION-PROMPT.md`

Reviewed commits `0595563` (phase 1), `0711a3d` (phase 2) and `964bc47` (phase 3) on branch `6_ui`, against base `afb2300`.
Review date: 2026-12-05. No source files were changed.

## Score: 3 / 10

**Do not merge or ship this.** The app compiles, the new layout largely looks like the concepts and the dictionaries have full key parity. But the brief's first rule, "never lose user edits", is broken in several independent ways, ordinary actions delete or move the wrong files, and a number of headline features do not work at all.

| Area | Score | Summary |
|---|---|---|
| Build and repo hygiene | 8 | Builds clean, sensible commits and modules, docs touched |
| Visual match to concepts | 6 | Overall layout is close; a few glaring defects |
| i18n | 4 | Key parity is perfect; 14 locales have broken placeholders; menu bar never translates |
| Features working as specified | 3 | Filter, rename, new file, settings Back, body/heading fonts and more are broken |
| Data safety | 1 | Silent edit loss, double delete, files moved out of the folder |
| Accessibility and keyboard | 3 | Large parts of rule 5 are missing |

## How this was checked

- `npm run build`: **passes** (only a large-chunk warning).
- `cargo check` with `stable-x86_64-pc-windows-gnu`: **passes with no warnings**. (The machine's default MSVC toolchain fails for lack of `link.exe`; that is an environment matter.)
- i18n script over all 75 dictionary files: key parity, plural categories, placeholders.
- Ran the real app (`tauri dev`) under a separate identifier, `com.esuyo.markdown.review`, so your own settings were not touched, and drove it over the WebView2 debugging port against a throwaway folder.
- Read the new and changed front-end and Rust code.

Each finding is tagged **[Reproduced]** (seen in the running app or by script) or **[Code]** (found by reading; not exercised). Line numbers are as of `964bc47`.

---

## Critical: data loss or destructive behaviour

### C1. Edits made after a Read → Edit round trip are silently discarded [Reproduced]
`src/main.js:431` (`getTabMarkdown`), `:954` (`enterEditMode`), `:981` (`leaveEditorPreservingDraft`)

Switching to Read stores `tab.draftMarkdown`. Switching back seeds the editor from it but never clears it, and `getTabMarkdown` always prefers it over the live editor.

Steps: edit (type "FIRST") → Read → Edit → type "SECOND" → Ctrl+S.
Result: the editor shows "FIRST SECOND", the file contains only "FIRST", the tab is marked clean, and closing it gives **no prompt**. "SECOND" is gone.

This is close to the first data-safety check the brief asked for.
**Fix:** clear `draftMarkdown` once an editor or textarea has been seeded from it.

### C2. One press of Del in the tree deletes two files [Reproduced]
`src/main.js:2452` (tree handler), `src/commands.js:37` and `src/main.js:3023` (global dispatcher)

With `alpha` active, focus `bravo` in the tree and press Del. The tree handler deletes `bravo`; the event bubbles to the global dispatcher, which deletes the active file, `alpha`. Both went to the Recycle Bin.

### C3. Del anywhere outside a text field deletes the open document [Reproduced]
Same dispatcher. With focus on the Read/Edit/Source switch, Del deleted the open file without confirmation. It did the same **while the Settings page was covering the document**. The brief scopes Del to the file tree.
**Fix for C2 and C3:** remove the global `delete` key binding (keep the label in the menu).

### C4. Rename moves files out of the folder, or fails [Reproduced]
`src/main.js:1839`: `file.path.replace(/\/[^/]+$/, "")`

Paths from `scan_md_files` use backslashes below the root.

- Folder opened from **Recent folders** (root stored with `/`): the regex strips the last folder as well as the file name. Renaming a file **moved it into the parent directory**. Ctrl+N followed by typing a name did the same to the new file.
- Root written entirely with backslashes (what the Windows folder picker should return; the picker itself was not driven): nothing is stripped, and the computed target fails with `os error 3`.

So rename does not work on Windows, the primary platform. Duplicate hands off to the same rename input.

### C5. "Close others" and "Close to the right" discard unsaved work [Reproduced: Close others; Code: Close to the right]
`src/main.js:2378`, `:2397`

Both destroy dirty tabs with no dialog. In addition, "Close others" on an inactive tab leaves the closed document on screen.

### C6. Deleting a file with unsaved edits drops them [Reproduced]
`src/main.js:1890`

No prompt; the tab and draft are destroyed. Undo can only restore the older on-disk version.

### C7. External changes get overwritten [Reproduced]
`src/main.js:2788`, `:2862`–`:2897`

- With auto-save on (the default), a dirty tab auto-saves over the external version **while the "changed outside Esuyo" bar is still asking**. "Reload" would then reload your own text. The external edit is gone.
- "Keep mine" sets `externalChangeAcknowledged` permanently. After saving, a later external change was ignored with no reload and no bar.
- Change events that arrive while Settings or a dialog is open are dropped, not queued. The clean tab stayed stale after Settings closed.

---

## High: major features broken

| # | Finding | Evidence |
|---|---|---|
| H1 | **Fresh installs get wrong defaults.** `get_settings` (`lib.rs:204`) uses `..Default::default()`, so formatting bar = off, restore tabs = off, `.gitignore` = off, zoom = 0, string fields empty. The serde defaults only apply when parsing a file. The `.gitignore` case predates this work; the new fields add to it. | Reproduced |
| H2 | **Sidebar "New file" button is invisible** (`style.css:192`, `display: none !important`) and would crash if shown: `main.js:2695` passes the click event as the folder, giving `(p \|\| "").replace is not a function`. | Reproduced |
| H3 | **The filter box does not filter.** `main.js:2293` renders `currentFiles`, not `filteredFiles()`; matches are only highlighted. The path hint is also hidden unless hovered. When fixing this, note `findFileRow` and `updateActiveFile` index rows by position in the unfiltered list. | Reproduced |
| H4 | **The Settings Back button does nothing.** `settings-page.js:127` calls `ctx.close()`, which only refreshes the status bar (`main.js:1474`). Only Esc closes the page. | Reproduced |
| H5 | **Body and heading font and size settings do nothing.** `settings-page.js:174` passes `body` and `head`, so `applyFonts` writes `body_font` / `head_font`, which nothing reads and Rust drops. This regresses a feature that worked before. | Reproduced |
| H6 | **The block-style menu is permanently open** in Edit mode, drawn as overlapping garbled text. There is no `.block-menu.hidden` rule. `.outline-list.hidden` is missing too, so the "hidden" outline still takes layout space and can show under the file list. | Reproduced (screenshot; computed style) |
| H7 | **New file does not open in Edit mode after a rename.** The callback at `main.js:1819` looks the file up by its old path. In testing no tab opened (C4 was also in play). | Code + observed |
| H8 | **The start page is missing at launch.** The document area is blank until a tab has been opened and closed. | Reproduced |
| H9 | **40 strings in 14 locales have translated or missing placeholders**, so the save, discard and recycle titles show text such as `¿Guardar cambios en “{archivo}”?` instead of the file name. Affected (count): am 1, da 2, eo 2, es 3, eu 1, hi 8, is 2, lb 3, nb 3, pl 1, ru 2, sr 8, sv 1, sw 3. These are exactly the dialogs where the user must know which file is at risk. | Reproduced (Spanish dialog; script) |
| H10 | **The menu bar never follows the chosen language.** Labels are set once (`menus.js:240`) before settings load, and `refresh()` does not relabel them. Stayed "File Edit View Help" with `es` stored and after switching to `de`. | Reproduced |
| H11 | **Auto-save is not a debounce and can stop.** `markTabDirty` (`main.js:420`) schedules only on the clean→dirty transition, so it saved about 1.7 s after the first keystroke while typing continued. If the timer fires while Settings or a dialog is open, it is never rescheduled: the tab stayed unsaved despite more typing. Tabs dirtied by leaving the editor are never scheduled. | Reproduced (first two) |
| H12 | **Opening Edit and returning to Read, without typing, marks the file dirty** (`main.js:981`), because Turndown output differs from the source. Saving then reformats an untouched file. | Reproduced |
| H13 | **The status bar stays on "Saving…"** after a successful save: it is updated while `tab.saving` is still true (`main.js:442`–`466`). | Reproduced |
| H14 | **Keyboard accessibility is largely missing.** The default flat file list has no focusable rows. The tree has no `role="tree"`/`treeitem`/`aria-expanded`. Enter does nothing on a recent folder or a tab. Start-page recents are not focusable. Esc on a context menu drops focus to `<body>` (rows have no `id`, `main.js:1309`). Dialogs have no focus trap. The mode switch has no arrow-key handling. | Reproduced, except start page and mode switch (Code) |

---

## Medium

| # | Finding | Evidence |
|---|---|---|
| M1 | Global shortcuts ignore open dialogs: Ctrl+P opened the palette over the unsaved-changes dialog. A second Ctrl+W could also replace the pending dialog promise and leave the quit handler stuck. | Reproduced; stuck quit is Code |
| M2 | **File → Exit cannot work:** `core:window:allow-close` is missing from `capabilities/default.json`. | Reproduced (permission error) |
| M3 | `Ctrl+K Ctrl+S` does not open the shortcuts dialog; the code requires Shift (`main.js:3029`). Without Shift it falls through to Save. | Reproduced |
| M4 | Ctrl+1/2/3 headings, which the brief settled explicitly, are not implemented. Ctrl+Shift+= does not zoom in. Ctrl+Shift+Tab does not cycle backwards. | Reproduced |
| M5 | Ctrl+E and Ctrl+/ do nothing from inside the editor, so the keyboard can enter Edit but not leave it. This follows rule 6 literally, but should have been raised as a conflict. | Reproduced |
| M6 | Menu keyboard: ←/→ do not move between open menus; arrow keys cannot move within a submenu; keyboard activation of "Open recent" opens and immediately closes it (`menus.js:123`). Alt acts on keydown, so Alt+Tab and Alt codes will steal focus. | Reproduced, except Alt (Code) |
| M7 | Find and Replace are menu stubs that show "unavailable", and they capture Ctrl+F / Ctrl+H, likely suppressing the WebView's own find. | Code |
| M8 | `start_watching` is a synchronous command and took **12.8 s** on this repository (the scan took 0.13 s). Expect the window to stall when opening large folders; the duration was measured, the stall itself was not. | Reproduced (timing) |
| M9 | Undo delete fails with `RestoreTwins` if the same path was deleted before. The fallback at `lib.rs:653` restores **every** Recycle Bin item with that file name, from any folder. On macOS there is neither restore nor the fallback confirmation. | Reproduced (twins); rest Code |
| M10 | A dirty tab whose file is deleted externally shows "File no longer exists" in Read mode instead of the draft (`main.js:504`). | Reproduced |
| M11 | Save As rewrites the old list entry's path but not its `relative_path` (`main.js:2640`), and the watcher ignores the app's own write, so the sidebar goes wrong. A clean tab saved outside the root is closed by the next rescan. | Code |
| M12 | "Find a setting" only jumps to a section; it does not filter rows. | Reproduced |
| M13 | "Reopen the last folder and tabs" does not reopen a folder at startup. The language page still says changes apply after reload although they apply live; the restart bar is dead markup. | Code |
| M14 | Quick open's "recent files first" never works: it records `relative_path` (`palette.js:161`) and looks up `path` (`:103`). | Reproduced |
| M15 | Word count does not update while typing in Edit mode. | Reproduced |
| M16 | Rename rejects case-only changes (`lib.rs:491`) and allows removing the `.md` extension or using reserved Windows names. | Code |
| M17 | Help → GitHub / Report an issue point to `github.com/Esuyo/…`; the About page and the `public` remote use `github.com/8perezm/…`. | Code |
| M18 | Only Latin font subsets are bundled, with no italics. Cyrillic, Greek and Vietnamese text now falls back to system fonts, and these three families are never fetched remotely. | Code (file names and sizes) |

## Low

- Hard-coded English: "Settings categories", "File location", "Font preview", the font preview sample, "Setext", "(outside folder)".
- Roughly 30 keys in `en.js` are no longer referenced.
- Dead code: the delete confirmation overlay is never shown; `#infobar`, `contextInvoker`, `draftWasDirty` and the language restart bar are unused.
- Disabled menu items are barely distinguishable from enabled ones.
- Start-page recent entries run the folder name and path together.
- Reveal in File Explorer may mis-quote paths containing spaces (`lib.rs:575`). Not tested.
- Outline in Edit and Source modes will treat `#` lines inside code fences as headings.
- Differences from the concepts not recorded anywhere in the repo: Settings leaves the sidebar in place instead of taking over the window; no "+" tab button; the dirty dialog's Save button is outlined, not filled.
- `README.md` text was updated but the screenshots in `images/` were not.

---

## Scorecard against the brief

| Item | Status |
|---|---|
| **Rule 1** never lose edits | **Fail** (C1, C5, C6, C7) |
| Rule 2 i18n | Partial (H9, H10, hard-coded strings) |
| Rule 3 settings compatibility | Old files load (verified); new-install defaults wrong (H1) |
| Rule 4 commands registered | Pass |
| Rule 5 accessibility | **Fail** (H14, M6) |
| Rule 6 shortcuts in fields | Partial (C3, M1) |
| Rule 7 / 8 modules, no framework | Pass (though `main.js` grew from 2,591 to 3,107 lines) |
| P1.1–1.2 Cancel, arrow keys | Done (Cancel superseded by P2) |
| P1.3 keyboard menus | Partial |
| P1.4–1.5 dialogs | Work in English; broken titles in 14 locales |
| P1.6 `notify()` | Done; no `alert()` calls remain |
| P1.7 no re-rooting | Root is kept; file can be moved out (C4) |
| P1.8 fonts | Partial (M18) |
| P1.9 system theme | Done (verified) |
| P2.1 mode switch | **Broken** (C1, H12) |
| P2.2 formatting bar | **Broken** (H6, M4) |
| P2.3–2.4 status bar, auto-save | **Broken** (H11, H13, M15) |
| P2.5 tabs | Broken (C5, H14) |
| P2.6 sidebar | **Broken** (H2, H3, H6) |
| P2.7–2.9 file ops, new file, tree keys | **Broken** (C2–C4, C6, H7) |
| P2.10 start page | Partial (H8) |
| P2.11 settings page | **Broken** (H4, H5, M12, M13) |
| P3.1–3.2 registry, menu bar | Partial (H10, M2, M6) |
| P3.3 palette | Mostly works (M14) |
| P3.4 title bar | Native fallback taken and noted in docs; I saw no evidence of a Snap Layouts attempt |
| P3.5 file watching | Partial and unsafe (C7, M8) |
| P3.6 shortcuts dialog | Partial (M3) |
| Phase reports | None saved in the repo, so their claims could not be checked |

## What was done well

- Clean `cargo check` and `npm run build`; no push or version bump; one commit per phase.
- 221 new keys added with **zero missing or extra keys** across all dictionaries.
- An old `settings.json` without the new fields loads with correct defaults.
- The Markdown pipeline was kept, as instructed. A table plus fenced code block survived Edit → Source → Read unchanged.
- "System" theme follows live changes, and default fonts make no remote requests.
- Closing the window with two dirty tabs shows the multi-file dialog, and Cancel keeps both.
- A clean tab reloads quietly after an external change.
- The new modules (`notify.js`, `commands.js`, `palette.js`, `watcher.rs`) are readable and reasonably separated.

## Verdict on the process

Several defects (blank start page, permanently open block menu, dead Back button, missing New file button, a filter that does not filter) show up within a minute of using the app. A green build seems to have been treated as verification; the manual run-through in the brief either did not happen or did not catch them.

## Recommended fix order

1. **Stop data loss:** C1, C2/C3, C4, C5, C6, C7, then H11 and H12.
2. **Repair dead features:** H1–H8, H13.
3. **Translations:** H9 (add a placeholder check to the parity script), H10.
4. **Accessibility and keyboard:** H14, M1–M6.
5. The remaining medium and low items.
6. Re-run the full "How to verify each phase" section of the brief by hand.

## Not verified

Native folder and Save As dialogs, Reveal in File Explorer, Duplicate, images in `images/`, offline mode with the network physically disabled, the `.gitignore` toggle with watching, spell check, page width, Markdown style options, macOS and Linux behaviour, and translation quality beyond placeholders.

## Test leftovers

Testing sent some throwaway files named `zzrev-*.md` to your Recycle Bin; they are safe to delete. The temporary app-data folders for `com.esuyo.markdown.review` and the processes started for testing were removed.
