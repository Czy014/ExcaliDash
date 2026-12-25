# Personal editing

ExcaliDash keeps the drawing library and Excalidraw editor. Each page edits its own scene over HTTP; there are no live collaborators, shared cursors or scene broadcasts.

## Saving

Changes save automatically about two seconds after you pause and at least every ten seconds while you draw. Switching to another tab saves at once, and **Ctrl/Cmd+S** saves immediately. The header shows **Saved**, **Saving…** or **Not saved, retrying**.

Version history keeps the state before each round of autosaves (one entry per five minutes), every state you saved with **Ctrl/Cmd+S**, and every version saved by another page or tool.

Browsers cannot send a large drawing while a page closes. If one is still unsaved, the browser asks before leaving.

## Editing in several places

You can open a drawing in several tabs, or change it through the API while it is open. A visible page checks for newer versions every few seconds and merges them into the canvas, keeping your view and your unsaved edits.

Edits to different elements, or to different properties of the same element, are combined. If the same property changed in both places, or an element was deleted in one and edited in the other, the page shows **Save conflict — unsaved changes** with the affected elements and pauses saving until you choose:

- **Keep mine** or **Use the other version** decides only those elements. All other changes from both sides are kept.
- **Load latest version** asks you to discard this page's changes. The canvas is replaced only after the latest scene and its images have been read successfully.
- **Save as copy** creates a new, unorganized drawing from this page's complete scene, including images and canvas settings. The original stays as saved elsewhere. The copy owns its image references.
- **Export local drawing** downloads a portable `.excalidraw` file. This remains available when saving or creating a copy fails.

A failed operation keeps your scene and draft. Unknown scene versions cannot be saved.

## Local drafts

As you edit, drafts are stored in this browser's IndexedDB, including image bytes that have not reached the server. Drafts are isolated by service address, account, drawing and page instance. Duplicating a tab creates a separate draft identity. Saving to the server only removes this page's confirmed edits; newer edits and other pages' drafts remain.

Reopen a drawing and choose **Recover draft** to load an available local draft. Recovery does not automatically save it to the server. A draft based on an older version enters conflict resolution. Drafts that already reached the server are removed automatically. **Keep current scene** hides the recovery offer for this visit without deleting those drafts.

If local storage is unavailable or full, the editor shows that local draft protection is unavailable. You can still try normal versioned server saves or export before leaving. Local protection covers transactions that finished successfully; clearing browser data, changing browsers and abrupt shutdown before a transaction completes can lose local changes. Drafts are not synchronized between devices. On a shared browser, clearing site data also clears local drafts.

## Scope of this fork

The drawing library, collections, trash, images, assets, import/export and history remain. The library and editor use English. All visitors use a single workspace identity without sign-in; see [single-user access](/guide/authentication). Public drawing links and sharing controls are removed.
