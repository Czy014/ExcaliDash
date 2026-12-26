## ADDED Requirements

### Requirement: SQLite access SHALL stay safe under load and backup

Every SQLite connection MUST wait for locks before failing. A scheduled backup MUST NOT open the live database file a second time from the server process, and an interrupted backup MUST NOT look like a complete one. The health check MUST read the database file.

#### Scenario: Save during a scheduled backup

- **WHEN** a drawing is saved while a scheduled backup runs
- **THEN** both complete and later saves still reach the database
