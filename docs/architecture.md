# Architecture

Purpose: tech stack, process model, and request/data flow for Esuyo Markdown.

## Stack

- **Desktop shell:** Tauri v2 (`src-tauri/Cargo.toml:16` — `tauri = "2"`). Frontend dist (`../dist`) is embedded into the binary (`src-tauri/tauri.conf.json:7`).
- **Frontend:** Vite 5 (`package.json:25`) + vanilla JavaScript ES modules. No framework.
- **Markdown read path:** `marked@18` + `marked-highlight@2` + `highlight.js@11` (`package.json:14-17`, `src/main.js:3-5`, `src/main.js:22-30`).
- **WYSIWYG edit path:** `quill@2` + `quill-table-better@1` + `quilljs-markdown@1` (`package.json:18-20`, `src/main.js:6-18`).
- **HTML → Markdown save path:** `turndown@7` + `turndown-plugin-gfm@1` with GFM tables (`src/main.js:12-13`, `src/main.js:1081-1092`).
- **Backend crates:** `walkdir` (recursive scan), `trash` (Recycle Bin delete/restore), `serde`/`serde_json` (settings), `notify` + `notify-debouncer-full` (filesystem watching) — `src-tauri/Cargo.toml`.
- **Frontend helpers:** `src/notify.js` (info bar/toast), `src/icons.js` (inline SVG helper), `src/settings-page.js` (full-page settings controller), `src/commands.js` (command registry), `src/menus.js` (menu bar and context menus), `src/keyboard.js` (shortcut dispatcher), `src/palette.js` (quick open / command palette), `src/find.js` (find and replace), `src/search-pane.js` (search in all files), `src/images.js` (pictures stored with a document), `src/callouts.js` (GitHub-style callouts), `src/direction.js` (right-to-left text), `src/table-direction.js` (table tools in a right-to-left table), `src/math.js` (formulas, using `katex`), `src/diagrams.js` (diagrams, using `mermaid`), `src/nav-history.js` (Back and Forward), `src/links.js` (links between files), `src/settings-merge.js` (settings shared between windows), `src/titlebar.js` (custom title bar), `src/disk-guard.js` (overwrite protection), `src/sanitize.js` (cleans HTML from documents, using `dompurify`).
- **Native dialogs:** `tauri-plugin-dialog@2`, used only from Rust (`src-tauri/Cargo.toml:17`).

## Process model

```text
+---------------------+     Tauri invoke (IPC)     +------------------+
|  Webview (frontend) | --------------------------> |  Rust backend    |
|  index.html +       | <-------------------------- |  src-tauri/src/  |
|  src/main.js,       |   JSON results / errors    |  lib.rs + main.rs|
|  settings-page.js   |                            |                  |
|  commands.js        | <-------------------------- |  watcher.rs      |
|  menus.js / palette |   Tauri events (fs changes)|                  |
+---------------------+                            +------------------+
        |                                                    |
        | Local fonts (src/fonts/)                           | OS filesystem
        v                                                    v
 bundled WOFF2 + OFL licences                       picked folders + settings.json
```

