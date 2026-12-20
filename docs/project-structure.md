# Project Structure

Purpose: directory layout and what each part owns.

```text
esuyo-markdown/
├── index.html                  # App entry — menu bar row, palette, sidebar, viewer/editor tabs, settings, status bar, dialogs
├── package.json                # Frontend deps + scripts (dev / build / preview / tauri)
├── package-lock.json
├── vite.config.js              # Dev server (port 1420 strict), HMR, optimizeDeps prebundle
├── src/
│   ├── main.js                 # Frontend logic: scan/render/modes/edit/save/tabs/file ops/keyboard/watcher
│   ├── commands.js             # One command registry for menus, palette, shortcuts and dialogs
│   ├── disk-guard.js           # Stops saves from overwriting files changed outside the app
│   ├── sanitize.js             # Cleans HTML from documents before it reaches the page
│   ├── menus.js                # Menu bar and context menus with keyboard nav
│   ├── markdown-roundtrip.js   # Keeps Markdown intact through the rich-text editor
│   ├── keyboard.js             # Single shortcut dispatcher over the registry
│   ├── find.js                 # Find and replace in Read, Edit and Source
│   ├── search-pane.js          # Search in all files (sidebar pane)
│   ├── images.js               # Pictures stored with a document
│   ├── callouts.js             # GitHub-style callouts in Read and print
│   ├── direction.js            # Right-to-left text, block by block (display only)
│   ├── table-direction.js      # Table tools in a right-to-left table
│   ├── math.js                 # Formulas: drawn with KaTeX, kept through the editor
│   ├── diagrams.js             # Mermaid diagrams, shown as images
│   ├── nav-history.js          # Back and Forward
│   ├── links.js                # Links between files: update on rename, "Linked from"
│   ├── welcome.js              # Once-a-day welcome popover (store link, upgrade reset) + its dialog wiring
│   ├── settings-merge.js       # Settings shared between windows
│   ├── titlebar.js             # Custom title bar behaviour (Windows)
│   ├── palette.js              # Quick-open + command palette (fuzzy match, recency, highlight)
│   ├── settings-page.js        # Full-page settings controller (sections, find, immediate save)
│   ├── icons.js                # Inline SVG icon hydration from data-icon
│   ├── notify.js               # Inline info bar + toast helper (replaces alert(), carries Undo)
│   ├── style.css               # App chrome: sidebar, tabs, status bar, menu, settings, dialogs
│   ├── markdown-theme.css      # Rendered-Markdown typography only (separate from app chrome)
│   └── fonts/                  # Bundled Inter/Merriweather/JetBrains Mono WOFF2 + OFL licences
├── src-tauri/
│   ├── Cargo.toml              # Rust deps: tauri v2, dialog plugin, serde, walkdir, trash, notify
│   ├── tauri.conf.json         # productName, version, identifier, devUrl, bundle targets
│   ├── tauri.windows.conf.json # Merge config: undecorated window for the custom title bar
│   ├── tauri.microsoftstore.conf.json  # Merge config: offline WebView2 for Store bundle
│   ├── build.rs                # tauri-build hook
│   ├── capabilities/
│   │   └── default.json        # Capability allow-list (core + dialog open/save)
│   ├── icons/                  # App + Store logos (incl. StoreLogo.png, Square*Logo.png)
│   ├── msix/
│   │   └── AppxManifest.template.xml   # Tokenized manifest expanded by scripts/build-msix.ps1
│   └── src/
│       ├── lib.rs              # File and settings commands + folder scan walk
│       ├── access.rs           # Which paths the file commands accept (access.json)
│       ├── grants.rs           # The path rules, tested by src-tauri/tests/grants.rs
│       ├── ignore.rs           # Built-in ignore list, .gitignore matching, hidden folders; tested by src-tauri/tests/ignore.rs
│       ├── scan_cache.rs       # On-disk cache of folder scan listings; tested by src-tauri/tests/scan_cache.rs
│       ├── search.rs           # Matching lines in a file, tested by src-tauri/tests/search.rs
│       ├── images.rs           # Saving a picture, tested by src-tauri/tests/images.rs
│       ├── watcher.rs          # 2 watch commands, debounced events, self-write suppression
│       ├── snap.rs             # Windows 11 Snap Layouts for the custom maximise button
│       └── main.rs             # Thin entry → esuyo_markdown_lib::run()
├── sample/
│   ├── en/                     # welcome.md + 25 city and region .md files (open via Open Folder)
│   └── de/ es/ fr/ …           # The same documents in the other Store listing languages
├── images/
│   ├── normal-view.png / dark-mode.png / editing-mode.png
│   ├── raw-source-editing.png / welcome.png / settings.png
├── store-assets/               # Microsoft Store listing: images, copy, docs and tooling
│   ├── upload/                 # The five listing images, plus one folder per language
│   ├── listing-source/         # Copy that the import CSV is built from
│   ├── listings/               # Record of each language's listing text in Partner Center
│   ├── docs/                   # Listing copy, imagery guide, Partner Center runbook, languages
│   └── scripts/                # Image capture, CSV, rank tracking and checklist scripts
├── scripts/
│   └── build-msix.ps1          # Stages exe + logos, expands manifest, packs unsigned .msix
├── test/
│   ├── test-table-better.html  # Manual table-editing fixture (open in browser, no runner)
│   ├── test-editor-view.html   # Manual editor-view fixture (open in browser, no runner)
│   ├── test-untrusted-html.md  # Harmless attack HTML that must never run (open in the app)
│   ├── test-rtl.md             # Arabic and Hebrew with English mixed in (open in the app)
│   └── app/                    # `npm test`: the real app in a headless browser
├── .github/workflows/publish.yml  # Version-bump → tests → matrix build → Release → Store submit
├── .github/workflows/test.yml     # npm test and cargo test; publish.yml calls it
├── PRIVACY.md                  # Privacy policy (local-only; bundled fonts, no startup network use)
├── LICENSE                     # GNU AGPL v3
└── docs/
    ├── architecture.md         # Stack + data flow (this set)
    ├── project-structure.md    # This file
    ├── development.md          # Local dev setup and workflows
    ├── build-and-deployment.md # Production builds, CI, Store submission
    ├── reference.md            # Tauri command + settings reference
    ├── ai-assistant-plan.md    # Proposal: OpenAI-compatible AI assistant (not implemented)
    └── git-sync-plan.md        # Proposal: Git clone/status/push/pull via system git (not implemented)
```

## Notes

- The frontend backend boundary is `invoke()` in `src/main.js` (and `src/titlebar.js`) ↔ 21 `#[tauri::command]` functions in `lib.rs`, 2 in `watcher.rs` and 1 in `snap.rs`, all registered in `generate_handler!`. Rust also pushes `folder-changed` / `file-changed` / `file-removed` / `folder-scan-updated` and `snap-hover` / `snap-press` events back to the webview (and `open-files` on macOS).
- `concepts/` holds the approved redesign mockups and rollout brief — specification material, not shipped code.
- `dist/` (Vite output) and `src-tauri/target/` (Rust output) are git-ignored (`.gitignore:2-3`, `.gitignore:11`) and generated by builds.
- `src-tauri/Cargo.lock` exists on disk but is git-ignored (`.gitignore:12`); CI restores it from scratch.
- `src-tauri/gen/` is Tauri-generated schemas, also ignored (`.gitignore:42`).
- The two `*-plan.md` files in `docs/` are **design proposals**, not current behavior. They are preserved as-is and linked from the README for visibility.
- The HTML files in `test/` are manual fixtures. The automated tests are `test/app/` and `src-tauri/tests/` (see `docs/development.md`).
