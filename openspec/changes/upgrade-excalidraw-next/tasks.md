# Tasks

## 1. Implementation

- [x] 1.1 Pin the engine and review the dependency overrides.
- [x] 1.2 Move to `exportScene` and `onExcalidrawAPI`.
- [x] 1.3 Record the repaired scene as the baseline on load and on merge.
- [x] 1.4 Update the upgrade checklist and browser tests.

## 2. Validation

- [x] 2.1 Unit tests, `npm run check`, builds and strict specification
      validation.
- [x] 2.2 Full Playwright suite, including opening a scene that needs repairs.
- [x] 2.3 Copies of 18 real drawings in an isolated instance: loaded scenes
      match 0.18.1 apart from bindings and label order, opening writes nothing,
      and one edit causes one save.
- [x] 2.4 Four of those drawings with two open pages, local edits and a whole
      scene pushed over the API: everything is merged and versions settle.
