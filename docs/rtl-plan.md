# Right-to-left (RTL) support plan

**Status:** phases 0 to 3 are implemented (2026-12-08). Not done: native review of the
translations and a check by hand in a built app. Phase 4's listing text and images are prepared but
not submitted. A manual direction override was not added. The text below is the plan as written beforehand.

## Goal

1. People can read and edit Arabic, Hebrew, Persian and Urdu Markdown files, in any interface
   language.
2. The interface is available in those four languages, mirrored right to left.

| Language | Code | Notes |
|---|---|---|
| Arabic (Modern Standard) | `ar` | Six plural forms |
| Hebrew | `he` | Check which plural categories `Intl.PluralRules` returns |
| Persian | `fa` | Its own digits and letter forms |
| Urdu | `ur` | Usually read in a Nastaliq style, which needs more line height |

Other RTL languages are out of scope until a native translator is available. The existing `pa`
dictionary is Gurmukhi, which is left-to-right and does not change.

## Rules

- **Direction is display only.** Never write `dir` attributes, direction classes or invisible
  direction marks into a file. Marks already in a file must survive a save.
- **Two separate directions.** The interface follows the interface language. Document text follows
  its own content.
- **Code stays left to right:** code blocks, inline code, file paths and URLs.
- **One set of styles.** Use logical CSS properties, not a second RTL stylesheet.

## Phase 0: trial (2 to 3 days)

Find out whether the editor can cope before doing the rest.

- Add per-block direction (`dir="auto"` or `unicode-bidi: plaintext`) in Read and Edit mode.
- Try Arabic, Hebrew and mixed English files with headings, nested lists, task lists, quotes,
  tables and code.
- In Edit mode, check cursor movement, selection, Home and End, Backspace at block edges, and
  `quill-table-better` tables.
- Edit, save and diff each file.

**Continue if** only the edited lines change and typing feels normal. If tables or the cursor fail,
decide first between fixing the editor and offering RTL files in Read and Source mode only.

## Phase 1: RTL documents (about 1 to 2 weeks, including the trial)

Can be released on its own.

- **Read mode and print** (`main.js`, `markdown-theme.css`): per-block direction, mirrored list
  indents, quote bars and table alignment. Column alignment set in Markdown keeps its meaning.
- **Edit mode:** the same, without changing what `convertEditor` and `getEditorMarkdown` produce.
  Check `markdown-roundtrip.js` with RTL text.
- **Source mode:** direction by line. Keep the find highlight layer in `find.js` aligned.
- **Elsewhere:** file names, tabs, tree rows, search results, palette entries and the status bar
  must show RTL and mixed names correctly (`<bdi>` or `dir="auto"`).
- **Fonts:** the bundled Inter, Merriweather and JetBrains Mono files cover no Arabic or Hebrew.
  Choose system fallbacks or bundle open-licensed fonts, and check Windows, macOS and Linux.
- **Samples:** add RTL test documents, including mixed-direction cases.

A manual override (Auto / left-to-right / right-to-left) may be needed, because automatic
detection goes by the first strong letter and gets lines that start with an English word wrong. If
added, store it in settings with `#[serde(default)]`, never in the document.

## Phase 2: mirrored interface (about 1 week)

- Mark each locale's direction in `src/i18n/index.js` and set `<html dir>` in `applyLocale`. Keep
  that as the one place the rest of the code asks.
- Add a development switch to force RTL while the interface is still in English.
- Convert `style.css` to logical properties: about 75 lines with left/right rules, plus up to 33
  four-value margin or padding lines.
- Flip direction-dependent behaviour: arrow keys in tabs, menus, the tree and segmented controls;
  sidebar drag and keyboard resizing; menu and submenu positioning (`menus.js`).
- Flip arrows and chevrons in `icons.js`, but not other icons.
- Windows title bar: move the window buttons to the left and check Snap Layouts (`titlebar.js`,
  `snap.rs`). This is the least certain item.
- Check that shortcuts work with Arabic, Hebrew, Persian and Urdu keyboard layouts.

## Phase 3: translations (about 3 to 4 days, plus review)

- Add `src/i18n/ar.js`, `he.js`, `fa.js` and `ur.js` with every key in `en.js`, and register them.
- Add the extra plural keys each language needs.
- Decide once per language which terms stay in English (Markdown, front matter, product name).
- Check number formatting and text built around file names and shortcuts.
- Check short labels in the running app, where their meaning is clear.
- Have a native reader review each language. Do not describe a translation as reviewed until
  someone has.

## Phase 4: release and Microsoft Store (about 2 to 3 days)

- Add the languages to `src-tauri/msix/AppxManifest.template.xml`.
- Add listing text in `store-assets/listing-source/` and images with
  `store-assets/scripts/capture.mjs`, which needs sample documents per language.
- Check that the images render RTL text correctly.
- Check Microsoft Store availability for Persian-speaking markets before spending effort on a
  Persian listing.
- Update `AGENTS.md` (it currently forbids RTL dictionaries), the comment in `src/i18n/index.js`,
  `README.md`, `docs/architecture.md`, `docs/project-structure.md` and `docs/reference.md`.
- Add to `AGENTS.md`: no new left/right styling, and test editor changes with RTL text.

Suggested order of release: Arabic first, then Hebrew, Persian and Urdu once the layout has proved
sound.

## Testing

For each phase, run `cargo check` and `npm run build`, then in `npx tauri dev`:

- Edit and save RTL and mixed files, and diff them. Only edited lines change.
- Go through every screen, menu and dialog in both directions, light and dark.
- Confirm that left-to-right languages look and behave as before.

## Effort

About 3 to 4 weeks for one person who knows the code, not counting waiting for reviewers. The
editor is the main risk to that estimate.

## Related

The unfixed HTML cleaning problem in [TODO.md](TODO.md) touches the same rendering code. Fix it
first, and make sure the sanitizer keeps `dir` attributes that authors put in their own HTML.
