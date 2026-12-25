# scene-persistence Specification

## Purpose

Record the version and data integrity contracts for HTTP scene saves, protecting newer content, images and history during personal editing changes.

## Requirements

### Requirement: Scene saves SHALL guard supplied versions

Every editor scene save, on any path, SHALL include the loaded base version; unknown versions MUST NOT be sent. The server SHALL check a supplied `version` with a conditional update in the write transaction. Stale writes SHALL return HTTP 409 and `VERSION_CONFLICT` without changing the scene. Success SHALL increment and return the version. The editor SHALL adopt a newer version only by merging its scene, and MUST NOT bypass a conflict pause by omitting or replacing the version.

#### Scenario: Reject a stale version

- **WHEN** the current scene is version 11 and a client submits version 10
- **THEN** the server returns HTTP 409 and `VERSION_CONFLICT`, leaving version 11 unchanged

#### Scenario: Serialize simultaneous versioned saves

- **WHEN** two requests submit different scenes based on the same version
- **THEN** at most one succeeds with that version and the other receives a conflict without overwriting the successful scene

#### Scenario: Block every scene save path after a conflict

- **WHEN** a page has a conflict that needs a decision and a debounced save, queued request, manual save, unmount or page-close event occurs
- **THEN** unsent writes to the original scene stop across all save paths while drafts continue to record local edits

#### Scenario: Preserve edits when the version is unavailable

- **WHEN** the editor has not successfully loaded the drawing version or a network error interrupts loading
- **THEN** it does not send an unversioned scene update, protects local edits as drafts and does not claim they are saved

### Requirement: Scene saves SHALL preserve files and history

Successful scene updates SHALL record the previous scene as a history snapshot in the same transaction, except that consecutive autosaves of one page MAY share one snapshot for up to five minutes. Versions written by another page or client, explicit saves and restores SHALL always remain in history. Normal saves SHALL retain existing image references; omitting a file or submitting empty file content MUST NOT silently erase existing content.

#### Scenario: Preserve an image omitted from a partial save

- **WHEN** a normal scene update omits the content of an existing image
- **THEN** that file's content remains readable and is not deleted because the field was absent

#### Scenario: Share history between autosaves

- **WHEN** a page autosaves repeatedly within five minutes
- **THEN** only the first save records the scene it replaces, and a request without a matching version cannot skip its snapshot

#### Scenario: Record the previous scene

- **WHEN** a scene update with the correct version commits and does not follow the same page's recent autosave
- **THEN** the previous scene is available in history and the drawing returns the new scene and version

### Requirement: Autosave SHALL keep unsaved time short

The editor SHALL save shortly after the user pauses, at bounded intervals during continuous editing, and when the page is hidden. Failed saves caused by the network or server SHALL be retried. The editor SHALL show whether the drawing is saved, saving, failing to save or waiting for a decision.

#### Scenario: Draw continuously

- **WHEN** the user keeps editing without pausing
- **THEN** the scene is still saved at least every ten seconds

#### Scenario: Recover from an outage

- **WHEN** a save fails because the server cannot be reached and later succeeds
- **THEN** the page reports the failure, keeps the draft, retries by itself and then shows the drawing as saved

#### Scenario: Leave with a large unsaved scene

- **WHEN** the page is closed while a scene too large for an unload request is unsaved
- **THEN** the editor starts saving and the browser asks for confirmation before leaving
