## ADDED Requirements

### Requirement: Opening a drawing SHALL NOT write it

Opening a drawing and leaving it unedited MUST NOT save its scene, also when the engine repairs or migrates elements while loading them. Such repairs SHALL be stored together with the next edit.

#### Scenario: Open a scene that needs repairs

- **WHEN** a user opens a drawing whose elements lack order keys or use an older arrow binding format and does not edit it
- **THEN** the drawing is shown repaired and its stored version stays the same

#### Scenario: Edit a repaired scene

- **WHEN** the user then edits one element
- **THEN** one save stores the edit and the repairs
