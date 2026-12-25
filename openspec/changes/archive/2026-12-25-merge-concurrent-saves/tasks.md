# Tasks

## 1. Implementation

- [x] 1.1 Add the version read, `skipSnapshot` and minimal save replies to the
      backend.
- [x] 1.2 Add `sceneMerge.ts` and `useEditorSync.ts`; merge after `409`, on
      polling and on an explicit choice.
- [x] 1.3 Change autosave timing, retries, hidden-tab and `beforeunload` saves.
- [x] 1.4 Share history entries between autosaves of one page.
- [x] 1.5 Remove drafts that already reached the server.
- [x] 1.6 Show the save state and the conflicting elements.

## 2. Validation

- [x] 2.1 Unit tests for merging, syncing, saving and recovery.
- [x] 2.2 Backend integration tests for the version read, history and replies.
- [x] 2.3 Playwright: different edits in two pages combine, idle pages settle on
      one version, a clash asks and applies the choice, drafts and images
      survive.
- [x] 2.4 `npm run check`, builds, `git diff --check` and strict specification
      validation.
