# Design

## Which version

`latest` is 0.18.1 and has no successor. The `next` tag holds numbered builds of
the main branch. The build is pinned exactly and lands in its own commit, so it
can be reverted without touching the merge work it follows.

## Opening without writing

The editor detects edits by comparing element versions and order with what it
loaded. The engine repairs a scene while loading it, and some repairs raise
element versions. `canonicalElements()` applies the engine's `restoreElements`
with the engine's own options before the baseline is recorded, so the later
repair finds nothing to do. The merge uses the same function for its base and
for the server's scene. The repairs are stored with the next real edit.

## Unmounting

The engine now calls `onExcalidrawAPI(null)` when it unmounts. A save that is
still running compares the current editor with the one it started from, so the
last editor is kept. Loading another drawing clears it, as before.
