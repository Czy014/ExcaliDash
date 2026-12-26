# drawing-library Specification

## Purpose

Record the existing drawing library and editor contracts for collections, complete scenes, images, portable files and history recovery, so simplification can verify that these capabilities remain usable.

## Requirements

### Requirement: Drawing library SHALL organize drawings and collections

The system SHALL support creating, opening, renaming, organizing and trashing drawings, with collection and search navigation. Collections, Unorganized and Trash SHALL show their respective drawings.

#### Scenario: Open a collection

- **WHEN** a user opens an existing collection
- **THEN** its drawings appear without drawings from Unorganized or other collections

#### Scenario: Return from a drawing

- **WHEN** a user opens a drawing from a collection or Unorganized and then uses the editor's back button, also after a reload
- **THEN** the same view is selected again, while a drawing opened directly by its address returns to all drawings

#### Scenario: Recover a drawing from trash

- **WHEN** a user moves a drawing to Trash and then restores it
- **THEN** the drawing can be opened and edited with its scene content intact

### Requirement: Editor SHALL preserve complete drawing scenes

The editor SHALL use the official Excalidraw engine to load and save scene elements, persisted canvas settings and associated images. Reopening a drawing whose images use file references SHALL retrieve their content.

#### Scenario: Reopen an image drawing

- **WHEN** a user saves and reopens a drawing with text, shapes and images
- **THEN** its elements and images are visible and persisted canvas settings are restored

### Requirement: Drawing library SHALL support portable drawing files

The system SHALL import Excalidraw files and export drawings that can be imported again, preserving scene elements and their required image content.

#### Scenario: Round trip a drawing file

- **WHEN** a user exports a drawing with images and imports the file as a new drawing
- **THEN** the new scene and images remain editable without overwriting the original drawing

### Requirement: Drawing library SHALL retain scene history

The system SHALL support viewing and restoring scene snapshots. A restore SHALL retain the previous current scene in history and commit the restored scene as a new version.

#### Scenario: Restore a previous scene

- **WHEN** a user restores an existing history snapshot
- **THEN** the canvas displays the selected scene and the scene from before the restore remains available in history

### Requirement: Drawings SHALL load all of their images

Reading stored images MUST NOT count against the general request limit. The editor SHALL request an image again when it failed for a passing reason, and MUST tell the user when images in use remain missing.

#### Scenario: Open a drawing with many images repeatedly

- **WHEN** a user opens a drawing with hundreds of images several times within the limit window
- **THEN** every image is served and the budget for other requests is unchanged

#### Scenario: Recover from a passing failure

- **WHEN** an image request fails once with a server error, a rate limit or a lost connection
- **THEN** the image appears without user action

#### Scenario: Report images that stay missing

- **WHEN** images used in the drawing cannot be loaded after all attempts
- **THEN** the editor shows how many are missing and offers a retry, and their stored references are kept

### Requirement: Content SHALL be stored as written

The server MUST store element text of up to 200,000 characters, and collection and drawing names, without shortening them or converting characters. It MUST accept every fill style of the canvas and empty setting values.

#### Scenario: Save a long text

- **WHEN** a user saves a text element of more than 5000 characters
- **THEN** the complete text is stored and returned

#### Scenario: Name a collection with special characters

- **WHEN** a user names a collection `R&D <v2>`
- **THEN** the collection is stored and shown with exactly that name

### Requirement: Import SHALL accept every drawing file the editor exports

Import MUST accept `.excalidraw`, `.json`, and PNG and SVG files that contain their drawing, regardless of letter case. The new drawing SHALL be named after the file without its ending.

#### Scenario: Import an exported image

- **WHEN** a user imports an SVG or PNG export that contains its drawing
- **THEN** an editable drawing is created

#### Scenario: Import an image without a drawing

- **WHEN** a user imports a PNG or SVG that contains no drawing
- **THEN** the upload list says so and no drawing is created

### Requirement: History SHALL state its retention

The history panel MUST show the retention that is configured on the server.

#### Scenario: Open the history panel

- **WHEN** versions are configured to be kept for a number of days
- **THEN** the panel shows that number
