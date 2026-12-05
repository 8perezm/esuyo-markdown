# UI concepts

These are proposals, not implemented behaviour, in the same spirit as the `docs/*-plan.md` files. They are self-contained HTML mockups with no build step and no Tauri connection. Open `index.html` in a browser to start.

| File | What it shows |
|---|---|
| `index.html` | Overview: the findings table, links into each concept, and the rollout phases |
| `01-main-window.html` | Interactive main window. Append `?demo=edit\|source\|palette\|commands\|menu\|context\|outline\|dirty\|start\|filter\|infobar` and `&theme=dark` or `&notes=off` to jump to a state |
| `02-settings.html` | A settings page with categories (`#appearance`, `#editor`, `#files`, `#language`, `#shortcuts`, `#about`) |
| `03-dialogs.html` | Today's dialogs beside proposed ones: unsaved changes, delete, new file, errors, and files changed on disk |
| `shared.css` | Design tokens (light and dark) and the shared button, menu and dialog styles |
| `IMPLEMENTATION-PROMPT.md` | A phased brief to hand to a model (or developer) that implements these concepts in the app |

Things to try in the main window: Ctrl+P, Ctrl+Shift+P, Ctrl+E, Ctrl+/, Alt+F, right-clicking a file, tab or folder, F2 and Del in the tree, typing in Edit mode and then closing the tab, and turning off auto-save in the status bar.

## Main problems found in the current code

1. **Cancel in Edit mode discards changes without asking.** `cancelBtn` calls `exitEditMode()`, which sets `tab.dirty = false`.
2. **Global ↑/↓ switch files** whenever you're not in Edit mode (the `keydown` handler near the end of `main.js`). It calls `preventDefault`, so the arrow keys can't scroll the document. It also fires while a select or number field in Settings has focus.
3. **The menu can't be reached from the keyboard.** `#menu-dropdown` items are `<div class="menu-item">` with no role or tabindex. Most controls have no `:focus-visible` style.
4. **Commands are hidden in the “⋯” menu** with no shortcuts shown. Save and Save As appear only in Edit mode.
5. **Delete sits in the document toolbar** next to Edit. There's no right-click menu on files, no Del key, and no Undo.
6. **Unsaved-changes dialog**: a checklist even for one file, buttons built from fragments (`saveSelectedClose`), and Cancel first, which is the macOS order.
7. **`createNewFile()` calls `openFolderByPath(parentDir)`**, so the new file's folder becomes the workspace root.
8. **8 calls to `alert()`**, showing raw Rust error strings.
9. **No save status anywhere.** Auto-save runs silently every 60 seconds, and only in Edit mode.
10. **The theme toggle shows the action, not the current state**, and there's no option to follow Windows.
11. **Google Fonts load at runtime** (`index.html` and `loadGoogleFont`), even though the app is described as local-only.

## How the proposals map to the code

### Read · Edit · Source switch (replaces Edit, Cancel, Save and the Source checkbox)
- In `index.html`, replace `#source-checkbox-label`, `#edit-actions` and `#edit-toggle-btn` with one `role="radiogroup"` that has three `role="radio"` buttons.
- In `main.js`, keep `enterEditMode` and `switchToSourceMode` / `switchToWysiwygMode`. Add `setTabMode(tab, 'read'|'edit'|'source')`. Moving from Edit to Read keeps `tab.dirty`, re-renders from `getEditorMarkdown(tab)`, and keeps the Quill instance or destroys it lazily.
- Add `revertTab(tab)` behind a confirmation dialog. That becomes the only path that discards changes.
- Ctrl+E toggles Read and Edit. Ctrl+/ toggles Source.

### Status bar
- Add a new `<footer id="status-bar">` with save state, auto-save toggle, line and column (Source only), word count, and zoom (move `#zoom-indicator` here and add − and + buttons).
- Auto-save: replace the 60-second interval with a debounce of about 1.5 seconds after the last edit. Keep the interval as an option. Add an `AppSettings.auto_save_mode` field with `#[serde(default)]`.

