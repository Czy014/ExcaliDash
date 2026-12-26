# personal-editing Specification

## Purpose

Define editing and recovery contracts for independent pages in a personal drawing library. Explicit conflicts, local drafts and refresh on demand protect unsaved work when several pages open the same drawing.

## Requirements

### Requirement: Diverging edits SHALL be merged and only clashes resolved explicitly

After a version conflict the editor SHALL merge the newer scene into the canvas against the last shared version. Edits to different elements or fields SHALL be combined and saved without user action. When both sides changed one field, or one side deleted what the other edited, the editor MUST NOT choose silently: it SHALL keep canvas and draft, pause scene and preview writes, list the elements, and offer either side, the latest version or a copy. Failures SHALL leave the scene recoverable.

#### Scenario: Combine edits to different elements

- **WHEN** pages A and B edit different elements from version 10 and A saves version 11
- **THEN** B merges version 11 into its canvas, saves version 12 with both edits and shows no conflict

#### Scenario: Keep the losing page unchanged

- **WHEN** A and B move the same element from version 10 to different positions and A saves first
- **THEN** B keeps its canvas and draft in a conflict state naming that element, and stops writing to the original until the user decides

#### Scenario: Settle a clash

- **WHEN** the user keeps their own side or uses the other version
- **THEN** only the clashing fields take that side, all other edits of both sides are kept, and saving resumes; if the other version cannot be read, the conflict state remains

#### Scenario: Load the latest scene safely

- **WHEN** a page in conflict chooses to load the latest version and confirms discarding its local changes
- **THEN** it replaces the canvas and resumes editing only after successfully reading the latest scene; failures retain the canvas and draft without deleting other pages' drafts

#### Scenario: Save local changes as an independent copy

- **WHEN** saving the local scene as a copy succeeds
- **THEN** the new drawing includes this page's elements, persisted canvas settings and independently readable images under its own drawing ID, leaving the original unchanged

#### Scenario: Keep changes when creating a copy fails

- **WHEN** a copy cannot be fully committed because of network, permission or image-read failures
- **THEN** the editor reports the failure, keeps the canvas and draft, does not mark the original saved and does not navigate to an incomplete copy

### Requirement: Unsaved drafts SHALL be recoverable and isolated

The editor SHALL persist unsaved scenes, base versions and required images as local drafts isolated by service, account, drawing and page instance. Reopening a drawing SHALL offer draft recovery without automatically overwriting the server. Drafts MUST NOT exist only in page memory. A local storage failure SHALL visibly indicate unavailable draft protection and unsaved work while keeping export available.

#### Scenario: Recover after closing a page

- **WHEN** a page closes after its unsaved draft has been successfully stored locally and the drawing is reopened
- **THEN** the user can recover that draft, including images not yet uploaded; an older base version requires conflict resolution instead of an automatic write

#### Scenario: Forget a draft that was saved

- **WHEN** a drawing is opened and a stored draft has the same content as the server's scene
- **THEN** the draft is removed without being offered for recovery

#### Scenario: Isolate two pages and two accounts

- **WHEN** independent or duplicated tabs create different drafts for a drawing, or the browser switches accounts
- **THEN** drafts do not overwrite one another, recovery does not expose other accounts' drafts and removing one draft leaves other pages' drafts intact

#### Scenario: Report unavailable local storage

- **WHEN** local storage is disabled, fails to write or runs out of space
- **THEN** the page does not claim local protection; versioned server saves remain possible, and failures retain the canvas with an unsaved warning

### Requirement: Open pages SHALL pick up newer versions without losing local edits

A visible drawing page SHALL check the server for a newer version periodically and when it regains focus, visibility or connectivity, unless a save, conflict, history restore or draft offer is pending. It SHALL merge a newer scene into the canvas without resetting the viewport, and MUST NOT replace elements during a pointer gesture or text edit. A clean page MUST NOT write the merged scene back. A failed read SHALL retain the current scene and its base version.

#### Scenario: Refresh a clean page

- **WHEN** B is open without local edits and A saves a newer version
- **THEN** B shows A's scene within seconds, without a real-time connection and without saving

#### Scenario: Protect edits made while refreshing

- **WHEN** local edits exist or begin while the page reads a newer version
- **THEN** they are merged with that version, and clashes enter explicit conflict resolution

### Requirement: Editor SHALL use independent HTTP editing

