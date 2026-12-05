# Implementation brief: Esuyo Markdown UI redesign

> Give this whole file to the implementing model as its prompt. It is self-contained, but it expects to run inside this repository with file, shell and build access.

---

## Your role and goal

You are implementing a UI redesign of **Esuyo Markdown**, a local-only desktop Markdown reader/editor (Tauri v2: a Rust back end in `src-tauri/`, a vanilla JS/Vite front end in `src/`, no framework). The owner approved every proposal in the `concepts/` folder. Your job is to make the real app behave and look like those concepts, in three phases, without losing user data and without breaking any of the 76 translations.

Work on the current branch (`6_ui`). Commit at the end of each phase (and more often if you like). Do not push, open a pull request or bump the version unless asked.

## Read these first, in this order

1. `AGENTS.md`: project rules. It overrides anything here that conflicts with it, especially the i18n rules.
2. `concepts/README.md`: the problems found and how each proposal maps onto the code. **This is your main spec.**
3. `concepts/index.html`: the findings table (P1/P2/P3 with code locations) and the three rollout phases.
4. Open the concepts in a browser and use them; they are interactive:
   - `concepts/01-main-window.html`: the main window. Numbered orange pins and the right-hand notes panel explain each change. Deep links jump to states: `?demo=edit|source|palette|commands|menu|context|outline|dirty|start|filter|infobar`, plus `&theme=dark` and `&notes=off`.
   - `concepts/02-settings.html`: the settings page (`#appearance`, `#editor`, `#files`, `#language`, `#shortcuts`, `#about`).
   - `concepts/03-dialogs.html`: every dialog today beside its replacement, plus "House rules for future dialogs" at the bottom. Follow those rules for any dialog you add.
5. The current code: `index.html` (app shell, about 465 lines), `src/main.js` (about 2,590 lines), `src/style.css`, `src/markdown-theme.css`, `src/i18n/index.js` and `src/i18n/en.js`, and `src-tauri/src/lib.rs`.

### How to use the concepts

- **They are a visual and behavioural spec, not code to copy.** The mockups use a toy Markdown renderer (`mdToHtml` / `htmlToMd`) and fake data. The real app uses Quill and Turndown with fragile table round-trips (`parseMarkdownForEditor`, `getEditorMarkdown`, `cleanHtmlForTurndown`, `stripTableTemporaryArtifacts`). Keep the real pipeline. Never replace it with the mockup's.
- **Reuse `concepts/shared.css` freely.** Port its design tokens (light and dark), `.btn`, `.icon-btn`, `.menu*`, `.scrim`/`.dialog*` and the `:focus-visible` rule into `src/style.css`, mapping them onto the existing CSS variables where they overlap. Drop `.note-pin` and `.concept-nav`; they exist only for the mockups.
- Copy layout, spacing, wording, keyboard behaviour and ARIA roles from the mockups. Where a mockup only shows a toast like "Opens the system folder picker", wire up the real action.
- Where a mockup and this brief disagree, this brief wins. Where the real code makes a mockup behaviour impossible or unsafe, pick the closest safe behaviour and note it in your phase report.

## Decisions already made

The README lists three open questions. The owner approved the concepts as drawn, so:

| Question | Decision |
|---|---|
| Custom title bar or native? | **Custom** (Phase 3), as in `01-main-window.html`. If Windows 11 Snap Layouts can't be kept working on the maximise button, fall back to the native title bar plus a 32 px menu-bar row under it, and say so in your report. |
| Default mode? | Files open in **Read** mode. Add an "Open files in" setting (Read / Edit), as in the Editor page of the settings concept. |
| Settings: page or tab? | **A full page with a back button**, as in `02-settings.html`. |

Also settled:
- **Shortcut conflict:** the concept's shortcuts dialog lists Ctrl+0 both for "Reset zoom" and for "Paragraph (in editor)". **Ctrl+0 always resets zoom.** Use Ctrl+1, Ctrl+2 and Ctrl+3 for Heading 1–3. Paragraph has no shortcut and is set from the block-style picker.
- **Fonts:** bundle the three default fonts (Inter, Merriweather and JetBrains Mono, as WOFF2 under `src/fonts/` with `@font-face`) and remove the `fonts.googleapis.com` links in `index.html`. Keep `loadGoogleFont` for fonts the user picks in Settings, but make it fail quietly: fall back to the bundled or system font and log a warning, with no error dialog. Check each font's licence (all three are OFL) and keep the licence files next to them.

