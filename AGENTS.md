# AGENTS.md

## What this is

Esuyo Markdown — a local-only desktop Markdown reader/editor. Tauri v2 app: Rust backend (`src-tauri/`) + vanilla JS/Vite frontend (`src/`). No framework. Windows is the main target; CI also builds macOS and Linux.

## Layout

- `index.html` — app shell (menu/title bar, sidebar, viewer/editor tabs, settings page, status bar, dialogs)
- `src/main.js` — most frontend logic (large: folder scan, rendering, modes, Quill setup, save, tabs, file operations, files opened from the system). Prefer a focused module for new, self-contained behaviour
- `src/` modules:
  - `commands.js` (command registry), `keyboard.js` (shortcut dispatcher), `menus.js` (menu bar, context menus), `palette.js` (quick open, command palette)
  - `markdown-roundtrip.js` (keeps Markdown intact through the editor), `disk-guard.js` (stops saves overwriting outside changes), `find.js` (find and replace), `search-pane.js` (search in all files)
  - `images.js` (pictures stored with a document), `math.js` (formulas, drawn and kept through the editor), `diagrams.js` (Mermaid), `callouts.js`, `nav-history.js` (Back and Forward), `links.js` (updating links on rename, "Linked from")
  - `settings-merge.js` (settings shared between windows)
  - `settings-page.js`, `notify.js` (info bar and toast), `titlebar.js` (Windows caption buttons), `icons.js`, `sanitize.js` (cleans HTML from documents)
- `src/style.css` — app chrome; `src/markdown-theme.css` — rendered Markdown typography; `src/fonts/` — bundled fonts and licences
- `src/i18n/` — one flat key→string dictionary per supported locale (`*.js`), plus locale resolution / `t()` / `tp()` / interface direction (`index.js`); adding a locale means adding a dictionary and registering it in `index.js`
- `src-tauri/src/` — `lib.rs` (file and settings commands, scan/ignore logic), `access.rs` and `grants.rs` (which paths those commands accept), `search.rs` (text matching), `images.rs` (saving pictures), `watcher.rs` (file watching), `snap.rs` (Windows Snap Layouts); `main.rs` is a thin entry point
- `src-tauri/tauri.conf.json` — product name/version, `devUrl` port 1420, bundle config. `tauri.windows.conf.json` (undecorated window) repeats the whole window entry, so change window settings in both
- `sample/` — demo Markdown, one folder per language (`en/` is the original; file and folder names are translated too, and `store-assets/scripts/sample-names.json` maps them for the screenshot script). Change every language when the English changes (the `ar`, `he`, `fa` and `ur` copies are still shortened); `test/` — manual HTML fixtures
- `docs/` — architecture, development, build, reference. `TODO.md` lists open problems; `concepts-differences.md` records where the app departs from the mockups; `*-plan.md` files are proposals, not implemented behavior
- `concepts/` — UI mockups, the redesign brief and its reviews
- `store-assets/` — everything for the Microsoft Store listing: images (`upload/`), listing copy (`listing-source/` is what gets imported, `listings/` records what Partner Center holds), `docs/` and `scripts/`. `scripts/capture.mjs` regenerates the images and the README screenshots in `images/` (see `store-assets/docs/store-imagery.md`)
- `scripts/` — `build-msix.ps1`, used by the release build. Files the release uses stay outside `store-assets/`: this script, `src-tauri/msix/` and `src-tauri/tauri.microsoftstore.conf.json`
- `dist/`, `src-tauri/target/`, `src-tauri/gen/`, `Cargo.lock` are generated/ignored

## Commands

```powershell
npm ci                 # install frontend deps
npm run dev            # Vite only (port 1420); native invoke() calls fail in browser
npx tauri dev          # full app with hot reload
npm run build          # frontend -> dist/
npm test               # saving and feature tests (headless Edge/Chrome)
cargo test --manifest-path src-tauri/Cargo.toml   # path rules, text matching, saving pictures
npx tauri build        # bundled desktop app
cd src-tauri; cargo check
```

On Windows use the GNU Rust target with `w64devkit` on `PATH` for `dlltool.exe`; run from an Administrator terminal if Defender blocks Cargo build scripts. Setup:

```powershell
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
$env:Path += ";C:\tools\w64devkit\w64devkit\bin;$env:USERPROFILE\.cargo\bin"
```

Full docs: `docs/development.md`, `docs/build-and-deployment.md`.

## Conventions & gotchas

