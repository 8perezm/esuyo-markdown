# Reference (Tauri Commands + Settings)

Purpose: exact IPC contracts between `src/main.js` and `src-tauri/src/lib.rs`.

All commands are registered in `src-tauri/src/lib.rs` in `generate_handler!`: 21 from `lib.rs`, 2 from `watcher.rs` and 1 from `snap.rs`. Errors are returned as `Result<_, String>` and surface as rejected `invoke()` promises in JS.

## Which paths the commands accept

Every command that takes a path checks it against what the user chose outside the page (`src-tauri/src/access.rs`, rules in `grants.rs`):

- Inside a folder chosen with `pick_folder`: `.md` and `.markdown` files only. Scanning and watching work for that folder and its subfolders, and `reveal_in_explorer` for anything in it.
- A file chosen with `pick_save_file`: that file, whatever its extension.
- A Markdown file the operating system asked the app to open (see `take_launch_files`): that file, and without asking, every `.md` and `.markdown` file in its folder or below can be read and written, so its links work (not when it is at the top of a drive). Renaming, duplicating, deleting and restoring stay limited to the file itself, and the folder cannot be scanned or searched.
- Pictures (`png jpg jpeg gif webp bmp svg avif ico`) can be read from a chosen folder, and from the folder of any Markdown file chosen on its own, or below it (not when that file is at the top of a drive).
- Anything else fails with `Not in a folder you have opened`. Relative paths and `..` are refused. Symlinks inside a chosen folder are followed, as the scanner does.

The list is `access.json` in the app data folder (at most 50 folders, 200 files and 50 files opened from the operating system, newest first). On the first start without it, it is filled from the recent folders and open tabs in `settings.json`. Recent folders alone grant nothing after that.

## Commands

### `pick_folder(title?: string) → Option<String>`

Opens the native folder picker. Returns the absolute path or `null` when cancelled, and records the folder as chosen.

### `scan_md_files(folder_path: string, use_gitignore: boolean, hide_hidden_folders?: boolean, prefer_cache?: boolean) → MarkdownFile[]`

Recursively lists Markdown files. The walk runs on a blocking thread (`spawn_blocking`), so a large folder cannot freeze the window. With `prefer_cache`, the previous scan's listing is returned at once from the on-disk cache in the app data folder (`scan-cache/`, `src-tauri/src/scan_cache.rs`); the frontend then calls `revalidate_folder_scan`. Without it the tree is walked and the cache updated. Files and directories are collected in the same pass.

```ts
type MarkdownFile = {
  name: string;          // file stem, e.g. "welcome"
  path: string;          // absolute path
  relative_path: string; // relative to folder_path, e.g. "docs/intro.md"
  modified: number;      // last change, ms since the Unix epoch; 0 when unknown
};
```

- Matches extensions case-insensitively: `.md`, `.markdown`.
- Follows symlinks; sorts by lowercased `relative_path`.
- When `use_gitignore` is `true`: prunes directories matching the built-in blocklist (`node_modules .git .svn .hg dist build out target .next .nuxt .svelte-kit .cache .parcel-cache .turbo .vercel .netlify coverage .vscode .idea __pycache__ .pytest_cache .mypy_cache venv .venv env vendor Pods .gradle .terraform .expo`) plus root `.gitignore` patterns (plain names, `*`/`?` globs, and root-relative paths such as `a/b`, `**/name` and `a/**`; negations apply last-match-wins but cannot re-include a built-in folder or one below an already-pruned parent). Pruned folders are never descended into. When `false`: ignore rules do not apply.
- When `hide_hidden_folders` is `true` (the default when the argument is omitted): hidden folders are pruned too, regardless of `use_gitignore` — names starting with a dot, plus folders the operating system marks hidden (the Windows "Hidden" attribute, e.g. AppData). The opened folder itself is exempt.

### `scan_dirs(folder_path: string, use_gitignore: boolean, hide_hidden_folders?: boolean, prefer_cache?: boolean)`

Lists directories for the tree's "Show all folders" option, using the same ignore rules and cache as `scan_md_files`.

### `revalidate_folder_scan(folder_path: string, use_gitignore: boolean, hide_hidden_folders?: boolean) → void`

Re-walks a folder whose cached listing was just shown, updates the cache, and emits `folder-scan-updated` only when the listing changed. Skipped when a fresh scan covered the folder moments earlier in the same process.

### `search_files(folder_path: string, query: string, use_gitignore: boolean, hide_hidden_folders?: boolean) → SearchResults`

