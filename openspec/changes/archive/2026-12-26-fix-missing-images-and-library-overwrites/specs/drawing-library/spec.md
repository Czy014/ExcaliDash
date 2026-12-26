## ADDED Requirements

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
