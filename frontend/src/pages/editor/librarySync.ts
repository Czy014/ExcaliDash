import { restoreLibraryItems } from "@excalidraw/excalidraw";
import * as api from "../../api";

type LibraryItem = { id: string } & Record<string, any>;

/** What tells two versions of an item apart, as in the engine's own check. */
const fingerprint = (item: LibraryItem): string =>
  JSON.stringify([
    item.name ?? "",
    item.status,
    item.elements.map((element: any) => [
      element.id,
      element.version,
      element.versionNonce,
    ]),
  ]);

// Library state belongs to the page: the items it last synced with the server,
// and a queue so that loads and saves never interleave.
let lastSynced = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();

const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
};

const remember = (items: readonly LibraryItem[]) => {
  lastSynced = new Map(items.map((item) => [item.id, fingerprint(item)]));
};

/** Load the library and record it as what later saves are compared with. */
export const loadLibrary = (): Promise<LibraryItem[]> =>
  enqueue(async () => {
    let items: LibraryItem[] = [];
    try {
      // The engine completes items while loading them. Record that form, or
      // every untouched item would look edited on the first save.
      items = restoreLibraryItems(
        (await api.getLibrary()) as any,
        "unpublished",
      ) as unknown as LibraryItem[];
    } catch (err) {
      console.warn("Failed to load library, using empty:", err);
    }
    remember(items);
    return items;
  });

/**
 * Save what this page added, edited or removed since its last sync on top of
 * the library that is stored now, so changes from other pages are kept.
 */
export const saveLibrary = (items: readonly LibraryItem[]): Promise<void> =>
  enqueue(async () => {
    const present = new Set(items.map((item) => item.id));
    const removed = new Set(
      [...lastSynced.keys()].filter((id) => !present.has(id)),
    );
    const changed = new Map(
      items
        .filter((item) => lastSynced.get(item.id) !== fingerprint(item))
        .map((item) => [item.id, item]),
    );
    if (removed.size === 0 && changed.size === 0) return;

    const stored = (await api.getLibrary()) as LibraryItem[];
    const storedIds = new Set(stored.map((item) => item.id));
    await api.updateLibrary([
      ...[...changed.values()].filter((item) => !storedIds.has(item.id)),
      ...stored
        .filter((item) => !removed.has(item.id))
        .map((item) => changed.get(item.id) ?? item),
    ]);
    remember(items);
  });
