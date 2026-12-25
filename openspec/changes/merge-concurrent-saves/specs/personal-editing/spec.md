## RENAMED Requirements

- FROM: `### Requirement: Save conflicts SHALL require an explicit resolution`
- TO: `### Requirement: Diverging edits SHALL be merged and only clashes resolved explicitly`
- FROM: `### Requirement: Clean pages SHALL refresh without overwriting local edits`
- TO: `### Requirement: Open pages SHALL pick up newer versions without losing local edits`

## MODIFIED Requirements

### Requirement: Diverging edits SHALL be merged and only clashes resolved explicitly

After a version conflict the editor SHALL read the newer scene and merge it with the canvas against the last version both sides shared. Edits to different elements, or to different fields of one element, SHALL be combined and saved without user action. If the same field changed on both sides, or an element was deleted on one side and edited on the other, the editor MUST NOT choose silently: it SHALL keep the canvas and draft, pause autosaves and associated preview writes, list the affected elements and let the user keep either side for them, load the latest version, or save a copy. Failures SHALL leave the scene recoverable.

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
