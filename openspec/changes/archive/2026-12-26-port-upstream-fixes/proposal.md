# Port upstream fixes

## Why

The fork is 191 commits behind upstream 0.8.0. Upstream builds on accounts,
sharing, live collaboration and translations, which this fork removed, and on a
different save design. A merge would bring these back. Several upstream fixes
still apply to problems that exist here, some of which damage content.

## What Changes

- Text longer than 5000 characters is no longer cut off. The limit is 200,000.
- Scenes with the zigzag fill or empty settings can be saved.
- Collection and imported drawing names are stored as typed instead of being
  treated as HTML.
- Every SQLite connection waits for locks, and the scheduled backup runs on the
  existing connection. The health check reads the database file.
- A new name is saved when the user clicks away. Escape discards it.
- A drawing that was deleted elsewhere can be left.
- Drawings open with all of their content in view.
- Added images keep their size when image optimization is off.
- The history panel shows the configured retention.
- Import accepts upper-case file endings, and PNG and SVG exports that contain
  their drawing.
- Packages with known vulnerabilities are updated.

## Preserved capabilities

- Merging, drafts, history rules, storage and the HTTP API are unchanged. The
  history list gains one field, `retentionDays`.

## Exclusions

- Accounts, sharing, collaboration, administration, translations and API keys.
- Upstream's own save, merge and cache design and its larger refactors.
- Skipping history when only the view changed (375daff). This fork does not
  save the view, and its editor relies on an entry for each save it announces.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `drawing-library`: content fidelity, import, and retention display.
- `personal-editing`: renaming, opening and leaving drawings, original images.
- `single-user-runtime`: SQLite connections and scheduled backups.
