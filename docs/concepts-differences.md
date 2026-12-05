# Differences from the concepts

The files in `concepts/` are visual and behavioural mockups, not code to copy.
This note records where the shipped UI deliberately differs from them.

## Window chrome

- On Windows the title bar is custom drawn, as in the mockup. Snap Layouts on
  the maximise button come from a small native child window laid over the HTML
  button (`src-tauri/src/snap.rs`). It needs the maximise-box window style as
  well as answering the hit test, or Windows shows no flyout.
- macOS and Linux keep their native title bars, with the menu bar and search box
  in a row underneath. Neither platform has been tested.

## Sidebar and tree

- Folders have no "New folder" or "Rename" menu items: the app has no folder
  commands, so no dead entries are shown.
- The tree keeps a root row naming the open folder.

## Tabs

- Tabs scroll horizontally. Left/Right/Home/End move between them; they cannot
  be reordered.

## Settings

- "Find a setting" filters rows live, rather than only jumping to a section.
- Settings that no code can honour are left out: "Watch for changes" (watching
  is always on), "File types", the "The mode I used last" option and a third
  auto-save timing.
- Language changes apply immediately, so there is no restart info bar.

## Dialogs

- Delete to Recycle Bin is confirmed only when the document has unsaved
  changes, or on platforms without restore support (macOS). Otherwise the file
  is moved directly, with an undo notification.

## Editing and keyboard

- Edit mode cannot represent everything Markdown can. Only edited blocks are
  rewritten; a rewritten block may change style (list spacing, table separator
  row, wrapped lines joined). When it would lose something, saving waits for an
  answer. The mockups have no such warning.
- The image button embeds the picture in the document as a data URL, because the
  app does not load local image files.
- Find and replace works in all three modes. Replace in Read mode switches to
  Edit first, because the rendered page cannot be changed.
- In the editor, Ctrl+K inserts a link. The Ctrl+K Ctrl+S chord for the
  shortcuts dialog works outside the editor; Help → Keyboard shortcuts works
  everywhere.
- Ctrl+0 always resets zoom; Paragraph has no shortcut.

## Fonts

- The three bundled font families are shipped offline, in normal and italic,
  instead of being fetched at runtime. All have Latin, Latin Extended,
  Cyrillic, Cyrillic Extended and Vietnamese subsets. Inter also has Greek and
  Greek Extended, JetBrains Mono has Greek only, and Merriweather has no Greek;
  missing characters use a system font.
