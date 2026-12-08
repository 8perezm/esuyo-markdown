# Running Microsoft Store updates agentically

This is a runbook for driving Partner Center through the already signed-in browser session using the `chrome-devtools` MCP tools. It records how the Submission 6 to 8 updates were actually performed in November 2026, including the quirks that cost time, so the next update can be done faster.

Related docs: `store-assets/docs/microsoft-store-listing.md` (copy, experiment and approval gates), `store-assets/scripts/README.md` (local scripts and CSV workflow), `docs/build-and-deployment.md` (MSIX build and declared languages).

## Safety rules

- The user signs in and completes MFA personally. Never ask for, capture, store or type a password or one time code.
- If the session really expires, ask the user to sign in again. Do not try to work around it.
- A stale modal with text "Sign in required / Your session has expired" can exist in the DOM with `aria-hidden="true"` and be invisible. Ignore it if the action actually succeeds; verify by reading the resulting page state instead.
- Stop before **Submit for certification** unless the user has explicitly authorised that submission. Record the authorisation in `store-assets/docs/microsoft-store-listing.md`.

## Browser sessions and tool plumbing

Two different browser contexts are used, and they must not be mixed up.

| Context | Purpose | How it is reached |
| --- | --- | --- |
| Signed-in browser, `pageId: 1` | Partner Center edits, app names, listings, packages, submissions | `chrome-devtools` MCP tools on the user's existing session |
| Signed-in browser, `pageId: 2` | Insights / analytics pages, kept open for reference | Same MCP session |
| Dedicated CDP Chrome on `http://127.0.0.1:9222` | Store search rank tracking only, no sign-in | `store-assets/scripts/start-partner-browser.ps1`, used by `store-assets/scripts/check-rank.mjs` |

Start every browser turn by selecting the right page and waiting for the SPA:

```js
await tools["chrome-devtools"].select_page({ pageId: 1, bringToFront: true });
await tools["chrome-devtools"].navigate_page({ pageId: 1, url, timeout: 30000 });
await tools["chrome-devtools"].wait_for({ pageId: 1, text: ["expected text"], timeout: 25000 }).catch(() => {});
const snap = String(await tools["chrome-devtools"].take_snapshot({ pageId: 1 }));
```

Tool discovery inside the Code Mode `execute` runtime:

```js
const r = await search({ query: "upload file file chooser", namespace: "chrome-devtools" });
```

Useful tools: `select_page`, `list_pages`, `navigate_page`, `wait_for`, `take_snapshot`, `click`, `fill`, `fill_form`, `upload_file`, `evaluate_script`.

The `execute` runtime has no `sleep`. For long operations, poll inside the page with `evaluate_script`:

```js
await tools["chrome-devtools"].evaluate_script({
  pageId: 1,
  function: `async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 80; i++) {
      const t = String(document.body.innerText || "");
      if (t.includes("Complete")) return t.slice(0, 500);
      await sleep(500);
    }
    return "TIMEOUT";
  }`,
});
```

`upload_file` only accepts paths inside the workspace root. Files in `C:\Users\miguel\Downloads` must first be copied to `store-assets/out/` (gitignored), then uploaded from there.

Partner Center is an Angular SPA using custom elements (`he-data-grid`, `he-button`, slots like `Name-187` and `Action-187`). `evaluate_script` will not find `[role="row"]` or `<button>` for grid rows, but `take_snapshot` exposes them as rows and buttons with uids. Use snapshot uids for `click`, or target the slots directly:

```js
const name = document.querySelector('[slot^="Name-"]');
const suffix = name.getAttribute("slot").slice(5);
const action = document.querySelector('[slot="Action-' + suffix + '"]');
action.querySelector("he-button").click();
```

Always re-snapshot after a save, upload or navigation. Uids change when the grid re-renders, and progress bars can make a section look incomplete while it is still loading.

## 1. Reserving localized app names

Page: `https://partner.microsoft.com/en-us/dashboard/products/9NFR3W513LVR/names`

