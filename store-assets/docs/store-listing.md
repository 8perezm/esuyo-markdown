# Microsoft Store Listing

Listing copy for the Microsoft Store, matching version **0.1.20**. Keep it in sync with the
features and the images in `store-assets/upload/` before each submission, and submit it
together with a package of that version or newer.

- Store title: **Markdown Editor & Reader Esuyo** (see
  [`microsoft-store-listing.md`](microsoft-store-listing.md))
- App name, as installed: **Esuyo Markdown**
- Product ID: `9NFR3W513LVR`
- Short description limit: 256 characters here (the Store shows the first 270)
- Full description limit: 4000 characters

The scripted CSV upload does not read this file. It reads
`store-assets/listing-source/listings.json` and `translations.json`.

## Short description

```
Offline Markdown editor and reader for your folders. Search every file, show diagrams and math, add pictures, edit as rich text or source, quick open, outline, light and dark themes, right-to-left text. No account or telemetry.
```

## Full description

```
Esuyo Markdown is a fast, offline Markdown editor and reader for the files on your PC. Open any folder, or double-click a .md file, read it with clean formatting, and edit it in rich text or raw source, saving straight back to disk.

Your files stay with you. There is no account, cloud sync, telemetry or advertising. The app goes online only for a Google Font you choose in Settings, or for web images that your documents link to.

FIND YOUR FILES
• Folder tree or flat file list, with a filter box
• Search the text of every file in a folder (Ctrl+Shift+F)
• Quick open (Ctrl+P) and a command palette (Ctrl+Shift+P)
• Outline of the headings in the current document, and the files that link to it
• Back and Forward through the documents you have visited
• Respects .gitignore and skips folders such as node_modules and .git
• Recent folders, with your open tabs restored for each one

READ
• Clean reading view with tables, task lists and syntax-highlighted code
• Math formulas, Mermaid diagrams and GitHub-style callouts
• Pictures stored with your documents
• Light theme, dark theme, or follow Windows
• Adjustable page width, fonts and zoom
• Find text in the document, or print it

WRITE
• Switch between Read, Edit (rich text with a formatting bar) and Source (plain Markdown)
• Edit mode rewrites only the parts you change, and asks before saving if it cannot keep their formatting
• Paste or drag in a picture, and it is saved beside your document
• Renaming a file updates the links that point to it
• Find and replace
• Save when you choose, or let auto-save do it
• Create, rename, duplicate and Save As
• Delete to the Recycle Bin, with Undo
• Asks before unsaved changes are lost
• Notices changes made by other apps, and lets you choose what to keep if you have unsaved edits

IN YOUR LANGUAGE
• Interface available in more than 70 languages
• Right-to-left support, including Arabic, Hebrew, Persian and Urdu. Each paragraph follows its own text, even in a document that mixes directions

AT HOME ON WINDOWS
• Menus built into the title bar, with Snap Layouts on Windows 11
• Right-click menus and keyboard shortcuts, all listed under Help

Made for notes, documentation, wikis and code repositories. Open source under the AGPL-3.0 licence.
```

## Product features

One per field, in this order.

- Offline Markdown editor and reader for .md and .markdown files
- Folder tree or flat file list, with .gitignore support
- Search in all files, quick open (Ctrl+P) and document outline
- Reading view with tables, task lists, callouts and highlighted code
- Math formulas and Mermaid diagrams
- Read, rich text Edit and plain Markdown Source modes
- Paste or drag in pictures, saved beside your document
- Links are updated when you rename a file
- Find and replace, and delete to the Recycle Bin with Undo
- Tabs restored for each folder, with optional auto-save
- Light, dark or Windows theme, adjustable page width, fonts and zoom
- Right-to-left support for Arabic, Hebrew, Persian and Urdu
- Notices changes made by other apps
- No account, cloud sync, telemetry or ads

## What's new in this version

```
Important fixes, please update: a Markdown file containing HTML could run code that read and changed your files, and Ctrl+Z in Edit mode could empty a document. If you saved from Edit mode in version 0.1.18 or earlier, check those files for lost formatting. Updating does not repair them.

New: search in all files, math and Mermaid diagrams, callouts, pictures, opening files by double-click, Back and Forward, links updated when you rename a file, and right-to-left support with Arabic, Hebrew, Persian and Urdu.
```

## Accuracy notes

Check these when features change.

- **Name:** the Store title leads with what the app does; the description, the images and the
  installed app use **Esuyo Markdown**.
- **Network:** the default fonts are bundled. Google Fonts are requested only for a font picked
  in Settings (`PRIVACY.md`). Documents that link to images on the web load them when shown, so
  do not claim that fonts are the only network use.
- **Editing:** Edit mode cannot represent all Markdown. Do not promise a lossless rich-text
  editor.
- **Keyboard:** ↑/↓ move within the file tree or list. They no longer switch files from the
  document.
- **Windows features:** Snap Layouts applies to the custom title bar on Windows 11. macOS and
  Linux keep their native title bar, and this listing is for the Windows build.
- **Languages:** 79 dictionaries in `src/i18n/`, including regional variants. Arabic, Hebrew,
  Persian and Urdu mirror the interface. Their translations are not reviewed by native speakers.
- **Double-click:** the file types are declared in the MSIX manifest. Try it with the installed
  package.
- **Pictures:** pasted and dropped pictures are saved beside the document.
- **Open source:** AGPL-3.0 (`LICENSE`).
