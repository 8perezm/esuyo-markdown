# To do

## Security

- [ ] **Release the fix for HTML in documents running code** (high priority). Confirmed on
  2026-12-07: opening a Markdown file could read and write any file the user can. Present since the
  first version, including 0.1.19 on GitHub and in the Microsoft Store. Fixed in the code with
  `src/sanitize.js`, a content security policy and limits on which files the app can touch; check
  with `test/test-untrusted-html.md`. It reaches users only with a new release and Store submission.

## Users

- [ ] **Files saved before 0.1.19 may be damaged.** Version 0.1.18, and any earlier build with
  the same editor export, saved from Edit mode with non-breaking spaces in place of spaces, and
  could lose checklists, dividers, line breaks and links in table cells. The fix does not repair
  files already saved. Check your own files, and tell users in the release notes.

## Microsoft Store

- [ ] **Retake the translated screenshots with the next release.** The sidebar now has a Search tab,
  and the "Source" button is worded differently in de, es, it, nl, pt-BR, ru and zh-CN, so the images
  in Submission 12 are out of date. The English ones have been retaken.
- [ ] **Add the new features to the listing.** `store-assets/docs/store-listing.md` and the
  translated listings do not mention search in all files, opening a file by double-clicking,
  pictures, callouts or Back and Forward.
- [ ] **Have the translations checked.** The 10 translated listings, their images and the sample
  documents in `sample/` were written by AI on 2026-12-07 and no native speaker has reviewed them.
- [ ] **Submit the new translated images.** Submission 12 holds them as a draft: screenshots with
  sample documents in each language. It has not been submitted for certification.

## App

- [ ] **Edit mode cannot keep a numbered list that starts above 1.** Saving is held with a warning,
  and **Save anyway** renumbers it from 1.
- [ ] **The "Source" label may still read as "origin" in other languages.** Fixed for the Store
  listing languages and Traditional Chinese; the rest have not been checked.
- [ ] **The sample documents use bold labels, not callouts.** Changing them (in every language)
  would show callouts in the screenshots.
- [ ] **Pasted pictures stay on disk.** Undoing a paste or removing the link leaves the file beside
  the document.
- [ ] **Save As to another folder breaks picture links.** The pictures are not copied.
- [ ] **Right-to-left languages.** Support Arabic, Hebrew, Persian and Urdu documents, then a
  mirrored interface and translations. See the [RTL plan](rtl-plan.md).

- [ ] **A double-clicked file stands alone.** Its links to neighbouring files do nothing, because the
  app has no access to its folder.
- [ ] **Two windows can undo each other's settings.** Preferences are written whole, so a window
  that was already open can put an old one back.

## Testing

- [ ] **Drag a picture from File Explorer into the editor.** The tests drop files inside the page;
  a real drop through the window has not been tried.
- [ ] **Watch the first test run on GitHub.** `.github/workflows/test.yml` has never run there.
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