The form has a Name textbox, a Check availability button and a Reserve product name button. Both buttons start disabled.

1. `fill` the Name textbox with the candidate.
2. `click` Check availability. Filling a new value clears the previous result first.
3. Read the result from the live region:

```js
[...document.querySelectorAll('[aria-live]')]
  .map((e) => (e.innerText || "").trim())
  .filter((t) => t.startsWith("The name is"));
```

4. If it says "The name is available", `click` Reserve product name.
5. Confirm the name appears in the "Names for this product" table with status "Reserved for this app".

The form resets after each reservation while the textbox and button uids stay stable, so the checks can be batched. All 10 localized candidates were available and were reserved on 2026-11-23. Reservations expire in three months if no submission uses them.

## 2. Adding localized Store listing languages

Page: `https://partner.microsoft.com/en-us/dashboard/products/9NFR3W513LVR/submissions/<submissionId>/managelanguages?producttype=app`

1. Click **Manage additional languages** in the "Additional Store listing languages" section.
2. The picker contains hundreds of checkboxes with ids like `languageSelection-9`. Select by exact label, then click **Update**, then **Save** on the outer page.

The critical detail: the label must map to the language code used by the CSV column. Verify after saving by reading the links in the grid:

```js
[...document.querySelectorAll('a[href*="languagecode="]')].map((a) => ({
  label: a.innerText.trim(),
  code: new URL(a.href).searchParams.get("languagecode"),
}));
```

Known mappings from this run:

- `Chinese (China)` maps to `zh-cn`. Use this for the `zh-cn` CSV column.
- `Chinese (Simplified) (China)` maps to `zh-hans-cn`, which does **not** match the `zh-cn` column.
- `Portuguese (Brazil)` maps to `pt-br`.

All 10 codes must match the CSV header before importing, otherwise the columns are ignored.

## 3. Exporting and importing listings CSV

Buttons **Export listings** and **Import listings** live on the Application overview page. They are hidden while any submission is in certification, which was why the first export was only possible after Submission 6 published and a new draft was created.

Export:

1. Click Export listings.
2. The file lands in `C:\Users\miguel\Downloads\listingData-<productId>-<submissionId>.csv`.
3. Copy it into `store-assets/out/listings.export.csv`.

Import:

1. Click Import listings, then **Upload .csv** in the modal.
2. Pass the uid of the "browse your files." link to `upload_file`, with a workspace-local path.
3. Poll the overview until "Importing", then "Saving", then the Store listings status becomes "Updated" or "Complete".

After the import, re-export and verify at least Title, ShortTitle, Description, SearchTerm1 to 7 and DesktopScreenshot1 for every locale.

Importing a folder with images (learned 2026-12-08):

- Import in batches of four or five languages (about 20 MB). One folder with all 90 images (56 MB) stayed on "Importing" without sending anything, and saved nothing.
- Each batch is a folder named like the one the CSV paths start with (`store-import/`), holding the CSV and only that batch's images. Leave the screenshot cells of other languages empty, which keeps their images.
- A language with an error is skipped and the others are saved. **View errors** names the field. `ShortTitle` is limited to 50 characters.
- Claude in Chrome: `file_upload` takes under 10 MB a call and drops folder paths. Collect the `File` objects over several calls with a capture listener on the `webkitdirectory` input, then assign them to the input once, define `webkitRelativePath` on each and dispatch `change`.

## 4. Real CSV schema, verified 2026-11-23

The export header is:

```
Field,ID,Type (Type),default,en-us
```

Details that broke the first version of the generator:

- The third column is literally `Type (Type)`, not `Type`.
- Short title is the `ShortTitle` row (ID 5). `SortTitle` (ID 6) is a separate, empty row.
- Keywords are `SearchTerm1` to `SearchTerm7` (IDs 900 to 906). There is no `Keywords` row.
- The `default` column is empty for text fields. Live English copy is in the `en-us` column. New language columns inherit `default`.
- Screenshot and other asset URLs exist only in `en-us`. Copy URL-valued cells into every new language column so each localized listing has assets.

