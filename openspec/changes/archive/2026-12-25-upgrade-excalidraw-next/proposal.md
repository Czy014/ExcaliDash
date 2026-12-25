# Upgrade Excalidraw to the December 2026 build

## Why

The editor ran `@excalidraw/excalidraw` 0.18.1, the newest stable release. The
project keeps developing and publishes builds of its main branch under the
`next` tag. They bring a sticky note tool, a minimap, faster and larger
exports, better arrow binding and many fixes that have no stable release yet.

## What Changes

- Pin `@excalidraw/excalidraw` to exactly `0.18.0-6917251`, published on
  2026-12-17. A `next` build can change its API at any time, so no range.
- Move the thumbnail exports from `exportToSvg` to `exportScene`, and the
  editor callback from `excalidrawAPI` to `onExcalidrawAPI`.
- Load scenes through the engine's own repair step before taking the baseline
  for change detection. The new engine reorders labels and migrates arrow
  bindings; without this, only opening a drawing saved it.
- Drop the dependency overrides for `mermaid`, `lodash-es` and
  `@mermaid-js/parser`, which are no longer installed.

## Preserved capabilities

- Stored drawings, history and exports stay readable. The API and database are
  unchanged.
- Scenes with old arrow bindings are migrated when they are next edited.

## Exclusions

- Google Fonts and other font providers stay off; fonts are still served from
  this application.
- The collaboration and AI features of the engine are not enabled.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `personal-editing`: opening a drawing never writes it.

## Impact

- Frontend only. Reverting this change restores 0.18.1. Version 0.18.1 reads
  scenes saved by this build but does not know sticky notes or pie slices.
