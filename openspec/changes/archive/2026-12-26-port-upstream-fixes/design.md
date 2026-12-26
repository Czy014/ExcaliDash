# Design

## Porting

Commits that apply are cherry-picked with their author and origin. Where the
code differs, the behavior is rebuilt on this fork's code and the commit message
names the upstream commit.

## Decisions

- **One SQLite connection.** Upstream limits the pool to one connection, so
  writes queue instead of colliding. Code inside an interactive transaction must
  use the transaction client. All transactions here were checked for this.
- **Initial viewport.** The current canvas computes a starting viewport that
  respects its toolbars. This replaces upstream's scroll after the first change
  event and does not mark the drawing as changed.
- **Original images.** The canvas shrinks an added image to 1440 px unless its
  bytes are already registered under the id the host returns. The editor
  registers them first. Images above 32 MB are still shrunk, because a request
  that cannot be stored would keep the whole drawing from being saved.
- **Names.** Names are only rendered as text, so HTML cleaning protects nothing
  and changes `&` and `<`. Control characters are still removed. Names stored
  before this change are not rewritten.

## Risks

- A long import holds the only connection. Other requests wait up to 30 seconds.
