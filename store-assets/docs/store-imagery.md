# Store imagery — regeneration guide

How to recreate the images in `store-assets/` and the README screenshots in `images/`.
One script, `store-assets/scripts/capture.mjs`, drives the running app and renders them all.

## What to upload

The six files in `store-assets/upload/en/`, all **1920 × 1080 PNG**:

| File | Focus | App screenshots |
|------|-------|-----------------|
| `01-hero.png` | Product name + overall pitch | `01-welcome-library` |
| `02-reading.png` | Reading experience | `02-reading-view`, `04-dark-theme` |
| `03-browsing.png` | Finding files | `03-nested-folder-tree`, `08-quick-open` |
| `04-editing.png` | Editing | `06-rich-text-editing`, `09-find-replace` |
| `05-private.png` | Privacy / offline | `07-flat-file-list` |
| `06-diagrams-math.png` | Diagrams and math | `12-diagrams-math` |

Each image has one focus and at most two app screenshots. Partner Center accepts up to 30
PNG files under 50 MB each, with 1366 × 768 or larger recommended.

## Asset map

| Path | Purpose |
|------|---------|
| `store-assets/upload/en/01…06-*.png` | **Final six images to upload** |
| `store-assets/screenshots/01…12-*.png` | Raw 2400 × 1350 app captures (inputs + spares) |
| `store-assets/promotional/source/slides.html` | Editable source for the six upload images |
| `store-assets/promotional/hero-bg.png` | Optional generated artwork (not used by the current images) |
| `store-assets/logos/*.png` | Store logo (50 px) + tile sizes, from `src-tauri/icons/` |
| `store-assets/scripts/capture.mjs` | Captures the app and renders the slides |
| `store-assets/scripts/capture.conf.json` | Gives the capture copy its own app identifier |
| `images/*.png` | README screenshots, 1500 × 1000 |

Listing copy lives in [`store-listing.md`](store-listing.md) — keep it in sync with image wording.

## Part 1 — Capture everything

Needs Windows, Node 22 or newer, the Rust **GNU** toolchain and `w64devkit`. No extra packages.

### 1. Launch a capture copy of the app

Close the app first (only one copy can use port 1420), then from the repo root:

```powershell
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
$env:Path = "C:\tools\w64devkit\w64devkit\bin;$env:USERPROFILE\.cargo\bin;$env:Path"
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9333"
npx tauri dev --no-watch --config store-assets/scripts/capture.conf.json
```

The separate identifier keeps your own settings and recent folders out of the pictures.

### 2. Run the script

```powershell
node store-assets/scripts/capture.mjs          # screenshots, README images and slides
node store-assets/scripts/capture.mjs slides   # only re-render the six upload images
```

It copies the documents in `sample/<language>/` to a temporary folder, mounts it as `X:` so no user
name appears in a path (set `CAPTURE_DRIVE` if `X:` is taken), sets the window size, theme and
open tabs for each shot, restores the app's settings and removes the drive when done. Your
`sample/` files are never changed.

`store-assets/scripts/sample-names.json` holds, for each language, the folder name shown in the app,
the translated file names, and the words typed into find and quick open. Update it when a sample file
is added or renamed. The list of files comes from the tracked files in `sample/en/`.

Look through every image before committing. To add or change a shot, edit `captureStore` or
`captureReadme` in the script.

## Part 2 — The six upload images

All six come from `store-assets/promotional/source/slides.html`: six
`<section class="slide" id="slide-N">` blocks, each 1920 × 1080, that reference
`../../screenshots/<name>.png`.

- Change headlines, taglines, pills or colors directly in the file, then run the script with
  `slides`.
- The accent is emerald `#4ade9b`, with `#218a56` as the deep icon green.
- Keep **at most two** screenshots per slide, in 16:9 cards (two-up cards are 840 × 473), so the
  whole window stays visible.
- Check that taglines do not leave a single word on a second line. Slide 5's is broken by hand so
  it clears the screenshot.

## Translated images

Each localized Store listing has its own six images in `store-assets/upload/<lang>/`, with the
app and the sample documents in that language and the slide text from
`store-assets/promotional/source/slides.i18n.json`. With the capture copy running:

```powershell
node store-assets/scripts/capture.mjs locales          # all 14 languages
node store-assets/scripts/capture.mjs locales de ja    # only these
```

The raw captures go to `store-assets/screenshots/localized/` (gitignored). Text that would wrap is
shrunk and reported; still look through every image. When English slide text changes, update every
language in the JSON file.

Arabic, Hebrew, Persian and Urdu slides are mirrored (`RTL_LOCALES` in the script). In their
text, wrap Latin terms such as file names in `<bdi dir="ltr">`, and don't end a sentence on one
that starts with a dot.

To put the images and text of every language into Partner Center at once, build an import folder
(see the [folder README](../README.md)).

## Part 3 — Logos

Copied from `src-tauri/icons/`:

```powershell
Copy-Item src-tauri\icons\StoreLogo.png          store-assets\logos\StoreLogo-50x50.png -Force
Copy-Item src-tauri\icons\Square44x44Logo.png    store-assets\logos\Square44x44Logo.png -Force
Copy-Item src-tauri\icons\Square150x150Logo.png  store-assets\logos\Square150x150Logo.png -Force
Copy-Item src-tauri\icons\Square310x310Logo.png  store-assets\logos\Square310x310Logo.png -Force
```

If the app icon changes, regenerate the icon set with `npx tauri icon path/to/source.png`,
then re-copy. The 50 × 50 Store logo is mandatory.

## Part 4 — Pre-upload checklist

1. The images use the app name exactly: **Esuyo Markdown**.
2. Six PNGs in `store-assets/upload/en/`, each 1920 × 1080 and < 50 MB.
3. At most two app screenshots per image; no misleading or contradictory text.
4. Wording agrees with `store-assets/docs/store-listing.md` (reader **and** editor, flat **and** tree,
   light **and** dark, private/offline, no account).
5. Store logo 50 × 50 present in `logos/`.
6. Order: `01-hero`, `02-reading`, `03-browsing`, `04-editing`, `05-private`, `06-diagrams-math`.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `linker rust-lld-link not found` | Set `RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu` and put `w64devkit\bin` on `PATH`. |
| `No app page on port 9333` | Set `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` before launching, and wait for the window. |
| `X: is in use` | Set `CAPTURE_DRIVE` to a free drive letter. |
| A drive is left behind after a crash | `subst X: /d` |
| `Missing <selector>` | The interface changed; update the selector in the script. |
| Vite warns about a missing source map for `quilljs-markdown` | Harmless dev-only dependency warning. |
