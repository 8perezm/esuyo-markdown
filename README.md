# Esuyo Markdown

> A fast, private desktop reader and editor for your Markdown files.

Esuyo Markdown is a desktop app for people who keep notes, docs, or wikis as Markdown files. Point it at any folder and browse every `.md` file inside, read with a clean rendered view, then edit in rich text or raw source and save back to disk. Everything stays local on your computer; there are no accounts and no cloud sync. See `PRIVACY.md` for details.

## Screenshots

| | |
| :---: | :---: |
| ![Normal view, folder tree and rendered markdown side by side](images/normal-view.png) | ![Dark mode, same layout with a dark theme](images/dark-mode.png) |
| **Normal view** | **Dark mode** |
| ![Editing mode, rich text editor with toolbar](images/editing-mode.png) | ![Raw source editing, the file’s Markdown as plain text](images/raw-source-editing.png) |
| **Editing mode** | **Raw source editing** |
| ![Welcome screen, pick a folder to start browsing](images/welcome.png) | ![Settings, theme, font, and reading preferences](images/settings.png) |
| **Welcome** | **Settings** |

## Features

- Open any folder and browse all `.md` and `.markdown` files recursively, as a flat list or a collapsible folder tree (with an option to show folders that contain no Markdown)
- Clean rendered reading view with syntax-highlighted code blocks and GFM tables
- **Read · Edit · Source** modes per tab: files open in Read mode by default, rich-text editing keeps its formatting bar, and switching back to Read preserves unsaved drafts
- Saving from Edit mode rewrites only the blocks you changed, and asks first if one holds formatting the editor can’t keep
- Status bar with save state, auto-save, word count, line endings, and zoom controls
- Auto-save roughly 1.5 s after the last edit (or on a fixed interval), in Edit and Source modes
- Tabs: clicking a file opens it in a tab (dirty tabs show a dot that turns into × on hover); middle-click closes a tab, and the tab menu offers Close others / Close to the right / Copy path / Reveal in File Explorer. Tabs are restored per folder
- Sidebar folder switcher, Files / Outline / Search switch, file filter (matches names and paths), and keyboard-navigable tree
- Search the text of every file in the folder (`Ctrl/⌘ + Shift + F`) and jump to a match
- Open a single `.md` file by double-clicking it, without opening its folder
- Shows pictures stored with your documents, and GitHub-style callouts such as `> [!NOTE]`
- Draws math written as `$x$`, `$$ x $$` or in a ```math fence
- Draws Mermaid diagrams from ```mermaid fences
- Paste or drop a picture while editing; it is saved beside the document and linked
- Back and Forward (`Alt + ←` / `Alt + →`) through the documents and links you followed
- Renaming a file updates the links to it, and the Outline tab shows which files link to the current one
- New file, rename (inline), duplicate, Save, Save As, and Delete to the Recycle Bin / Trash with an **Undo** toast
- Switching projects (or quitting) offers to save any unsaved tabs first
- A full Settings page (with find-as-you-type) for theme (System / Light / Dark), page width, zoom, fonts, editor behaviour, file discovery, language, and shortcuts
- Respects `.gitignore` (toggleable) and skips folders like `node_modules` and `.git`
- Collapsible sidebar, recent-folders menu, and persistent settings
- Find and replace in Read, Edit and Source, and printing of the current document
- Custom title bar on Windows with Snap Layouts
- Native-style menu bar (**File · Edit · View · Help**) with submenus, `Alt + F/E/V/H` access, and a single command registry shared with the shortcuts dialog
- Quick open (`Ctrl/⌘ + P`) and a command palette (`Ctrl/⌘ + Shift + P`, or type `>`) with fuzzy matching; `Ctrl+K Ctrl+S` lists all shortcuts
- Detects edits made outside the app and offers Reload / Keep mine for tabs with unsaved changes; the folder list refreshes automatically
- Keyboard navigation: `↑` / `↓` in the tree move between rows, `Ctrl/⌘ + N` for new file, `Ctrl/⌘ + S` to save, `Ctrl/⌘ + W` to close a tab, `Ctrl/⌘ + Tab` to switch tabs, `Ctrl/⌘ + E` to toggle Read / Edit, `Ctrl/⌘ + /` for Source, `Ctrl/⌘ + ,` for Settings
- Fully offline for the default fonts; optional Google Fonts only when you pick one, no accounts, no telemetry

## Prerequisites

- **Windows 10/11, macOS, or Linux** (64-bit).
- **Windows:** WebView2 is required. The Microsoft Store build includes it (offline installer); otherwise WebView2 is already present on most up-to-date Windows installs.
- **Linux:** WebKit/GTK system libraries (only needed if you install the `.deb` / `.AppImage` on a minimal distro).
- No Node.js, Rust, or build tools are needed to *run* the app, those are only for contributors (see `./docs/development.md`).

## Installation

1. Go to the **Releases** page of this repository (`Releases` → latest `vX.Y.Z`).
2. Download the installer for your OS:
   - **Windows:** `.msi` or `.exe` (NSIS) installer, or `.msix` for the Microsoft Store submission build.
   - **macOS:** `.dmg`.
   - **Linux:** `.AppImage` or `.deb`.
3. Install / run it:
   - Windows: run the `.msi` / `.exe` installer.
   - macOS: open the `.dmg` and drag the app to Applications.
   - Linux AppImage: make it executable (`chmod +x *.AppImage`) and run it; `.deb`: `sudo apt install ./esuyo-markdown*.deb`.