## Non-negotiable rules

1. **Never lose user edits.** Only an explicit "Don't save" or "Revert" (both behind a confirmation) may discard changes. After every change that touches modes, tabs, rendering or closing, check that a dirty tab stays dirty, keeps its text and still triggers the unsaved-changes dialog on close.
2. **i18n on every string** (see AGENTS.md):
   - Static HTML uses `data-i18n`, `data-i18n-title` and `data-i18n-aria-label`. JS uses `t()` and `tp()`.
   - Every key you add, rename or remove must change in **all 76 dictionaries** in `src/i18n/`, with real translations, not English copies. Missing keys fall back to English with a dev warning; treat any such warning as a bug.
   - Use whole-sentence keys and never concatenate fragments. Plurals use `_one` / `_other` (and `_two` / `_few` / `_many` where a locale's `Intl.PluralRules` needs them).
   - Put filenames and user data in `textContent`, never in `innerHTML`.
   - Shortcut labels such as "Ctrl+S" are not translated.
   - Example keys are in the README's "Impact on translations" section.
   - Write a small Node script in a temporary location (not committed) that loads every dictionary and reports missing or extra keys compared with `en.js`. Run it at the end of every phase.
3. **Settings stay backward-compatible.** Every new `AppSettings` field gets `#[serde(default)]` (or a `default = "..."` function) so that an old `settings.json` still loads. The existing `theme` values `"light"` and `"dark"` must keep working when you add `"system"`. Keep the existing `auto_save: bool`, and add the mode as a separate field.
4. **New Tauri commands** go in `lib.rs` and must be registered in `generate_handler!`. If a new plugin is added (for example `tauri-plugin-opener`), update `Cargo.toml`, `package.json` and `src-tauri/capabilities/` permissions as that plugin's docs require.
5. **Accessibility is part of "done":**
   - Every interactive element is a real `<button>`, `<input>` or similar, or has the right `role` and `tabindex`.
   - Menus use `role="menu"` / `menuitem` with arrow-key navigation, Home/End, Esc, and focus returned to the invoker. The tree uses `role="tree"` / `treeitem` with `aria-expanded`, and the mode switch uses `role="radiogroup"` / `radio`.
   - Every control shows a visible `:focus-visible` ring.
6. **Global shortcuts must not fire inside text fields.** Ignore them when the event target is an `input`, `select` or `textarea` or is `contenteditable`, except for the ones that should work everywhere (Ctrl+S, Ctrl+W, Ctrl+P, Ctrl+Shift+P, Ctrl+Tab and zoom).
7. **Keep `main.js` manageable.** You may split new code into modules under `src/` (for example `commands.js`, `menus.js`, `notify.js`, `statusbar.js`, `sidebar.js`, `settings-page.js`, `dialogs.js`), imported from `main.js`. Do not restructure existing code just for its own sake; move it only where a feature needs it.
8. **Don't add a framework or a UI library.** Vanilla JS and CSS only. Don't add npm dependencies unless one is clearly needed; if you do, add it to `optimizeDeps.include` in `vite.config.js` when Vite pre-bundles it.

## The plan

Each phase must build and run on its own, and each ends with the verification steps in the next section. Don't start a phase until the previous one passes.

### Phase 1: Fixes (low risk, no layout change)

1. **Cancel must not discard silently.** Today `cancelBtn` (near `src/main.js:2397`) calls `exitEditMode()`, which clears `tab.dirty`. Until Phase 2 removes Cancel, a dirty tab gets a confirmation first: "Discard changes to “{file}”?" with **Discard** (danger) and **Keep editing**. A clean tab exits Edit mode straight away.
2. **Remove the global ↑/↓ file switching** (the `keydown` handler around `src/main.js:2316–2370`). Arrow keys must scroll the document and work normally in form fields. Ctrl+Tab and Ctrl+PageUp/PageDown already switch tabs. File-to-file arrow navigation comes back in Phase 2, only while the sidebar tree has focus. Apply rule 6 to every global handler (there are also `keydown` listeners at about lines 1416 and 2154).
3. **Make the ⋯ menu and the folder context menu keyboard-accessible.**
   - Turn the `div.menu-item` elements into `<button role="menuitem">`.
   - Add roving focus (↑/↓/Home/End), Enter/Space to activate, and Esc to close with focus returned to the button that opened it.
   - Port the `.menu*` styles and the `:focus-visible` rule from `shared.css`.
4. **Rewrite the unsaved-changes dialog** (`showDirtyDialog`, `finishDirtyDialog` and `resolveDirty`), following panels 2 and 3 of `03-dialogs.html`:
   - One dirty file: the title is "Save changes to “{file}”?" and the buttons are **Save** (primary), **Don't save** and **Cancel**, in that order (the Windows order).
   - Several files: the title is "Save changes to {count} files before closing?" (plural keys), and the file list keeps its checkboxes.
   - Retire the fragment keys (`dialog.dirty.saveSelected*`, `dialog.dirty.discard*`) and replace them with whole-sentence keys.
5. **Rewrite the delete dialog** (`showDeleteConfirm`), following panel 4: the title is "Move “{file}” to the Recycle Bin?" and the buttons are **Move to Recycle Bin** and **Cancel**. The Undo toast comes in Phase 2.
6. **Add a `notify({ kind, title, message, actions, timeout })` helper** that shows either an inline info bar at the top of the document area or a toast (bottom centre) with optional action buttons, as in panels 6 and 7 and `?demo=infobar`. Replace **all 8 `alert()` calls** (in `saveTabToDisk`, `resolveDirty`, `openFolder`, `openFolderByPath`, `createNewFile`, `createNewFileInFolder`, the delete handler and `saveFileAs`). Show a friendly translated sentence, and put the raw Rust error behind a "Details" disclosure or in the console.
7. **Stop new files from re-rooting the workspace.** `createNewFile()` (about line 1654) calls `openFolderByPath(parentDir)`. Instead, rescan the current root and open the new file in a tab. If the file was saved outside the current root, open it in a tab without changing the root. The proper inline-rename flow comes in Phase 2.
8. **Bundle the fonts** as described under "Decisions already made".
9. **Theme follows Windows.**
   - Add `"system"` as a theme value and make it the default for new installs. Existing users keep their stored value.
   - Resolve it with `matchMedia('(prefers-color-scheme: dark)')` and listen for changes.
   - `applyTheme` must handle all three values.
   - The current toggle button that shows the *action* ("Switch to dark") can stay until Phase 2, but its label must describe the current state.

Commit message suggestion: `UI phase 1: safe Cancel, keyboard fixes, Windows-style dialogs, notify() instead of alert(), local fonts, system theme`.

### Phase 2: Layout (the document area, sidebar, status bar and settings)

1. **Read · Edit · Source switch** (pin 4 in `01-main-window.html`, `?demo=edit`, `?demo=source`). This replaces `#edit-toggle-btn`, `#edit-actions` (the Save and Cancel buttons) and `#source-checkbox-label`.
   - Add `setTabMode(tab, 'read' | 'edit' | 'source')`, built on the existing `enterEditMode`, `switchToSourceMode`, `switchToWysiwygMode` and `exitEditMode`.
   - **Going from Edit or Source back to Read keeps `tab.dirty` and the edited text.** Read mode then renders from `getEditorMarkdown(tab)`, not from disk.
   - The mode is stored per tab. Ctrl+E toggles Read ↔ Edit, and Ctrl+/ toggles Source.
   - Add `revertTab(tab)` behind a confirmation ("Revert “{file}” to the saved version?"). It is reachable from the ⋯ / File menu and is the only way to discard edits without closing the tab.
   - Save (Ctrl+S) works in every mode, and so does Save As (Ctrl+Shift+S).
   - Below the tab strip, show the breadcrumb on the left and the mode switch plus ⋯ on the right, as in the mockup.
2. **Formatting bar in Edit mode** (`?demo=edit`):
   - A block-style picker (Paragraph, Heading 1–3, Quote, Code block), formatting buttons with tooltips that include the shortcut, then Undo and Redo.
   - Restyle the existing Quill toolbar from `buildToolbarHtml()` rather than replacing Quill.
   - Add a "Show formatting bar" setting.
3. **Status bar** (pin 7): a new `<footer id="status-bar">` with these items:
   - Save state (Saved, Unsaved changes, Saving…, or Save failed, the last one clickable to retry).
   - An Auto-save toggle.
   - Ln/Col (Source mode only), word count, line endings (CRLF or LF, detected from the file) and UTF-8.
   - Zoom as − / % / +, with `#zoom-indicator` moved here; clicking the % resets it to 100%.
   - Hide items that don't apply instead of greying them out.
4. **Auto-save becomes a debounce.**
   - Add `AppSettings.auto_save_mode: String` with `#[serde(default)]`. The values are `"after_delay"` (the default: save about 1.5 s after the last edit) and `"interval"` (the current 60 s behaviour).
   - Auto-save works in Edit and Source modes, and in Read mode for tabs that still have unsaved edits.
   - Never auto-save while a dialog is open, and never during a save already in progress (`tab.saving`).
   - The status bar shows the state.
5. **Tabs:**
   - The active tab visually joins the document panel.
   - A dirty tab shows a dot that turns into × on hover (the VS Code pattern).
   - Middle-click closes a tab.
   - A tab context menu offers Close, Close others, Close to the right, Copy path and Reveal in File Explorer (`?demo=context`).
   - Closing a dirty tab uses the Phase 1 dialog.
6. **Sidebar** (pins 2 and 3, `?demo=outline`, `?demo=filter`):
   - **Folder switcher** at the top. It replaces `#app-title-row` and `#open-folder-btn`. It shows the folder name, and its dropdown lists recent folders, Open folder… (Ctrl+O) and Close folder.
   - **Header buttons:** New file, Collapse all, and ⋯ for view options. The ⋯ menu absorbs `#file-view-bar`: List / Tree, Show all folders, and Respect .gitignore.
   - **Files / Outline** segmented switch.
     - The outline is built from the headings in `#rendered-content-inner`, or from the editor in Edit and Source modes.
     - Clicking a heading scrolls to it.
     - The current heading is tracked with an `IntersectionObserver` and highlighted.
   - **Filter box** (Ctrl+Shift+F). It filters `currentFiles` on the client, matches the path as well as the name, shows the path as a hint and highlights the match. Esc clears it.
   - **Theme and Reload leave the sidebar.** Theme moves to Settings, and in Phase 3 also to View → Theme. Reload becomes F5, and in Phase 3 becomes automatic.
7. **File context menu and file operations** (pin 5, `?demo=context`):
   - The menu on a file in the tree offers Open, Rename (F2), Duplicate, Copy path, Copy relative path, Reveal in File Explorer and Move to Recycle Bin (Del). Folders keep "New file here" and gain Reveal and Copy path.
   - New commands in `lib.rs`:
     - `rename_file(from, to)`: fail if the target exists, and update any open tab's path.
     - `duplicate_file(path) -> new_path`: name the copy "name copy.md", then "name copy 2.md", and so on.
     - `reveal_in_explorer(path)`: either add `tauri-plugin-opener` and use `revealItemInDir`, or run `explorer /select,<path>` with `std::process::Command`. On other platforms, open the parent folder.
     - `restore_from_trash(original_path)`: use `trash::os_limited::list()` and `restore_all()`, available on Windows and Linux.
   - **Rename** happens inline in the tree (the input replaces the label, Enter commits and Esc cancels) and checks for invalid characters and existing names.
   - **Delete** moves the file to the Recycle Bin straight away, with no confirmation dialog, and shows a toast "Moved “{file}” to the Recycle Bin" with **Undo** for about 8 s (panel 4, proposed). The confirmation dialog is kept only where Undo isn't available; if restore fails, say so in a notify().
   - **Delete leaves the document toolbar.**
8. **New file flow** (panel 5): New file (Ctrl+N, or "New file here") creates `Untitled.md` (then `Untitled 2.md`, and so on) in the selected folder, or in the root if none is selected. It shows it in the tree in inline-rename mode with the base name selected, and opens it in Edit mode after the rename is confirmed. No system Save dialog appears, and the root never changes.
9. **Keyboard support in the tree:**
   - ↑/↓ move between rows and ←/→ collapse and expand folders.
   - Enter opens a file, F2 renames it and Del deletes it.
   - Typing a letter jumps to the next item that starts with it.
   - Use roving `tabindex` so the tree is a single Tab stop.
10. **Start page** (`?demo=start`), shown when no folder or no tab is open. It replaces `showWelcomeState()` and has Open folder…, a list of recent folders with their paths, and a few shortcut hints.
11. **Settings page** (`02-settings.html`) replaces the settings modal (`openSettings` / `closeSettings`). Follow the concept section by section:
    - **Appearance:**
      - Theme cards for System, Light and Dark.
      - A Page width setting (Narrow, Medium, Wide or Full), stored as a new field.
      - The default zoom.
      - The font rows: family select, size stepper, a live preview and Reset.
    - **Editor:**
      - "Open files in" (Read or Edit).
      - The Auto-save switch plus the "when" select (`auto_save_mode`).
      - Spell check, stored as a new field and applied as `spellcheck` on the editor and the source textarea.
      - Show formatting bar.
      - Markdown style options, where the concept shows them and the Turndown config can honour them: bullet character, emphasis character and heading style. Add each one only if Turndown supports it; otherwise leave it out and mention that in your report.
    - **Files & folders:** Respect .gitignore, Show all folders in tree, and Restore tabs on reopen. Remove any setting that no code can honour.
    - **Language:** the existing select plus a "Restart to apply" info bar only if a restart is really needed. If the language can be re-applied live, do that instead and drop the info bar.
    - **Keyboard shortcuts:** a read-only table generated from the shortcut registry, or a static list until Phase 3.
    - **About:** merge the existing About dialog into this page.
    - **Behaviour:** settings apply immediately; there is no Save button. Add a "Find a setting" search box that filters rows by their label and description. The page uses hash routing or the equivalent, Esc or the back button returns to the document, and Ctrl+, opens it.
    - **Storage:** all new settings are `#[serde(default)]` fields in `AppSettings`.

Commit in logical chunks. A suggested final message: `UI phase 2: Read/Edit/Source switch, status bar, debounced auto-save, sidebar filter/outline/context menus, settings page`.

### Phase 3: Shell (commands, menus, palette, title bar and file watching)

1. **One command registry** (`src/commands.js`). Each entry has `{ id, labelKey, shortcut, icon, when(), checked(), run() }`. The menu bar, the context menus, the command palette, the keyboard handler and the shortcuts table all read from it. Replace the existing scattered `keydown` handlers with one dispatcher that uses the registry and respects rule 6.
2. **Menu bar** with File, Edit, View and Help (pin 1, `?demo=menu`). The item lists are in the `MENUS` object in `01-main-window.html`; use the same items, order, separators, submenus and shortcut labels.
   - Alt+F, Alt+E, Alt+V and Alt+H open the menus. Pressing Alt alone focuses the bar, and ←/→ move between menus.
   - Build the menus in the WebView, not with the native Tauri `Menu`, so they follow the app theme.
   - **View → Theme** is a submenu with System, Light and Dark.
3. **Quick open (Ctrl+P) and command palette (Ctrl+Shift+P)** (pin 6, `?demo=palette`, `?demo=commands`).
   - The palette is a single input. A ">" prefix switches it to commands.
   - It does fuzzy matching on file name and path, with recent files first and the matched characters highlighted.
   - ↑/↓ move, Enter opens and Esc closes.
   - Also add a "Search files and commands" box in the title bar that opens it.
   - The palette must stay horizontally centred. In the concept, a `transform` in an animation broke this; don't animate `transform` on an element that is centred with `translateX(-50%)`.
4. **Custom title bar** (pin 1). In it, from left to right:
   - App icon, sidebar toggle (Ctrl+Shift+L) and the menu bar.
   - The centred search box.
   - Minimise, maximise/restore and close.

   Implementation:
   - Set `"decorations": false` in `tauri.conf.json`. Use `data-tauri-drag-region` on the empty areas, and add the window permissions the buttons need to the capabilities.
   - A double-click maximises the window.
   - The close button must go through the existing `setupWindowCloseHandler` dirty check.
   - **Snap Layouts:** try to keep the Windows 11 flyout on the maximise button (look for a current Tauri v2 approach). If you can't, follow the fallback in "Decisions already made" and say so in your report.
   - The title bar follows the theme, and its inactive-window state uses dimmed text.
5. **File watching.**
   - Add the `notify` crate (with a debouncer such as `notify-debouncer-full`) in `lib.rs`. Add commands to start and stop watching the current root, and reuse `should_visit` so ignored paths stay silent.
   - Emit `folder-changed` (rescan the tree, keeping expansion state and selection) and `file-changed` / `file-removed` events for open tabs.
   - **A clean tab** reloads silently.
   - **A dirty tab** shows an info bar (panel 7, `?demo=infobar`) that says "“{file}” was changed outside Esuyo." with **Reload** (discards local edits, after confirmation) and **Keep mine**.
   - Ignore events caused by the app's own saves, for example by remembering the last write time or a content hash per path.
   - F5 still rescans by hand.
6. **Keyboard shortcuts dialog** (Help → Keyboard shortcuts, Ctrl+K Ctrl+S), generated from the registry. Remove the old ⋯ app menu once everything in it is in the menu bar.

Commit message suggestion: `UI phase 3: command registry, menu bar, quick open & command palette, custom title bar, file watching`.

## How to verify each phase

There are no automated tests. Do all of the following and report the results honestly.

1. **Build.** On Windows the PATH must include `C:\tools\w64devkit\w64devkit\bin` and `%USERPROFILE%\.cargo\bin` (see AGENTS.md).
   - `cd src-tauri; cargo check` with no new warnings.
   - `npm run build` succeeds.
2. **i18n:** your key-parity script reports 0 missing and 0 extra keys across all 76 dictionaries, and `npx tauri dev` shows no missing-key warnings in DevTools.
3. **Run `npx tauri dev`** and exercise `sample/`, covering at least the following.
   - **Data safety:**
     - Edit a file, switch to Read, then to Source and back, and the edits are still there.
     - Close the dirty tab and the new dialog appears; check that Save, Don't save and Cancel each behave correctly.
     - Quit the app with two dirty tabs and the multi-file dialog appears.
   - **Keyboard:**
     - Every menu, the tree, the mode switch and the dialogs can be used without a mouse.
     - Arrow keys scroll the document in Read mode.
     - Typing in a settings number field never switches files.
   - **File operations:**
     - New file in a subfolder: the root stays the same.
     - Rename, duplicate and Reveal in File Explorer all work.
     - Delete followed by Undo restores the file.
     - Tables survive a round trip from Edit to Source to Read to save (open the fixtures in `test/`).
   - **Settings:**
     - Every setting applies immediately and survives a restart.
     - An old `settings.json` without the new fields still loads.
     - Theme "System" follows a Windows theme change while the app is running.
   - **Offline:** with the network disabled, the default fonts still render.
   - **Phase 3 only:**
     - Ctrl+P, Ctrl+Shift+P and the Alt menus all work.
     - Drag, double-click to maximise, and close-with-dirty-tabs all work on the title bar.
     - Editing a file in another editor reloads a clean tab and shows the info bar for a dirty one.
4. **Compare against the concept.** Screenshot the app in light and dark (or describe it if you can't) and compare it with the matching `?demo=` state of `01-main-window.html` and with `02-settings.html`. List any deliberate differences.
5. Update `docs/` where behaviour changed (for example the architecture doc and any feature list). Also update `README.md` and the screenshots in `images/` if you can regenerate them.

## What to report at the end of each phase

- What you built, by plan item number. List any items you skipped or changed, with the reason.
- The verification results, including anything that failed or that you couldn't test.
- New settings fields, new Tauri commands, and new or removed i18n keys (counts are enough, plus a few examples).
- Any judgement calls you made where this brief and the concepts were silent.
- Then stop and wait for the owner's go-ahead before starting the next phase, unless you were told to run all three phases without stopping.
