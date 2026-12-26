## ADDED Requirements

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