- Dev: Vite serves on `http://localhost:1420` (`vite.config.js:24`, `src-tauri/tauri.conf.json:8`) and the Tauri window points at `devUrl`.
- Prod: `npm run build` outputs `dist/`, which is compiled into the binary and served locally — no dev server.
- Security: documents are untrusted, and code running in the page could read and write files. `src/sanitize.js` (DOMPurify) cleans the rendered HTML for Read mode and print, and the content security policy in `app.security.csp` (`src-tauri/tauri.conf.json`) blocks inline and remote script, frames, form posts and outside connections. Remote images, media and Google Fonts still load. `dangerousDisableAssetCspModification` only stops Tauri adding a style nonce, which would disable inline `style` attributes. The policy applies to built apps, not to `tauri dev`. File commands only act on folders and files the user chose in a native dialog, and on Markdown files the operating system asked the app to open; such a file also lets the app read and write the Markdown files in its folder and below, so its links work. Pictures can also be read from beside such a file (`src-tauri/src/access.rs`; see [reference](reference.md#which-paths-the-commands-accept)). Capabilities are allow-listed in `src-tauri/capabilities/default.json`. `core:default` already allows listening to local Tauri events, so filesystem-watching events need no new capability.

## Request / data flow

### 1. Open folder → list files

1. User clicks **Open Folder** in the sidebar folder switcher (or the `···` menu / `Ctrl+O`).
2. Frontend calls `pick_folder` (Rust opens native dialog via `tauri-plugin-dialog`).
3. Frontend calls `scan_md_files({ folderPath, use_gitignore, preferCache: true })` (`openFolderByPath` in `src/main.js`). The walk runs on a blocking thread, never the main thread, so a large folder cannot freeze the window. With `preferCache`, the previous scan's listing comes back at once from the on-disk cache (`scan-cache/` in the app data folder, `src-tauri/src/scan_cache.rs`, keyed by folder and ignore setting, pruned to the newest 20). After the watcher starts, the frontend fire-and-forgets `revalidate_folder_scan`, which re-walks, updates the cache, and emits `folder-scan-updated` with the fresh listing only if it changed; the frontend applies that instead of rescanning.
4. Rust walks the tree once with `WalkDir::follow_links(true)`, collecting Markdown files and directories together, filters to `.md` / `.markdown` (extension checked before any stat), sorts case-insensitively by `relative_path`, and returns `Vec<MarkdownFile>`. A fresh walk rewrites the cache; `search_files` walks afresh but already ran on a blocking thread.
5. Frontend renders the sidebar list and calls `read_file` for the selected file.

Ignore rules (`src-tauri/src/ignore.rs`, shared by scanner, search and watcher; pruned folders are never descended into):
- When `use_gitignore == true`: built-in directory blocklist (`node_modules`, `.git`, `dist`, `target`, `venv`, etc.) plus the folder root's `.gitignore`, matched by a naïve matcher supporting plain names, `name/`, `*`/`?` globs, and root-relative paths (`a/b`, `**/name`, `a/**`, leading `/`); negations apply last-match-wins (but cannot re-include a built-in folder, nor one below an already-pruned parent), and nested `.gitignore` files are not read.
- When `hide_hidden_folders == true` (the default): hidden folders are pruned whatever `use_gitignore` says — dot-prefixed names and, on Windows, folders with the Hidden attribute set. The opened folder itself is exempt.

### 2. Read view

- `read_file({ filePath })` returns UTF-8 text (`src-tauri/src/lib.rs:247-254`).
- `marked.parse(md)` with `markedHighlight` renders HTML (`src/main.js:22-30`); code blocks get `hljs language-*` classes and `highlight.js` coloring.
- Output is cleaned by `sanitizeHtml` (`src/sanitize.js`), then injected into `#rendered-content-inner` (`index.html:200-202`).

### 3. Edit → save

Files open in **Read** mode by default (`open_in_mode` setting). The per-tab mode switch (Read · Edit · Source) calls `setTabMode(tab, mode)`; leaving Edit/Source for Read preserves `tab.dirty` and the draft text, and renders from `getTabMarkdown(tab)` rather than from disk. Both edit modes share one save path:

- **WYSIWYG (Edit):** Quill Snow with `table-better` module and `quilljs-markdown` shortcuts. Markdown is pre-converted to Quill-safe HTML first (`parseMarkdownForEditor` — flattens `<thead>` into `<tbody>`, lifts code language to `data-language`). Each tab gets its own Quill instance and a generated formatting bar (block picker, inline formats, undo/redo).
- **Source:** raw Markdown textarea in the tab's pane (`switchToSourceMode`).
- On save, live editor HTML is cleaned (`stripTableTemporaryArtifacts`, plus `restoreSpaces` because Quill exports every space as `&nbsp;`) and `turndown` produces GFM Markdown. Bullet, emphasis and heading style follow the corresponding settings.
- `src/markdown-roundtrip.js` keeps files intact. It teaches the editor dividers, hard line breaks and task lists, and it only converts the blocks that were edited: every other block, including front matter, comments and link definitions, is copied from the original text, with its line endings. If an edited block holds something the editor cannot represent (compared by rendering both), the save is held until the user chooses **Save anyway** or reverts.
- Math (`src/math.js`) is a parser extension that passes formulas on exactly as written, so the editor shows their source, plus rules that stop Turndown escaping them. Read mode and print draw them with KaTeX, loaded only when a document has math, with `trust: false` so a formula cannot add links or HTML.
- ```mermaid fences (`src/diagrams.js`) are drawn in Read mode and print, with Mermaid loaded only for documents that use it. It runs with `securityLevel: "strict"`, a diagram cannot change the safety settings, and the result is shown as an SVG image, so it cannot run script, style the app or load anything; links inside a diagram therefore do nothing. A theme change draws them again. A diagram that cannot be drawn keeps its source.
- After a rename, `updateLinks` (`main.js`) points the open folder's links at the new name: inline links, reference definitions and `<a href>`, and only text the parser really reads as a link, so code is left alone. It writes without asking, then names the files it changed. A file open with unsaved edits is left as it is and named instead. Files the folder scan ignores, and links written from outside the folder, are not touched. The Outline pane lists the files that link to the current one (`src/links.js`).
- `write_file({ filePath, content })` writes bytes. **Save As** uses `pick_save_file` then `write_file`, and `copy_images` when the new folder is different. Save works in every mode, including Read for a tab with unsaved edits.
- Debounced auto-save (`auto_save_mode: after_delay` ≈ 1.5 s, or `interval` ≈ 60 s) writes dirty tabs when no modal dialog is open; the settings page does not pause it.
- Writes are serialized per tab, and a tab only becomes clean if nothing was typed while it was writing. Before any write, `src/disk-guard.js` re-reads the file and refuses to overwrite a version the user has not seen or accepted.

### Tabs, folder switches and quitting

- The frontend keeps a `tabs[]` array keyed by absolute file path; `selectFile()` opens-or-focuses a tab. Each tab owns its draft state, read/edit/source mode, scroll ratios and (created lazily on first edit) its own Quill instance in a separate pane, so switching tabs preserves in-progress edits without a Markdown round-trip. The active tab visually joins the document panel; dirty tabs show a dot that becomes × on hover, and middle-click closes a tab. The tab menu offers Close, Close others, Close to the right, Copy path and Reveal in File Explorer.
- Closing a tab, switching to a different root folder, and quitting the app all share one unsaved-changes dialog ("Save changes to …?" with Save / Don't save / Cancel, plus a checkbox list when several files are affected). Switching between Read, Edit and Source keeps the unsaved draft without asking. Folder switches and app exit abort if a file write fails. Non-blocking errors go through `src/notify.js` (info bar or toast) rather than `alert()`.
- Open tabs and the active tab are persisted per root folder in `settings.folder_tabs`; they are written on every tab mutation and before a folder switch, and restored in `openFolderByPath()` by matching the stored paths against the fresh scan. Drafts themselves are not persisted — restored tabs reload from disk.
- Quitting uses `getCurrentWindow().onCloseRequested()`; it requires `core:window:allow-destroy` in `src-tauri/capabilities/default.json` (not part of `core:default`) so the window can actually close after the handler resolves.

### 4. Other mutations

- **New file:** creates `Untitled.md` (then `Untitled 2.md`, …) in the selected folder or the root, shows it in the tree with the base name selected for inline rename, and opens it in Edit mode after the rename is confirmed. The root folder never changes.
- **Rename / duplicate / reveal:** `rename_file(from, to)` (fails if the destination exists, updates open tab paths), `duplicate_file(path)` (returns `name copy.md`, `name copy 2.md`, …), and `reveal_in_explorer(path)` (OS file manager via `Command`, no shell plugin).
- **Delete / undo:** `delete_file` moves to the OS Recycle Bin immediately via the `trash` crate, then a toast offers **Undo** (~8 s) backed by `restore_from_trash(original_path)` (`trash::os_limited::list()` + `restore_all()` on Windows/Linux). A file with unsaved edits is confirmed first; where `trash_restore_supported()` is false (macOS) every delete is confirmed and no Undo is offered.
- **Sidebar:** folder switcher with recent folders, Files/Outline segmented view (outline from rendered headings in Read, from markdown in Edit/Source, with an `IntersectionObserver` for the current heading), client-side file filter, and a tree with roving tabindex and ↑/↓/←/→/Enter/F2/Del support. `F5` rescans manually.

### 5. Settings persistence

- `get_settings` / `save_settings` (`src-tauri/src/lib.rs:87-115`) read/write `settings.json` under the OS app-data dir (`src-tauri/src/lib.rs:56-63`).
- Shape: `AppSettings` — `recent_folders` (capped at 10, deduped, slash-normalized), `folder_tabs`, `theme` (`system`/`light`/`dark`), three font families + three sizes, `use_gitignore`, `hide_hidden_folders`, `file_view`, `tree_show_all_dirs`, `locale`, `auto_save`, `auto_save_mode`, `open_in_mode`, `spellcheck`, `show_formatting_bar`, `page_width`, `default_zoom`, `restore_tabs`, `file_sort`, `sidebar_width`, `markdown_bullet`, `markdown_emphasis`, `markdown_heading_style`, `show_welcome_popover`, `welcome_popover_last_shown`, `welcome_popover_version` (the once-a-day welcome popover in `src/welcome.js`; a version mismatch in `loadSettings` turns it back on). Every field uses `#[serde(default)]` or a `default = "…"` function, so old `settings.json` files still load.
- Frontend defaults when fields are missing: `Inter` / `Merriweather` / `JetBrains Mono`, sizes `16 / 26 / 14` (`src/settings-page.js`). Default theme for fresh installs is `"system"`, resolved with `prefers-color-scheme`; legacy `"light"`/`"dark"` values are unchanged.
- Settings are edited in a full page (`src/settings-page.js`) reached from the `···` menu or `Ctrl+,`, with hash sections, a find box, an Esc/back return, and no Save button. Language changes apply live; fonts are bundled by default and user-picked Google Fonts fail quietly offline.

### 6. Commands, menus and palette

- `src/commands.js` is the single registry for every app action. Each command has an id, an i18n label key, an optional shortcut, optional `when`/`checked`/`radio` state, and a `run()` action. The menu bar, quick palette, keyboard dispatcher and the shortcuts table all read this one list, so they cannot drift apart.
- The menu bar lives in `#menu-bar-row` (`index.html`). **File · Edit · View · Help** open with click, `Alt+F/E/V/H` or ↑/↓/←/→ from the focused button; submenus (Open recent, Theme, Zoom) open on hover or →. Context menus for files, folders, tabs and the document use the same popup code and commands. The row dims on window blur via `body.window-inactive`.
- On Windows the window is undecorated (`src-tauri/tauri.windows.conf.json`) and that row is the title bar: sidebar toggle, menus, search box and caption buttons, with `data-tauri-drag-region` on the empty areas. `src/titlebar.js` reports the maximise button's position to `src-tauri/src/snap.rs`, which lays a native child window over it so Windows 11 offers Snap Layouts; hover and press come back as `snap-hover` / `snap-press` events. Other platforms keep native decorations and show the same row without caption buttons.
- `Ctrl+P` opens files-only quick open, `Ctrl+Shift+P` (or typing `>` in the palette) opens the full command palette. Matching is a case-insensitive subsequence score with recency boost and `<mark>` highlighting; ↑/↓ navigate, Enter runs/opens, Esc closes. The centre "Search files and commands" button in the menu row opens the same palette.
- `src/keyboard.js` is the single `keydown` dispatcher over that registry. `Ctrl+K Ctrl+S` opens the keyboard-shortcuts dialog (in the editor, `Ctrl+K` inserts a link instead); `Ctrl+0` always resets zoom, `Ctrl+1/2/3` and heading commands come from the registry. Global shortcuts ignore text fields except Save, Save As, Close tab, Go to file/commands, tab switching, zoom, sidebar, refresh and settings; mode and heading keys also work inside the document editor. Modal dialogs own the keyboard. Commands that act on the document close the settings page first. With a layout that types other letters (Arabic, Hebrew, Cyrillic), shortcuts go by the key pressed; `bindEditorKeys` does the same for the editor's own (undo, redo, bold, italic, underline, link).

### Find, replace and print

Pictures with a relative path cannot be loaded by the page itself. Rendered HTML is built in an inert `<template>`, where the path moves to `data-document-src`, and the picture arrives through `read_image` as a `blob:` URL. The editor uses its own image format for the same reason, and writes the original path back when saving. The window sets `dragDropEnabled: false` so that dropped files reach the page; the page refuses drops outside the editors, which would otherwise replace the app.

`src/find.js` finds in all three modes: the CSS Custom Highlight API marks matches in the rendered and rich-text views, and a mirror layer marks them in the source textarea. Replacing edits the Quill delta or the textarea so that one Undo reverts a Replace All. Printing renders the active document into a print-only root, using black on white regardless of theme.

### 7. Filesystem watching

- On folder open, frontend calls `start_watching({ folderPath, useGitignore, hideHiddenFolders })`; on close it calls `stop_watching()`. Toggling `.gitignore` or hidden folders in the sidebar or settings restarts the watcher.
- `src-tauri/src/watcher.rs` debounces `notify` events (400 ms / 100 ms tick), walks recursively, and applies the same `is_ignored_dir` rules as the scanner. It emits three local events: `folder-changed` (structure changed, frontend rescans), `file-changed` (Markdown content changed) and `file-removed` (Markdown file disappeared).
- Changes made by the app itself (write/delete/rename/duplicate/restore) are recorded by content hash and suppressed for 5 s so saving a file does not trigger a false "changed outside Esuyo" notice.
- The frontend reloads clean tabs automatically; dirty tabs get a non-blocking info bar with **Reload** (after a discard confirmation) / **Keep mine**. File events are handled immediately, even with a dialog open. **Keep mine** accepts only the reported version, so a later change asks again. Rescans are deferred while a dialog or the settings page is open and flushed when it closes.

## Key modules

| Area | File | Role |
|------|------|------|
| App entry | `index.html` | Loads `/src/main.js` as module; defines sidebar, viewer, editor tabs, settings page, status bar, dialogs |
| Frontend logic | `src/main.js` | Folder open/scan, render, mode switch, Quill setup, Turndown save, tabs, file ops, keyboard nav |
| Settings page | `src/settings-page.js` | Full-page settings controller: sections, routing, find, immediate persistence |
| Commands | `src/commands.js` | Single registry for menu items, palette entries, shortcuts and state checks |
| Menus | `src/menus.js` | File/Edit/View/Help menu bar and context menus, with keyboard navigation |
| Keyboard | `src/keyboard.js` | One shortcut dispatcher over the command registry |
| Editor round trip | `src/markdown-roundtrip.js` | Editor formats, Turndown rules, keeping untouched text, detecting loss |
| Find / replace | `src/find.js` | Find bar for Read, Edit and Source |
| Search in all files | `src/search-pane.js`, `src-tauri/src/search.rs` | Sidebar pane over the `search_files` command |
| Pictures | `src/images.js`, `src-tauri/src/images.rs` | Show local pictures; save pasted and dropped ones beside the document |
| Callouts | `src/callouts.js` | `> [!NOTE]` and the others in Read mode and print |
| Diagrams | `src/diagrams.js` | ```mermaid in Read mode and print |
| Right-to-left text | `src/direction.js` | Give each block its own direction on screen; never written to the file |
| Right-to-left tables | `src/table-direction.js` | Make column insert and resize act as they look |
| Mirrored interface | `src/i18n/index.js`, `src/style.css` | `<html dir>` for Arabic, Hebrew, Persian and Urdu; logical CSS; arrow keys through `logicalKey()` |
| Math | `src/math.js` | `$x$`, `$$ x $$` and ```math in Read mode and print |
| Links | `src/links.js` | Update links on rename; list the files linking to the current one |
| Back / Forward | `src/nav-history.js` | Places visited, across documents and within one |
| Shared settings | `src/settings-merge.js` | Writes only what this window changed |
| Title bar | `src/titlebar.js` | Caption buttons and maximise-button position (Windows) |
| Palette | `src/palette.js` | Quick open (files) and command palette with fuzzy matching |
| Notifications | `src/notify.js` | Inline info bar + toast (with optional Undo action), replaces `alert()` |
| Icons | `src/icons.js` | Inline SVG icon hydration from `data-icon` attributes |
| App chrome | `src/style.css` | Sidebar, layout, tabs, status bar, menus, settings, dialogs |
| Markdown presentation | `src/markdown-theme.css` | User-facing rendered Markdown typography (separate from app chrome) |
| Rust backend | `src-tauri/src/lib.rs` | Settings, scan/ignore logic and the file commands |
| File watcher | `src-tauri/src/watcher.rs` | `start_watching` / `stop_watching`, debounced events, self-write suppression |
| Snap Layouts | `src-tauri/src/snap.rs` | Native hit target over the maximise button (Windows only) |
| Rust entry | `src-tauri/src/main.rs:4-6` | Calls `esuyo_markdown_lib::run()`; hides console on Windows release |
| Dev server | `vite.config.js` | Port `1420` strict, HMR `1421` on mobile, ignores `src-tauri/**`, pre-bundles Quill/marked/turndown |
| Bundle config | `src-tauri/tauri.conf.json` | `productName`, `identifier com.esuyo.markdown`, window `1200×800`, `targets: all` |
