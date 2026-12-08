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

- [ ] **Retake the translated screenshots with the next release.** The "Source" button is worded
  differently now in de, es, it, nl, pt-BR, ru and zh-CN, so their images in Submission 12 show the
  old wording.
- [ ] **Have the translations checked.** The 10 translated listings, their images and the sample
  documents in `sample/` were written by AI on 2026-12-07 and no native speaker has reviewed them.
- [ ] **Submit the new translated images.** Submission 12 holds them as a draft: screenshots with
  sample documents in each language. It has not been submitted for certification.

## App

- [ ] **Edit mode cannot keep a numbered list that starts above 1.** Saving is held with a warning,
  and **Save anyway** renumbers it from 1.
- [ ] **The "Source" label may still read as "origin" in other languages.** Fixed for the Store
  listing languages and Traditional Chinese; the rest have not been checked.
- [ ] **Callouts show as literal text.** `> [!TIP]` and `> [!NOTE]` appear as written in Read
  mode. The sample documents use bold labels instead, so the screenshots do not show this.
- [ ] **Right-to-left languages.** Support Arabic, Hebrew, Persian and Urdu documents, then a
  mirrored interface and translations. See the [RTL plan](rtl-plan.md).

## Testing

- [ ] **Run the tests in CI.** `npm test` and `cargo test` only run when someone runs them.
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
