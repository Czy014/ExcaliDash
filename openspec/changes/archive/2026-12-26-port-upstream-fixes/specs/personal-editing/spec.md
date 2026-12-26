## ADDED Requirements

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