The generator in `store-assets/scripts/gen-listing-csv.mjs` handles all of these. Use `--experiment` for all 10 locales, `--wave 1` or `--wave 2` for one wave, and always start from a real export:

```powershell
node store-assets/scripts/gen-listing-csv.mjs --template store-assets/out/listings.export.csv --experiment --out store-assets/out/listings.generated.csv
```

## 5. Uploading a package and submitting

1. On the overview, click **Start update** to create a new draft. Record the submission ID from the links in the Product release section.
2. Open that submission's **Packages** page.
3. Upload the MSIX through the drag and drop area using `upload_file` on the "browse your files." link.
4. Poll until validation finishes, then click **Save** on the Packages page.
5. Go back to the overview. Confirm Packages shows the new version as **Validated / Updated** and that **Submit for certification** is enabled.
6. Click Submit for certification, then confirm the section shows **In certification** and the four stages (Submission, Pre-processing, Certification, Publishing).

A validation warning about `runFullTrust` requiring approval is expected for this full trust desktop app. The previously certified package had the same warning.

**Submission options** stays Incomplete until the `runFullTrust` question is answered (500 characters at most). Submission 13 used:

> Esuyo Markdown is a Win32 desktop app (Rust/Tauri with a WebView2 interface) packaged as MSIX, so it needs runFullTrust to start. It is a Markdown reader and editor that works with files the user chooses: opening files and folders, saving edits, watching an open folder for changes, saving pasted pictures with a document, moving deleted files to the Recycle Bin, and opening Markdown files from File Explorer. It runs as the signed-in user and needs no administrator rights.

The package version must be higher than the currently published one. Submission 8 used `0.1.17.0` after Submission 7 shipped `0.1.16.0`.

## 6. The 73-language side effect

When the uploaded MSIX declares 73 languages, Partner Center automatically creates a Store listing row for every one of them, all marked "Incomplete". That makes the overview show Store listings as Incomplete and disables Submit for certification.

Resolution used in Submission 8:

1. Open Store listings > Add/remove languages.
2. For every package language without translated content, click its **Remove** action. Do this by re-querying the slot elements each time, because the grid re-renders after each click.
3. Keep English plus the languages that actually have listings (in this run: `en-us`, `de`, `fr`, `es`, `pt-br`, `ru`, `ja`, `ko`, `zh-cn`, `it`, `nl`).
4. Click **Save** and confirm the overview shows Store listings as "Unchanged" and Submit is enabled.

Excluding a row only removes that Store listing from the submission. It does not alter the package manifest, so the product page still reports all 73 declared languages as supported.

## 7. Rank tracking

Rank checks use the dedicated CDP browser, not the signed-in one:

```powershell
powershell -ExecutionPolicy Bypass -File store-assets/scripts/start-partner-browser.ps1 -RankOnly -Headless
node store-assets/scripts/check-rank.mjs --all-markets
node store-assets/scripts/check-rank.mjs --market de
```

Each market's `hl`, `gl` and local queries are in `listings.json` under `localizationExperiment.rankMarkets`. Records append to `store-assets/out/rank-history.jsonl` with `market`, `hl` and `gl` fields. Close the headless browser when finished.

## Quick checklist for the next update

1. Confirm the user is signed in on `pageId: 1`.
2. Check whether a submission is in certification. Export is unavailable until it publishes.
3. Start update, note the new submission ID.
4. Upload the new MSIX in Packages, wait for validation, click Save.
5. If the manifest declares many languages, exclude the contentless listing rows in Add/remove languages.
6. If listing copy changed, export the real CSV, generate with `--experiment` or a wave, import, re-export and verify.
7. Confirm Packages is Validated and Store listings is not blocking.
8. Only after explicit user authorisation, click Submit for certification.
9. Record the submission ID and status in `store-assets/docs/microsoft-store-listing.md`.
