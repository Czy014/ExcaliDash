# Merge concurrent saves

## Why

A drawing is often changed from two places: an open editor, and a script that
pushes generated figures over the HTTP API. Any save made elsewhere puts the
open page into a conflict on its next save, even when the two sides touched
different elements. The user then has to discard one side or split the drawing.

Three details make this worse:

- An open page learns about a newer version only when it regains focus, and
  only without local edits, so pages drift apart for as long as they stay open.
- Autosave restarts its timer on every edit. The deployment had patched the
  delay to 30 seconds to limit history entries, so continuous drawing was not
  saved at all and the window for conflicts was wide.
- Closing the page saves with `fetch(keepalive)`, which browsers limit to
  64 KiB. Real drawings are megabytes, so that save always fails. When it does
  succeed, its draft remains and is later offered for recovery, which starts
  another conflict.

## What Changes

- **BREAKING** After a version conflict the editor reads the newer scene and
  merges it with the canvas, element by element and field by field, against the
  last version both sides shared. It asks only when the same field changed on
  both sides, or when an element was deleted on one side and edited on the
  other.
- The user settles such elements with **Keep mine** or **Use the other
  version**. Every other edit from both sides is kept. Loading the latest
  version, saving a copy and exporting remain.
- Visible pages check the drawing's version every five seconds and merge newer
  scenes without resetting the viewport.
- Autosave runs two seconds after the last edit, at least every ten seconds
  while drawing, when the tab is hidden, and again after a failed attempt.
- Consecutive autosaves from one page share a history entry for five minutes.
- Drafts whose content already reached the server are removed silently.
- The header always shows the save state.

## Preserved capabilities

Version checks, conditional writes, drafts, history, images, import/export and
the single-user model are unchanged. No scene is written without a version.

## Exclusions

- No WebSocket, presence or shared cursors.
- No server-side merging and no database migration.
- Text inside one element is not merged; it counts as one field.

## Capabilities

### Modified Capabilities

- `personal-editing`: conflicts are merged where possible; pages pick up newer
  scenes while open.
- `scene-persistence`: autosave timing, history entries and the version read.

## Impact

- `frontend/src/pages/editor/`: new `sceneMerge.ts` and `useEditorSync.ts`;
  changes to persistence, recovery, drafts, commands and the editor header.
- `backend/src/routes/dashboard/`: `GET /drawings/:id/version`, an optional
  `skipSnapshot` field and `Prefer: return=minimal` on `PUT /drawings/:id`.
