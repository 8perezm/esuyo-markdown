# To do

## Security

- [ ] **Get the fix for HTML in documents running code into the Store** (high priority; on GitHub
  since 0.1.20). Confirmed on
  2026-12-07: opening a Markdown file could read and write any file the user can. Present since the
  first version, including 0.1.19 on GitHub and in the Microsoft Store. Fixed in the code with
  `src/sanitize.js`, a content security policy and limits on which files the app can touch; check
  with `test/test-untrusted-html.md`.

## Users

- [ ] **Get the fix for Ctrl+Z emptying a document into the Store** (high priority; on GitHub since
  0.1.20). In Edit mode, loading the
  file was an undo step, so Ctrl+Z could remove everything, and the next save would write an empty
  file. Present in 0.1.19. Fixed on 2026-12-08.
- [ ] **Files saved before 0.1.19 may be damaged.** Version 0.1.18, and any earlier build with
  the same editor export, saved from Edit mode with non-breaking spaces in place of spaces, and
  could lose checklists, dividers, line breaks and links in table cells. The fix does not repair
  files already saved. Check your own files, and tell users in the release notes.

## Microsoft Store

- [ ] **Submit 0.1.20 with its listings.** The MSIX is on the GitHub release, and the listing text
  and images for English and 14 translations are ready to import (see
  [the folder README](../store-assets/README.md)). Submission 12 is still an unsubmitted draft.
- [ ] **Have the translations checked.** The 14 translated listings, their images and the sample
  documents in `sample/` were written by AI and no native speaker has reviewed them.
- [ ] **Finish the right-to-left samples.** In `sample/ar`, `he`, `fa` and `ur`, 13 of the 19 city
  documents have only a heading, three facts and one sentence, and the region pages are shorter
  than the English ones. The documents shown in the screenshots are complete.

## App

- [ ] **Type with a real Arabic or Hebrew keyboard.** Shortcuts were checked against what the
  Windows layouts type and with simulated key presses, not by typing.

## Testing

- [ ] **Drag a picture from File Explorer into the editor.** The tests drop files inside the page;
  a real drop through the window has not been tried.
- [ ] **Try double-clicking with installed builds.** The file association has not been tried with the
  installer, the Store package, macOS or Linux. The files were passed on the command line instead.
- [ ] **macOS and Linux have not been run.** CI builds them, but nobody has tried the new
  interface or saving on either.
- [ ] **The installed builds have not been tried.** Testing used `npx tauri dev`; the released
  installers and the MSIX package still need a pass.
- [ ] **Translations are unreviewed.** The new interface text has not been checked by native
  speakers.
- [ ] **Check the release filter.** Confirm that the next push touching only `*.md` files, `docs/`,
  `images/` or `store-assets/` starts no release.

## Housekeeping

- [x] **`AGENTS.md` was out of date.** Rewritten to match the current code and release process.