- Frontend↔backend boundary is `invoke()` ↔ `#[tauri::command]` fns. Register new commands in `generate_handler!`. Rust errors surface as rejected promises in DevTools. New window, dialog or plugin APIs need a permission in `src-tauri/capabilities/default.json`.
- A command that takes a path must check it first with `access::check_file` (read and write), `check_change` (rename and delete), `check_folder`, `check_image` or `check_visible`. Only the Rust dialog commands and `take_launch_files` (files the operating system passed in) grant access; don't add another way, and don't open dialogs from the page.
- Several windows can run at once and share `settings.json`. Save through `persistSettings`, which writes only what this window changed (`settings-merge.js`), and call `adoptFolderHistory` before adding to or clearing the folder history.
- The file types are listed twice: `bundle.fileAssociations` in `tauri.conf.json` and the MSIX manifest template.
- App actions go in the registry in `commands.js`; menus, palette, shortcuts and the shortcuts dialog all read it. Don't add separate global `keydown` handlers.
- Report problems with `notify()`, not `alert()`.
- Treat document content as untrusted. Don't add ways for it to reach the live page as HTML without cleaning it with `sanitizeHtml` (`sanitize.js`); use `DOMParser` when you only need to inspect it. The content security policy in `tauri.conf.json` applies only to built apps, not `tauri dev`: no inline or remote scripts, and any new outside connection needs adding there.
- Writes to disk must keep going through the tab save path, which serializes writes and checks `disk-guard.js` first.
- `vite.config.js` port is strict (1420) and must match `tauri.conf.json` `devUrl`. New frontend deps that get optimized should be added to `optimizeDeps.include` to avoid stale "Outdated Optimize Dep" 504s.
- Keep settings schema changes backward-compatible: use `#[serde(default)]` on new `AppSettings` fields. Settings live in OS app-data `settings.json`; paths are normalized to forward slashes; recent folders capped at 10, tab lists at 30.
- File discovery uses `.gitignore` + a built-in ignore list (`BUILTIN_IGNORE_DIRS` in `lib.rs`). The scanner, tree and watcher must stay consistent.
- All user-facing text goes through i18n: static HTML uses `data-i18n` / `data-i18n-title` / `data-i18n-placeholder` / `data-i18n-aria-label` attributes, JS uses `t()` / `tp()`. Whenever you add, remove, reword, or fix application text (labels, tooltips, dialogs, empty states, About, settings/font labels), update the key in **every** dictionary in `src/i18n/` — keys must stay in sync, missing keys fall back to English with a dev warning. Use whole-sentence keys (never concatenate translated fragments or glue on a translated verb); plural keys use `_one` / `_other` suffixes via `tp()` (add `_zero` / `_two` / `_few` / `_many` where the locale needs them). A right-to-left locale also goes in `RTL_LOCALES` in `index.js`. Keep interpolated filenames/user data in `textContent`, never `innerHTML`.

## Right-to-left

Arabic, Hebrew, Persian and Urdu are supported, and two directions are kept apart: the interface follows the interface language, document text follows its own content (`direction.js`).

- Direction is display only. Never write `dir` attributes or invisible direction marks to a file.
- Style with logical CSS (`margin-inline-start`, `inset-inline-end`, `text-align: start`), not left and right. Code, paths and key names stay left to right.
- The table tools assume the first column is on the left; `table-direction.js` corrects them.
- Handlers for Left and Right arrows go through `logicalKey()`; ask `isRtl()` before positioning anything by hand.
- After editor changes, edit and save `test/test-rtl.md` (a copy) and diff it.

## Edit mode and Markdown fidelity

Saving from Edit mode converts editor HTML back to Markdown, and has damaged files before. Take care with `parseMarkdownForEditor`, `convertEditor`, `getEditorMarkdown` and `stripTableTemporaryArtifacts` in `main.js`, and with `markdown-roundtrip.js`.

- Quill's `getSemanticHTML()` returns every space as `&nbsp;`. Keep `restoreSpaces()` in the conversion.
- Only edited blocks are converted. Untouched blocks are copied from the original text, including front matter, comments, link definitions and line endings.
- If an edited block holds something the editor can't represent, the save is held until the user chooses **Save anyway** or reverts. Never bypass this, including from auto-save.
- Anything the editor should keep needs both an editor format and a Turndown rule.
- A picture's path is kept in `data-document-src` while a `blob:` URL is shown. Never let the blob URL reach the saved text.
- Tables are especially fragile.

## Testing

Run `npm test` after any change near editing, saving, search or opening files, and `cargo test` after changing the path rules, the matching or picture saving. GitHub runs both (`.github/workflows/test.yml`), and a release waits for them. Then verify manually: `cargo check`, `npm run build`, then `npx tauri dev` and exercise `sample/en/` (open folder, read/edit/source mode, save, new file, rename, delete to Recycle Bin, find and replace, settings, theme/fonts, `.gitignore` toggle). HTML fixtures: `test/test-table-better.html`, `test/test-editor-view.html`. `test/test-untrusted-html.md` checks that HTML in documents never runs.

- For any change near editing or saving: **edit and save** files in Edit mode, then diff them. Only the edited lines should change. Opening and switching modes is not enough.
- Work on copies of `sample/` files, not the tracked ones.
- `npx tauri dev --config store-assets/scripts/capture.conf.json` runs a copy with its own settings, leaving your real ones alone. Only one copy can use port 1420.
- A running `tauri dev` reloads when files change, which drops unsaved edits in that window.

## Documentation

- Update `docs/architecture.md`, `docs/project-structure.md` and `docs/reference.md` when modules, commands, settings or shortcuts change.
- After visible UI changes, regenerate the screenshots and check `store-assets/docs/store-listing.md` still matches.

## Releases

- Remotes: `origin` (Azure DevOps) and `public` (GitHub).
- A push to `main` on GitHub builds all three platforms and **publishes a release** (`.github/workflows/publish.yml`). Pushes that change only Markdown files (`*.md`, in any folder) or files under `docs/`, `images/` or `store-assets/` are skipped; use `[skip ci]` for other pushes that shouldn't release.
- The version is in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`. The release job bumps the patch number and commits it to GitHub's `main`, so fetch `public` before pushing. If you change it by hand, change all three.
