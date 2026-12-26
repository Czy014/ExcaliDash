## ADDED Requirements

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