The editor SHALL read and save scenes over HTTP without opening real-time collaboration connections, displaying other pages' cursors or online members, or receiving their live scene changes. The server MUST NOT provide a Socket.IO collaboration endpoint. The drawing library, assets, images, import/export, history and single-user operation SHALL remain available.

#### Scenario: Edit without a collaboration transport

- **WHEN** a user opens, edits, saves and reopens a drawing
- **THEN** the content is saved and loaded over HTTP without Socket.IO or other real-time collaboration requests

#### Scenario: Reject a historical non-owner drawing

- **WHEN** a request accesses another historical user's drawing, even if permission or link-share records exist
- **THEN** drawing, history and file endpoints return not-found responses without granting view or edit access

### Requirement: Personal library navigation SHALL omit identity and sharing controls

The frontend SHALL omit Beta badges, user avatars, profile entries and pages, and the Shared with me virtual collection. Sidebar tools SHALL use workspace labels independent of identity and keep Trash and Settings accessible in compact and expanded layouts, without account, administrator or sign-out actions. The editor SHALL NOT provide a Share button, sharing dialog or public drawing link.

#### Scenario: Browse a personal library on desktop and mobile

- **WHEN** a user opens the library, collections and Settings on desktop or mobile and changes the sidebar layout
- **THEN** no Beta, avatar, profile, Shared with me or sharing entry appears, and Trash and Settings remain accessible

#### Scenario: Retired sharing controls are absent

- **WHEN** a user opens a workspace drawing or visits an old `/shared/:id` URL
- **THEN** the editor has no Share controls and the old URL returns to the library without opening a drawing

### Requirement: Interface SHALL use English consistently

The library, Settings, live editor and history preview SHALL use English regardless of browser locale or obsolete stored language preferences. The frontend SHALL NOT expose a language selector or maintain a partial translation layer. User-created drawing names, collection names and scene text SHALL remain unchanged.

#### Scenario: Open with an obsolete Chinese preference

- **WHEN** a browser using a Chinese locale and a stored Chinese language preference opens the library, Settings or a drawing
- **THEN** navigation and editor controls use English, no language selector is shown and user content retains its original text

### Requirement: Opening a drawing SHALL NOT write it

Opening a drawing and leaving it unedited MUST NOT save its scene, also when the engine repairs or migrates elements while loading them. Such repairs SHALL be stored together with the next edit.

#### Scenario: Open a scene that needs repairs

- **WHEN** a user opens a drawing whose elements lack order keys or use an older arrow binding format and does not edit it
- **THEN** the drawing is shown repaired and its stored version stays the same

#### Scenario: Edit a repaired scene

- **WHEN** the user then edits one element
- **THEN** one save stores the edit and the repairs

### Requirement: Library changes SHALL be saved per item

A page SHALL save only the library items it added, edited or removed since it last synced, applied to the library stored at that moment. Loading a library MUST NOT write it.

#### Scenario: Add items from two pages

- **WHEN** two open pages each add an item to the library
- **THEN** both items are stored

#### Scenario: Keep a removal from another page

- **WHEN** one page removes an item and another page, opened earlier, then adds one
- **THEN** the removed item does not come back

#### Scenario: Change the library after it failed to load

- **WHEN** the library cannot be loaded and the user adds an item
- **THEN** the item is added to the stored library without removing anything

### Requirement: Renaming in place SHALL keep the typed name

Leaving a name field by any means other than Escape MUST save a changed, non-empty name exactly once. Escape MUST discard it.

#### Scenario: Click away while renaming

- **WHEN** a user types a new drawing or collection name and clicks elsewhere
- **THEN** the new name is saved

### Requirement: Drawings SHALL open with their content in view

Opening a drawing or one of its versions MUST show all of its content clear of the toolbars, without enlarging it and without writing the drawing.

#### Scenario: Open a drawing larger than the window

- **WHEN** a user opens a drawing larger than the window
- **THEN** the zoom is reduced until everything is visible and the version is unchanged

### Requirement: A deleted drawing SHALL be possible to leave

The editor MUST let the user leave a drawing that no longer exists on the server and say that changes cannot be saved.

#### Scenario: Go back after the drawing was deleted elsewhere

- **WHEN** a user with unsaved changes goes back and the drawing no longer exists
- **THEN** the library opens

### Requirement: Image optimization SHALL be optional

With image optimization off, the editor MUST store an added image of up to 32 MB in its original size.

#### Scenario: Add a large image with optimization off

- **WHEN** a user adds an image wider than 1440 pixels with optimization off
- **THEN** the stored image keeps its width
