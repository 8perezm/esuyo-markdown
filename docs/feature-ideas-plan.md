# Plan: Feature Ideas

Proposals from a discussion on 2026-12-07. Nothing here is implemented or committed to.

## Direction

Make Esuyo Markdown the best way to **read a folder of Markdown**, rather than adding more editing
power.

## Before any feature

Fix the open security item in [TODO](TODO.md): HTML inside a Markdown file isn't cleaned before
display. Opening single files from Explorer would make it more urgent, since people will open files
they got from others.

## Do first

1. **Open a single file from Explorer.** Double-clicking a `.md` file should show it rendered, which
   is probably a main reason to install a Markdown reader. No file association or "open file" action
   was found; the app opens folders.
2. **Search inside all files.** The sidebar filter matches names and paths only, and Find covers only
   the open document. In a large folder there is no way to answer "where did I write that?"
3. **Show what real documents contain:**
   - Callouts such as `> [!TIP]` (already in [TODO](TODO.md))
   - Mermaid diagrams
   - Math
   - Images stored next to a file. Nothing was found that loads them, so they may show as broken.
     Test this first: if they do, it is a bug rather than a feature.

## Next

- **Back and Forward.** Links between documents work, but there is no way to return.
- **Paste or drag an image.** Save it beside the document and insert the link.
- **Link upkeep.** Update links when a file is renamed, and show which files link to the current one.

## Hold back

- **[Git sync](git-sync-plan.md).** People who want it already have better Git tools, and handling
  conflicts well would take a lot of work.
- **[AI assistant](ai-assistant-plan.md).** The field is crowded, and it weakens the "local and
  private" pitch. If built, make it opt-in and lead with local models.

## Open question

Who is the main user?

| Main user | Priority |
| --- | --- |
| Reads project docs | The order above |
| Keeps personal notes | Search, image pasting and backlinks first |

## Basis

The gaps above come from reading the docs and searching the code, not from running the app. Confirm
each one before planning the work.
