# Design

## Current behavior

- `backend/src/index.ts` applies one `express-rate-limit` to every route except
  the version poll. Without `TRUST_PROXY` all clients share the proxy address.
- `frontend/src/utils/rehydrateFiles.ts` returns null for every failed fetch
  and the caller ignores it.
- `frontend/src/pages/editor/useEditorPersistence.ts` sends the complete
  library after each `onLibraryChange`, including the one on load.

## Decisions

### Image reads

The limiter skips `GET /files/:drawingId/:fileId`. The bytes are immutable and
cached by browsers for a year. Uploads and all other requests stay limited.
Raising the limit would only move the point where images disappear.

`rehydrateFilesProgressive` requests all files, then repeats those that failed
with 408, 429, 5xx or a network error after 1 s and again after 4 s. Working in
rounds lets an outage fail quickly instead of waiting for each file. It returns
the ids that still fail.

`loadImages` in `useEditorSceneLoader.ts` is used for the first load, for images
missing after a merge and for the retry button. It reports only images used by
elements that are not deleted. A stored reference stays in the scene, so a
failed image is never saved as missing.

### Library

`librarySync.ts` holds the versions of the items this page last synced. It runs
the engine's `restoreLibraryItems` before recording them, because the engine
completes items while loading and they would otherwise look edited. Items are
compared by name, status and element versions, like the engine does.

Loads and saves share one queue: a save that is flushed while leaving a drawing
lands before the next drawing loads the library. A failed save is not recorded,
so the next change sends it again. If loading fails, the page starts with an
empty library but removes nothing that is stored.

The approach follows upstream commit `d330290`.