4. Launch **Esuyo Markdown** from your app menu.

Want to try it with sample content? This repo ships 26 sample Markdown files in `sample/en/`, with translations in the other folders of `sample/`. Open one of those folders from inside the app.

## Configuration

No environment variables or config files are required. Everything is set inside the app:

- **Open Settings** from the `···` menu → **Settings**, or press `Ctrl/⌘ + ,`. The page has sections for Appearance, Editing, Files & folders, Language, Keyboard shortcuts, and About; use the back button or `Esc` to return to the document.
- **Appearance:** choose System (the default), Light, or Dark; set page width, default zoom, and font families/sizes with a live preview. The bundled default fonts (Inter, Merriweather, JetBrains Mono) work offline; optional Google Fonts load only when you pick one.
- **Editing:** choose whether files open in Read or Edit mode, toggle auto-save and its timing, spell check, the formatting bar, and Markdown bullet/emphasis/heading style.
- **File Discovery:** `Use .gitignore` (on by default), uncheck to also list Markdown files inside ignored folders such as `node_modules`. `Show all folders` and `Restore tabs on reopen` are in the same section.
- Settings (theme, fonts, recent folders) are stored locally in `settings.json` in your OS app-data directory and never leave your device. Settings apply immediately — there is no Save button.

## Quick Start / Usage

1. Click **Open Folder** from the folder switcher in the sidebar (or `···` → **Open Folder**) and pick a directory containing Markdown files.
2. Browse files in the left sidebar; click one to open it in a tab. In the tree, `↑` / `↓` move between rows, `←` / `→` collapse / expand folders, `Enter` opens a file, `F2` renames it and `Del` deletes it. Switch the sidebar between **Files**, **Outline** and **Search**. The box under **Files** filters by name; **Search** (`Ctrl/⌘ + Shift + F`) looks inside every file. `Esc` clears either. Use the `···` view-options menu to switch between flat list and tree, show all folders, or toggle `.gitignore`.
3. Files open in **Read** mode. Switch to **Edit** (`Ctrl/⌘ + E`) for rich text with a formatting bar, or **Source** (`Ctrl/⌘ + /`) for raw Markdown. Going back to Read keeps your edits; use **Revert** from the `···` menu to discard them.
4. Click **Save** (or `Ctrl/⌘ + S`) to write back to disk, or **Save As** (`Ctrl/⌘ + Shift + S`) to save a copy. With auto-save on, edits are written automatically shortly after you stop typing.
5. Click **New File** (`···` → **New File**, or `Ctrl/⌘ + N`) to create a file and rename it inline. Right-click a file to Rename, Duplicate, Copy path, Reveal in File Explorer, or Move to Recycle Bin. After a delete, use **Undo** in the toast to restore it.
6. Use the sidebar toggle to collapse the file list. External edits are detected automatically (dirty tabs show a Reload / Keep mine notice); `F5` still forces a manual re-scan.
7. Use the **File · Edit · View · Help** menu bar (or `Alt + F/E/V/H`). Press `Ctrl/⌘ + P` to jump to a file, `Ctrl/⌘ + Shift + P` (or `>` in the palette) to run a command, and `Ctrl+K Ctrl+S` to see every shortcut. On Windows the menus sit in the title bar, and hovering the maximise button shows Snap Layouts; macOS and Linux keep their native title bar with the menu row below it.

## Troubleshooting / FAQ

**No files listed after opening a folder?**
The folder may only contain Markdown inside ignored directories. Uncheck `Use .gitignore` in Settings, or press `F5` to re-scan.

**My code blocks look plain?**
The language is auto-detected; blocks without a language tag (bare ` ``` `) render as plaintext. Add a language (e.g. ` ```js `) for highlighting.

**I deleted a file by accident, is it gone?**
No. Delete moves the file to your OS Recycle Bin / Trash; the toast offers **Undo** for a short time, and you can always restore it from the Recycle Bin.

**Fonts don't change / look wrong offline?**
The bundled defaults (Inter, Merriweather, JetBrains Mono) render offline. Only fonts you pick from the Google Fonts list need a connection; offline the app quietly falls back to the bundled or system font.

**Does the app upload my notes anywhere?**
No. Files and settings stay on your disk. The only network request is font loading. See `PRIVACY.md`.

## License

GNU Affero General Public License v3.0, see `LICENSE`.

## Developer Documentation

- [Architecture](./docs/architecture.md), Tech stack, process model, and data flow
- [Project Structure](./docs/project-structure.md), Directory layout and file roles
- [Development Guide](./docs/development.md), Local setup, run modes, and debugging
- [Build and Deployment](./docs/build-and-deployment.md), Versioning, CI releases, and Store submission
- [Microsoft Store Listing](./store-assets/docs/microsoft-store-listing.md), Proposed listing copy, ranking factors, and rollout checklist; tooling in `store-assets/scripts/`
- [Reference](./docs/reference.md), Tauri commands, settings schema, and shortcuts
- [AI Assistant Plan](./docs/ai-assistant-plan.md), Proposal: OpenAI-compatible assistant (not yet implemented)
- [Git Sync Plan](./docs/git-sync-plan.md), Proposal: Git clone/status/push/pull via system git (not yet implemented)
