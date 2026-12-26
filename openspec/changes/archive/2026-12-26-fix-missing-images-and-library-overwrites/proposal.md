# Load every image and keep library items from other pages

## Why

Opening a drawing reads each of its images in a separate request. Those reads
counted against the general limit of 1000 requests per 15 minutes, which every
page and tool behind the same proxy shares. A drawing with 295 images used it
up on the fourth uncached opening. The failed images stayed blank without a
second attempt or a message.

The shape library was saved as a whole. A page that was opened earlier wrote
its own old copy back and removed items that another page had added since.

## What Changes

- Image reads no longer count against the general request limit.
- Images that fail for a passing reason are requested again. If some that are
  in use still fail, the editor says how many and offers a retry.
- A page saves only the library items it added, edited or removed, on top of
  the library that is stored at that moment. Opening a drawing does not write
  the library.
- Importing a library from a URL stores the items the editor merged. It read
  them from a field that does not exist and first stored an empty library.

## Preserved capabilities

- Limits for all other requests, CSRF protection, image storage, caching
  headers and the library API are unchanged.

## Exclusions

- Open pages do not show library items from other pages until a drawing is
  opened again.
- Two pages that save the library in the same instant can still overwrite each
  other; the stored library has no version.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `drawing-library`: image loading and recovery.
- `personal-editing`: library changes from several pages.
