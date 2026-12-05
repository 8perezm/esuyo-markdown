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
- Tabs scroll horizontally and can be reordered with keyboard focus
  (Left/Right/Home/End).

## Settings

- The settings page does not take over the whole window; the file sidebar
  stays visible on the left, as in the rest of the app.
- "Find a setting" filters rows live, rather than only jumping to a section.
- Language changes apply immediately; the restart info bar from the mockup
  was removed because no restart is needed.

## Dialogs

- The dirty-changes dialog's Save button is outlined rather than filled, to
  match the other secondary buttons in that dialog.
- Delete to Recycle Bin is confirmed only when the document has unsaved
  changes. A clean file is moved directly, with an undo notification.
- The separate delete-confirmation overlay in the shell was unused and has
  been removed; all confirmations use the shared question-style dialogs.

## Find and replace

- The mockups show in-app "Find…" / "Replace…" entries as proposals. The app
  does not implement them: Ctrl+F / Ctrl+H are left to the WebView's own find
  bar, and no dead menu stubs are shown.

## Fonts

- The three bundled font families (Inter, Merriweather, JetBrains Mono) are
  shipped fully offline with Latin, Latin Extended, Cyrillic, Cyrillic
  Extended, Greek, Greek Extended and Vietnamese subsets in both normal and
  italic styles, instead of being fetched at runtime.

## Images

- `README.md` describes the redesigned UI, but the screenshots under
  `images/` have not been regenerated from the current build.