### Sidebar
- Replace `#app-title-row` (the ⋯ button, theme and reload) and `#open-folder-btn` with a folder-switcher button that lists recent folders, plus New file, Collapse all and ⋯ (view options).
- Move `#file-view-bar` (the list/tree toggle and the “All folders” checkbox) into the ⋯ view options menu.
- Add a filter `<input>` that filters `currentFiles` on the client. No Rust change is needed.
- Generalise `#folder-context-menu` to files and tabs: Rename (needs a `rename_file` command), Duplicate, Copy path, Reveal in File Explorer (add `tauri-plugin-opener` and use `revealItemInDir`, or write a small command that runs `explorer /select,`), and Move to Recycle Bin.
- The tree needs keyboard support: `role="tree"` / `treeitem`, ↑ and ↓ to move, ← and → to collapse and expand, Enter to open, F2 to rename, Del to delete.
- Outline tab: build it from the rendered headings in `#rendered-content-inner`, and track the current heading with an `IntersectionObserver`.

### Title bar and menu bar (Phase 3)
- Set `tauri.conf.json` to `"decorations": false`. Add `data-tauri-drag-region` to the title bar, plus custom minimise, maximise and close buttons that call `getCurrentWindow()`.
- On Windows 11 a custom maximise button loses the Snap Layouts flyout unless it's handled. The fallback is to keep the native title bar and place a 32 px menu-bar row under it, which still fixes discoverability.
- Build the menus in the WebView, not with the Tauri native `Menu`. Win32 menus would ignore the app theme.

### Quick open and command palette
- Quick open is pure front-end work over `currentFiles`. Commands come from one `COMMANDS` registry that the menus, palette and keyboard handler share. That registry is also where the shortcut labels come from.

### Dialogs and feedback
- Add a `notify({ kind, title, message, actions })` helper that shows an info bar in the document or a toast. Replace all `alert()` calls with it.
- Delete with Undo: `trash::os_limited::list()` and `restore_all()` are available on Windows and Linux. Keep the deleted `TrashItem` for the toast.
- File watching: add the `notify` crate in `lib.rs` (or the watch feature of `tauri-plugin-fs`). Debounce the events and emit `folder-changed` / `file-changed` events to the front end. Reuse `should_visit` so ignored paths stay quiet.

### Settings
- Turn the modal into a full page (or a tab) with category navigation. Use toggle switches for settings that apply right away.
- Theme: add `"system"` as a value and resolve it with `matchMedia('(prefers-color-scheme: dark)')`, listening for changes. Keep `"light"` and `"dark"` backward-compatible.
- Bundle the fonts: add WOFF2 files under `src/fonts/` with `@font-face`, and remove the `fonts.googleapis.com` links.

## Impact on translations
There are 76 dictionaries in `src/i18n/`. These concepts add roughly 60–80 keys (menu labels, status bar, context menu, palette, settings descriptions and dialogs). They also retire some, such as `dialog.dirty.saveSelected*`, `dialog.dirty.discard*`, `theme.switchTo*` and `editor.source`. Following AGENTS.md:
- Use whole-sentence keys. For example `dialog.save.title` is “Save changes to “{file}”?”, `dialog.save.dontSave` is “Don’t save”, and `dialog.recycle.title` is “Move “{file}” to the Recycle Bin?”.
- Plural keys such as `dialog.save.titleMany_one` / `_other` for “Save changes to {count} files before closing?”.
- Batch the changes by phase, so each phase means one translation pass instead of many.
- Shortcut labels (Ctrl+S) stay untranslated. Key names such as “Ctrl” are not localised on Windows.

## Open questions
1. **Custom title bar or native?** The custom one looks more modern and saves about 40 px, but it costs Snap Layouts work.
2. **Should Edit be the default mode?** Typora has no separate read mode. The concept keeps Read as the default, which suits a reader-first app, and adds an “Open files in” setting.
3. **Is Settings a page or a tab?** The concept uses a page with a back button (the Notepad pattern). A tab (the VS Code pattern) would fit the existing tab strip.
