# Differences from the concepts

The files in `concepts/` are visual and behavioural mockups, not code to copy.
This note records where the shipped UI deliberately differs from them.

## Window chrome

- The app uses the native Windows title bar with a 34 px menu-bar fallback.
  Snap Layouts and a custom-drawn title bar from the mockups are out of scope
  (a Windows plugin would be required).
- The start page, folder switcher, tabs, viewer/editor/source modes, settings
  page and dialogs otherwise follow the mockups.

## Tabs

- There is no `+` button for opening a new empty tab. New files are created
  from File → New file, the sidebar button, or the focused folder context menu.
- Tabs scroll horizontally. Left/Right/Home/End move between them; they cannot
  be reordered.

## Settings

- The settings page does not take over the whole window; the file sidebar
  stays visible on the left, as in the rest of the app.
- "Find a setting" filters rows live, rather than only jumping to a section.
- Language changes apply immediately; the restart info bar from the mockup
  was removed because no restart is needed.

## Dialogs

- Delete to Recycle Bin is confirmed only when the document has unsaved
  changes, or on platforms without restore support (macOS). Otherwise the file
  is moved directly, with an undo notification.
- The separate delete-confirmation overlay in the shell was unused and has
  been removed; all confirmations use the shared question-style dialogs.

## Find and replace

- The mockups show in-app "Find…" / "Replace…" entries as proposals. The app
  does not implement them and shows no dead menu stubs: Ctrl+F is left to the
  WebView's own find bar, and there is no replace.

## Fonts

- The three bundled font families are shipped offline, in normal and italic,
  instead of being fetched at runtime. All have Latin, Latin Extended,
  Cyrillic, Cyrillic Extended and Vietnamese subsets. Inter also has Greek and
  Greek Extended, JetBrains Mono has Greek only, and Merriweather has no Greek;
  missing characters use a system font.

## Images

- `README.md` describes the redesigned UI, but the screenshots under
  `images/` have not been regenerated from the current build.
