# Design

## Merge

`sceneMerge.ts` is a pure function of three element lists:

- `base`: the last server scene this page loaded, saved or merged
  (`lastPersistedElements`);
- `theirs`: the server's current scene;
- `mine`: the live canvas, including tombstones.

A field changed on one side takes that side's value. `version`,
`versionNonce`, `updated`, `index` and image `status` are ignored.
`boundElements` are merged as sets. Z-order follows this page if only this page
changed it, otherwise the server; new elements stay behind their predecessor.
Geometry of labels and arrows attached to a moved shape is recomputed by
Excalidraw, so differences there are not competing edits. References to elements
that did not survive are removed.

Excalidraw mutates elements in place and fills in missing fields on load.
Therefore the base is a deep copy taken before each request, and `base` and
`theirs` pass through `restoreElements` before comparison. Without that, every
default would look like a local edit.

The policy matches the three-way merge that figure scripts already use on the
other side of the API.

## When it runs

`useEditorSync.ts` owns `mergeLatest`. It runs inside the existing save queue:

1. after a `409` from a scene save, followed by another save on the merged
   version (at most three merges, then an explicit conflict);
2. when polling finds another version;
3. when the user settles a conflict, with a preferred side.

The scene and missing images are downloaded first. The merge then waits until no
pointer gesture or text edit is active and runs synchronously, so no edit can
slip in between reading the canvas and replacing it. If the drawing was closed
or changed, the result is dropped.

If the newer scene cannot be read, the save counts as failed and is retried
after 5 to 60 seconds. It is not a conflict. During unmount no merge is
attempted; the draft stays.

`GET /drawings/:id/version` selects one column. It is exempt from the request log
and the general rate limit because every visible page calls it every five
seconds. Hidden pages do not poll.

## History

The previous scene is recorded in the same transaction as before, unless the
request sets `skipSnapshot` together with a matching `version`. The editor sets
it only if it wrote the current version itself, by autosave, and its last entry
is younger than five minutes. The version check guarantees that the skipped
scene is that page's own intermediate state. Versions from other pages or
scripts, explicit saves and restores are always recorded.

## Closing a page

For scenes over 48 KiB `beforeunload` starts a normal save and lets the browser
ask before leaving. Smaller scenes use the keepalive request as before.

## Drafts

A recovered draft based on the current version keeps the server scene as its
merge base. The base of an older draft is unknown, so it always enters the
conflict state, and the merge keeps elements of both sides.
