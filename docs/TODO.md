# To do

## Security

- [ ] **HTML inside a Markdown file isn't cleaned before display** (high priority; fix before the
  next Microsoft Store submission)

  The security problem I mentioned, where HTML inside a Markdown file isn't cleaned before
  display, isn't fixed.

  - **Risk:** a Markdown file from someone else may be able to run its own code inside the app,
    and that code could potentially use the app's file functions, such as renaming or deleting
    files.
  - **Where:** `src/main.js` puts the output of `marked.parse` straight into the page, in
    `renderMarkdown` (Read mode) and in the print function. `src-tauri/tauri.conf.json` sets
    `"csp": null`, so there is no content security policy to block it.
  - **Status:** found by reading the code; not yet confirmed with a test. Present since the first
    version.
  - **Suggested fix:**
    - Clean the HTML with a sanitizer such as DOMPurify before it reaches the page, in both
      places. Task-list checkboxes, code highlighting, tables, tags such as `<sub>` and embedded
      images must still display.
    - Add a content security policy that blocks inline script, while still allowing Google Fonts
      and any images that should keep loading.
  - **Done when:** a test file whose HTML tries to run harmless code does nothing in Read, Edit
    and print, and the files in `sample/` look as before.

## Privacy and users

- [ ] **The privacy wording is incomplete.** Web images that a document links to are loaded from
  the internet when it is shown. `PRIVACY.md` (Network Access) and `README.md` (Features and
  FAQ) say font loading is the only network request. Either say so, or stop loading remote images
  without asking.
- [ ] **Files saved before 0.1.19 may be damaged.** Version 0.1.18, and any earlier build with
  the same editor export, saved from Edit mode with non-breaking spaces in place of spaces, and
  could lose checklists, dividers, line breaks and links in table cells. The fix does not repair
  files already saved. Check your own files, and tell users in the release notes.

## Microsoft Store

- [ ] **The upload copy is old.** `scripts/store/listing/listings.json`, `translations.json`
  (10 languages) and `docs/microsoft-store-listing.md` still say ↑/↓ moves between files. The
  English copy also says fonts are the only network use. Bring them in line with
  `docs/store-listing.md`, and have the translations checked.
- [ ] **Submit the new listing.** Upload the images in `store-assets/upload/` and the new copy to
  Partner Center with a package of version 0.1.19 or later, ideally one that includes the
  security fix.

## App

- [ ] **Callouts show as literal text.** `> [!TIP]` and `> [!NOTE]` appear as written in Read
  mode, including in `sample/`. The README and Store screenshots were taken from a copy with
  these reworded, so they do not show this.
- [ ] **The sample welcome page is out of date.** `sample/welcome.md` mentions a 📂 button that no
  longer exists.

## Testing

- [ ] **There are no automated tests.** The Edit-mode damage went unnoticed through two reviews.
  The round-trip checks written for the fix were temporary scripts and are not in the repository.
  Add tests that edit and save sample files and confirm that only the edited lines change.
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
