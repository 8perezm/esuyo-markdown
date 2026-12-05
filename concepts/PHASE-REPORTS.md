# Phase reports: UI redesign

Written after all three phases and two review rounds were complete, so this
describes the finished state on branch `6_ui`, not each phase as it landed.
Baseline for the counts is `afb2300`, the commit before phase 1.

Tested on Windows 11 (build 26300, 125% scaling) only. **macOS and Linux were
not tested.**

## Phase 1: fixes

| Item | State |
|------|-------|
| 1. Cancel never discards silently | Done. Cancel itself went away in phase 2; Revert asks first |
| 2. No global ↑/↓ file switching | Done |
| 3. Keyboard-accessible menus | Done |
| 4. Unsaved-changes dialog | Done, including the multi-file list |
| 5. Delete dialog | Done; phase 2 limits it to the cases without a safe Undo |
| 6. `notify()` replaces `alert()` | Done |
| 7. New files keep the root folder | Done |
| 8. Bundled fonts | Done, with licence files |
| 9. System theme | Done |

## Phase 2: layout

| Item | State |
|------|-------|
| 1. Read · Edit · Source | Done |
| 2. Formatting bar | Done. The image button embeds a data URL (see "Changed") |
| 3. Status bar | Done |
| 4. Debounced auto-save | Done |
| 5. Tabs | Done |
| 6. Sidebar | Done: folder switcher, view options, outline, filter, sort, resizable width |
| 7. File context menu and operations | Done. Folder "New folder" and "Rename" left out |
| 8. New file flow | Done |
| 9. Tree keyboard support | Done |
| 10. Start page | Done |
| 11. Settings page | Done. Some mockup settings left out (see "Changed") |

## Phase 3: shell

| Item | State |
|------|-------|
| 1. Command registry and one dispatcher | Done (`commands.js`, `keyboard.js`) |
| 2. Menu bar and context menus | Done |
| 3. Quick open and command palette | Done |
| 4. Custom title bar | Done on Windows, with Snap Layouts working. macOS and Linux keep native decorations |
| 5. File watching | Done |
| 6. Keyboard shortcuts dialog | Done |

Also built from the mockups: find and replace in all three modes, and printing.

## Changed or skipped

- **Image button:** embeds the picture as a data URL, because the app does not
  load local image files.
- **Folders:** no "New folder" or "Rename"; there are no folder commands.
- **Settings:** no "Watch for changes" (always on), "File types", "The mode I
  used last", third auto-save timing, or restart bar (language applies live).
- **Delete:** also asks first when the file has unsaved changes.
- **Replace in Read mode:** switches to Edit first.
- **Ctrl+K in the editor:** inserts a link, so the Ctrl+K Ctrl+S chord works
  outside the editor only. Help → Keyboard shortcuts works everywhere.
- **Look:** spacing, fonts and scrollbars are close to the mockups, not pixel
  matches. The tree keeps a root row naming the folder.
- **Snap Layouts:** the native overlay also needs the `WS_MAXIMIZEBOX` style.
  Without it the hit test is answered but Windows shows no flyout.

## Verification

Run against `npx tauri dev` with a separate app identifier, driving the WebView
through its debugging port, plus real pointer input for the title bar.

Passed:

- `npm run build`, ESLint over `src/*.js`, `cargo check` (GNU target) with no
  warnings.
- Translation check: 75 dictionaries, 313 keys, 0 missing, 0 extra, 0 plural
  gaps, 0 placeholder mismatches. (The brief says 76; the 76th file is
  `index.js`.)
- Edits survive Read / Edit / Source switching; dirty tabs prompt on close;
  quitting with two dirty tabs shows the list, Cancel keeps both, Save writes
  both and exits.
- Menus, context menus, palette, find and replace, tree keyboard, new file,
  rename, duplicate, delete and Undo (list and tree), tab menu commands, filter,
  sort, sidebar resize, settings page, print layout, save failure bar.
- External changes: clean tab reloads, dirty tab shows Reload / Keep mine, and
  Ctrl+S does not overwrite.
- System theme follows Windows; an old `settings.json` loads; default fonts make
  no remote requests.
- Title bar: drag, double-click, minimise, maximise/restore, Snap Layouts
  flyout, close with unsaved changes.
- The `sample/` files open and switch modes without being marked dirty or
  changed on disk; a table survives an edit round trip.
- Light and dark screenshots compared with the mockups.

Not tested:

- macOS and Linux, including restore from trash on Linux and the macOS delete
  confirmation.
- A release build (`npx tauri build`) and the MSIX package.
- Physically disconnecting the network.
- The HTML fixtures in `test/`.
- Screen readers, other display scales, multiple monitors.
- The app was exercised in English; the translations have not been reviewed by
  native speakers.

## Settings, commands and keys

- **New settings (13):** `auto_save_mode`, `open_in_mode`, `spellcheck`,
  `show_formatting_bar`, `page_width`, `default_zoom`, `restore_tabs`,
  `folder_closed`, `markdown_bullet`, `markdown_emphasis`,
  `markdown_heading_style`, `file_sort`, `sidebar_width`. All have serde
  defaults.
- **New Tauri commands (8):** `rename_file`, `duplicate_file`,
  `reveal_in_explorer`, `restore_from_trash`, `trash_restore_supported`,
  `start_watching`, `stop_watching`, `set_maximize_button_bounds`.
- **Translation keys:** 93 before, 313 now: 268 added, 48 removed. Added, for
  example, `context.open`, `format.bulletList`, `find.placeholder`,
  `window.maximize`. Removed, for example, `theme.toggle`, `welcome.title`, the
  `dialog.dirty.*` fragments.

## Judgement calls

- Context menus replace the WebView's own right-click menu on the document,
  because its Back and Refresh items could drop unsaved edits. Text fields and
  selected text keep the native menu.
- Find and replace and printing were built although the plan did not list them,
  because the mockups show them.
- Settings that nothing can honour are left out rather than shown disabled.

## Fixed after these reports

Found while trying the app:

- The title bar and About section showed a placeholder instead of the app icon.
- Menu dropdowns opened behind the Settings page.
- Saving from Edit mode damaged files: spaces became non-breaking spaces, and
  checklists, dividers, hard line breaks and table-cell links were lost. The
  checks above did not catch it, because they never edited and saved such files.
  `src/markdown-roundtrip.js` now rewrites only edited blocks and holds a save
  that would lose formatting. This adds 3 translation keys (316 in total).