Searches the text of every file `scan_md_files` would list, ignoring case (`src-tauri/src/search.rs`).

```ts
type SearchResults = {
  files: { path: string; relative_path: string; hits: Hit[] }[];
  truncated: boolean;    // some matches were left out
};
type Hit = {
  line: number;          // 1-based
  text: string;          // the line, shortened around its first match
  ordinal: number;       // matches before this line, used to jump to this one
};
```

At most 20 lines per file and 500 in all. Files over 5 MB, and files that are not UTF-8, are skipped. Unsaved edits are not searched.

### `take_launch_files() → string[]`

The Markdown files the operating system asked the app to open, each one allowed from now on, with its neighbours as described above. Returns each request once. Windows and Linux pass them on the command line, so every double-click starts a new window; macOS sends them to the running app (see the `open-files` event).

### `read_file(file_path: string) → string`

Reads a file as UTF-8 (`src-tauri/src/lib.rs:247-254`). Errors when missing/not-a-file or unreadable.

### `read_image(path: string) → ArrayBuffer`

The bytes of a picture a document shows, up to 50 MB. `src/images.js` resolves the link against the document (a leading `/` means the top of the open folder) and shows the bytes through a `blob:` URL.

### `save_image` (raw body) `→ string`

Saves a pasted or dropped picture beside a document and returns the file name used. The request body is the picture; the headers `x-document` (the document's path) and `x-name` (the wanted file name) are URL-encoded. The document must be one the app may write. Only `png jpg jpeg gif webp bmp` names are accepted, and an existing file is never replaced: the name gets `-2`, `-3` and so on (`src-tauri/src/images.rs`). The file stays when the paste is undone or its link removed; the app never deletes a picture.

### `copy_images(from: string, to: string, pictures: string[]) → string[]`

Used after **Save As** to another folder. `pictures` are paths relative to the document `from`; each is copied to the same place relative to `to`. Both documents must be ones the app may write and each picture one it may read, up to 50 MB. Paths that leave the folder are refused and an existing file is never replaced. Returns the pictures that could not be copied; links that were already broken are not counted.

### `write_file(file_path: string, content: string) → void`

Overwrites/creates a file (`src-tauri/src/lib.rs:258-261`). Used for Save, Save As, and New File.

### `delete_file(file_path: string) → void`

Moves the file to the OS Recycle Bin/Trash via the `trash` crate (`src-tauri/src/lib.rs:265-272`). Not permanent until Trash is emptied.

### `pick_save_file(default_path?: string) → Option<String>`

Native save dialog with a Markdown filter, starting at `default_path`. Returns the chosen path or `null`, and records the file as chosen.

### `rename_file(from: string, to: string) → void`

Renames/moves a file. Rejects empty paths, identical source and destination (case-insensitively on Windows/macOS), a missing source and an existing destination. The frontend updates any open tab's path on success.

### `duplicate_file(path: string) → string`

Copies a file next to itself as `name copy.md`, then `name copy 2.md`, and so on. Returns the new normalized absolute path.

### `reveal_in_explorer(path: string) → void`

Reveals/selects a file in the OS file manager: `explorer /select,<path>` on Windows, `open -R` on macOS, and `xdg-open <parent>` on Linux. No extra plugin or shell capability is needed.

### `restore_from_trash(original_path: string) → void`

Finds a file in the OS trash by its original path (falling back to its file name) and restores it. Implemented on Windows and Linux via `trash::os_limited::list()` / `restore_all()`.

### `trash_restore_supported() → boolean`

Whether `restore_from_trash` works on this platform. When `false` the frontend confirms every delete and offers no Undo.

### `get_settings() → AppSettings`

Returns persisted settings, or `{ theme: "system", …defaults }` when `settings.json` is absent (`src-tauri/src/lib.rs:87-97`). Existing stored `light`/`dark` values are preserved.

### `save_settings(settings: AppSettings) → void`

Normalizes (`\` → `/`), dedupes, caps `recent_folders` at 10, then pretty-writes `settings.json` (`src-tauri/src/lib.rs:101-115`).

### `start_watching(folder_path: string, use_gitignore: boolean, hide_hidden_folders?: boolean) → void`

Starts (or replaces) the recursive file watcher for the open folder (`src-tauri/src/watcher.rs`). Events are debounced (400 ms / 100 ms tick) and filtered with the same ignore rules as `scan_md_files`, including hidden folders when that setting is on. Called by the frontend when a folder opens and whenever the ignore settings change.

### `stop_watching() → void`

Stops the active watcher. Called when the folder is closed.

### `get_app_version() → string`

The version compiled into the binary.

### `set_maximize_button_bounds(x, y, width, height) → void`

Places the native Snap Layouts hit target over the custom maximise button; values are CSS pixels (`src-tauri/src/snap.rs`). Does nothing outside Windows.

## Events (Rust → webview)

Local Tauri events need no extra capability (`core:default` includes event listen/emit). All paths are normalized to forward slashes.

| Event | Payload | Frontend reaction |
|-------|---------|-------------------|
| `folder-changed` | `{ folder }` | Debounced folder rescan (deferred while a dialog is open) |
| `folder-scan-updated` | `{ folder, files, dirs }` | The background cache check found changes; apply the fresh listing it carries (deferred while a dialog is open) |
| `file-changed` | `{ folder, path, relative_path }` | Reload a clean tab; dirty tabs get a Reload / Keep mine info bar |
| `file-removed` | `{ folder, path, relative_path }` | Close a clean tab; mark a dirty tab missing and show the same info bar |
| `open-files` | none | Call `take_launch_files` and open each file (macOS) |
| `snap-hover` / `snap-press` | `boolean` | Draw the maximise button's hover and pressed states |

Writes, deletes, renames, duplicates and trash restores made by the app register a content hash in `SelfWrites` and are suppressed for 5 s, so saving does not produce a false external-change notice.

## Settings schema (`AppSettings`, `src-tauri/src/lib.rs:16-40`)

| Field | Type | Notes |
|-------|------|-------|
| `recent_folders` | `string[]` | Newest first, max 10 |
| `theme` | `"system" \| "light" \| "dark"` | Fresh installs default `system` (follows Windows via `prefers-color-scheme`); legacy `light`/`dark` values still load |
| `default_font` | `string \| null` | Body font; JS fallback `Inter` |
| `header_font` | `string \| null` | Heading font; JS fallback `Merriweather` |
| `code_font` | `string \| null` | Code font; JS fallback `JetBrains Mono` |
| `default_font_size` | `number \| null` | px; fallback `16` |
| `header_font_size` | `number \| null` | px base for h1; fallback `26` |
| `code_font_size` | `number \| null` | px; fallback `14` |
| `zoom_level` | `number` | Percentage multiplier on the font sizes above: `50 \| 67 \| 75 \| 80 \| 90 \| 100 \| 110 \| 125 \| 150 \| 175 \| 200 \| 250 \| 300`. `#[serde(default = "default_zoom_level")]` — old files without the key load as `100` |
| `use_gitignore` | `boolean` | `#[serde(default = "default_true")]` — old files without the key load as `true` |
| `hide_hidden_folders` | `boolean` | `#[serde(default = "default_true")]` — old files without the key load as `true`; dot-named folders are not scanned or shown |
| `file_view` | `"list" \| "tree"` | `#[serde(default = "default_file_view")]` → `list` |
| `tree_show_all_dirs` | `boolean` | `#[serde(default)]` → `false` |
| `file_sort` | `"name" \| "modified"` | `#[serde(default = "default_file_sort")]` → `name`; `modified` is newest first |
| `sidebar_width` | `number` | `#[serde(default = "default_sidebar_width")]` → `264` CSS px; the splitter allows 180–480 |
| `locale` | `string \| null` | `#[serde(default)]` → follow the OS |
| `auto_save` | `boolean` | `#[serde(default = "default_true")]` → `true`; enabled writes dirty tabs to disk after a debounce |
| `auto_save_mode` | `"after_delay" \| "interval"` | `#[serde(default = "default_auto_save_mode")]` → `after_delay` (about 1.5 s after the last edit); `interval` keeps the old 60 s behaviour |
| `open_in_mode` | `"read" \| "edit"` | `#[serde(default = "default_open_in_mode")]` → `read` |
| `spellcheck` | `boolean` | `#[serde(default)]` → `false` |
| `show_formatting_bar` | `boolean` | `#[serde(default = "default_true")]` → `true` |
| `page_width` | `"narrow" \| "medium" \| "wide" \| "full"` | `#[serde(default = "default_page_width")]` → `medium` (640 / 800 / 1040 / unlimited base px, scaled by zoom) |
| `default_zoom` | `number` | `#[serde(default = "default_zoom")]` → `100`; applied to `zoom_level` at startup |
| `restore_tabs` | `boolean` | `#[serde(default = "default_true")]` → `true` |
| `folder_closed` | `boolean` | `#[serde(default)]` → `false`; set by Close folder so the next start shows the start page |
| `markdown_bullet` | `string` | `#[serde(default = "default_markdown_bullet")]` → `-` |
| `markdown_emphasis` | `string` | `#[serde(default = "default_markdown_emphasis")]` → `*` |
| `markdown_heading_style` | `"atx" \| "setext"` | `#[serde(default = "default_markdown_heading_style")]` → `atx` |
| `folder_tabs` | `object` | `#[serde(default)]` — per-folder tab state: normalized folder path → `{ tabs: string[], active: string \| null }`. Paths normalized to `/`, max 30 tabs per folder, entries pruned when the folder leaves `recent_folders` |
| `show_welcome_popover` | `boolean` | `#[serde(default = "default_true")]` → `true`; the once-a-day welcome popover, turned off from Settings → Welcome or by clicking Rate in the popover |
| `welcome_popover_last_shown` | `string` | `#[serde(default)]` → `""`; local day (`YYYY-MM-DD`) the popover last appeared |
| `welcome_popover_version` | `string` | `#[serde(default)]` → `""`; version that last reset the popover — on a version mismatch `main.js` (`loadSettings`) turns it back on, clears the shown day and saves, so an upgrade re-shows it once |

Every field added since the original release uses a `#[serde(default)]` or `default = "…"` function, so an older `settings.json` still loads. JS-side defaults are applied in `src/main.js` and `src/settings-page.js`. Storage path is `<app_data_dir>/settings.json`.

Several windows can run at once and share this file. A window writes only the settings it changed itself, onto what is in the file at that moment (`src/settings-merge.js`; `folder_tabs` folder by folder), and reads the folder history again before adding to it or clearing it. A change made in one window shows in another only after a restart. When two change the same setting, the later one wins.

## Frontend keyboard shortcuts

On Arabic, Hebrew, Persian, Urdu and Cyrillic keyboard layouts, shortcuts use the key at the US position (`latinKey` in `src/commands.js`). In a right-to-left interface the arrow keys that move through tabs, menus, the tree, segmented controls and the sidebar edge are mirrored; `Alt+←` and `Alt+→` stay Back and Forward.

| Keys | Action | Condition |
|------|--------|-----------|
| `ArrowDown` / `ArrowUp` | Move between visible tree rows (sidebar tree focused); scroll the document elsewhere | Tree only; never intercepted globally |
| `ArrowLeft` / `ArrowRight` | Collapse / expand a tree folder | Tree focused |
| `Enter` / `F2` / `Del` | Open / rename / delete the selected tree file | Tree focused |
| `Ctrl/⌘ + N` | New file | Always |
| `Ctrl/⌘ + O` | Open folder | Always |
| `Ctrl/⌘ + S` / `Ctrl/⌘ + Shift + S` | Save active tab / Save As | Always, including while typing |
| `Ctrl/⌘ + W` | Close active tab (offers to save if dirty) | Always |
| `Ctrl/⌘ + Tab` / `Ctrl/⌘ + PageDown` | Next tab | Always |
| `Ctrl/⌘ + PageUp` | Previous tab | Always |
| `Ctrl/⌘ + E` | Toggle Read ↔ Edit | Outside text fields, and in the document editor |
| `Ctrl/⌘ + /` | Toggle Source | Outside text fields, and in the document editor |
| `Ctrl/⌘ + Shift + L` | Toggle sidebar | Always |
| `Ctrl/⌘ + Shift + F` | Search in all files | Always |
| `Alt + ←` / `Alt + →` (`⌘[` / `⌘]` on macOS), or the side buttons of a mouse | Back / Forward | Always |
| `Ctrl/⌘ + P` | Quick open (files) palette | Always, including while typing |
| `Ctrl/⌘ + Shift + P` | Command palette | Always, including while typing |
| `>` in the palette | Switch from files to commands | Palette focused |
| `Ctrl+K Ctrl+S` | Keyboard shortcuts dialog | Outside the editor |
| `Ctrl/⌘ + F` / `Ctrl/⌘ + H` | Find / Replace (Replace from Read switches to Edit) | Document open; on Settings, `Ctrl+F` focuses the settings search |
| `F3` / `Shift + F3` | Next / previous match | Document open |
| `Ctrl/⌘ + B/I/U`, `Ctrl + K` | Bold / italic / underline, link | Editor |
| `Ctrl/⌘ + Shift + X`, `` Ctrl + ` `` | Strikethrough, inline code | Editor |
| `Ctrl/⌘ + 1/2/3` | Heading 1–3 | Editor |
| `Ctrl/⌘ + Shift + 8/7/Q` | Bulleted list, numbered list, quote | Editor |
| `Ctrl + Space` | Clear formatting | Editor |
| `Ctrl/⌘ + Shift + C` / `Shift + Alt + R` | Copy path / reveal in file manager | A file is open or selected |
| `Alt + F/E/V/H` | Open File / Edit / View / Help menu | Always |
| `Alt` alone / arrow keys | Focus / navigate the menu bar and open menus | Menu bar focused |
| `Ctrl/⌘ + Z` / `Ctrl/⌘ + Y` | Undo / Redo | Native in text fields, registry in Read mode |
| `Ctrl/⌘ + X/C/V/A` | Cut / Copy / Paste / Select all | Native in text fields |
| `Del` | Move active file to Recycle Bin | Outside text fields |
| `F5` | Rescan the current folder | Always |
| `Ctrl/⌘ + ,` | Open Settings | Always |
| `Ctrl/⌘ + +` (or `=`) | Zoom in one step | Always |
| `Ctrl/⌘ + -` | Zoom out one step | Always |
| `Ctrl/⌘ + 0` | Reset zoom to `100%` | Always |
| `Ctrl/⌘ + mouse wheel` | Zoom in / out (up / down), throttled; works anywhere in the app | Always |
| `Esc` | Close a menu/dialog/Settings, or clear the filter or search | Context-dependent |

Zoom is applied by scaling `--md-font-size`, `--md-heading-base-size` and `--md-code-font-size` on `:root`, so it affects both the rendered Markdown view and the WYSIWYG/source editors. It also scales the reading column, whose base width comes from the `page_width` setting (640 / 800 / 1040 px or unlimited), capped at `100%` of the available window width. The `100%` indicator in the status bar is clickable to reset.

Global shortcuts ignore text fields, `<select>`s and `contenteditable` regions except `Ctrl+S`, `Ctrl+Shift+S`, `Ctrl+W`, `Ctrl+P`, `Ctrl+Shift+P`, `Ctrl+Tab`/`Ctrl+PageDown`, zoom, sidebar, search in all files, Back, Forward, refresh and Settings (`Ctrl+,`); `Ctrl+E`, `Ctrl+/` and `Ctrl+1/2/3` also work inside the document editor. Modal dialogs own the keyboard. Editing keys (Undo/Redo/Cut/Copy/Paste/Select all) are left to the browser inside Quill and the source editor. Arrow keys are never intercepted globally so they scroll the document and work normally in fields. The menu bar, ⋯ menu and folder context menu are focusable `role="menuitem"` buttons with ↑/↓/Home/End/Esc navigation and focus returned to the invoker. Middle-clicking a tab also closes it. `Esc` closes the palette, shortcuts dialog, Settings or a menu before other overlays.

Errors no longer use `alert()`: `src/notify.js` shows an inline info bar or a toast, with the raw error behind a "Details" disclosure. Deleting a file moves it to the Recycle Bin immediately and offers **Undo** in a toast for about 8 s; the unsaved-changes dialog uses question titles with verb buttons in Windows order, and **Revert** (with its own confirmation) is the only way to discard edits without closing a tab. Modes are per tab; going back to Read keeps unsaved drafts. The status bar shows save state, auto-save, Ln/Col (Source only), word count, detected line endings, UTF-8 and zoom. The three default fonts (Inter, Merriweather, JetBrains Mono) are bundled under `src/fonts/` with their OFL licences; no Google Fonts request happens at startup.

## Capabilities (`src-tauri/capabilities/default.json`)

Window `main` is granted `core:default`; the window permissions the custom title bar needs (`allow-close`, `allow-start-dragging`, `allow-minimize`, `allow-toggle-maximize`, `allow-internal-toggle-maximize`, `allow-is-maximized`, `allow-is-decorated`, `allow-set-title`); `allow-destroy` (so the close-requested handler can quit after resolving unsaved tabs); and `shell:default`, used to open external links. The page has no dialog permissions: dialogs are opened by the app's own commands. File access goes only through the app's own commands above. `core:default` also covers listening for the local watcher events. `reveal_in_explorer` uses the OS `Command` API directly.
