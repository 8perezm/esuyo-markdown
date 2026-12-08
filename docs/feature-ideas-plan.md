# Plan: Feature Ideas

Proposals from a discussion on 2026-12-07. Already built since: opening a single file from Explorer,
searching inside all files, callouts, pictures stored next to a file, Back and Forward, and pasting
or dropping a picture. Nothing else here is implemented or committed to.

## Direction

Make Esuyo Markdown the best way to **read a folder of Markdown**, rather than adding more editing
power.

## Before the next release

Release the security fix listed in [TODO](TODO.md). HTML inside a Markdown file is now cleaned
before display, but released versions don't have the fix yet. It matters more now that single files
open from Explorer, since people will open files they got from others.

## Do first

**Show what real documents contain:**

- Mermaid diagrams
- Math

## Next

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
| Keeps personal notes | Backlinks first |

## Basis

The gaps above come from reading the docs and searching the code, not from running the app. Confirm
each one before planning the work.
