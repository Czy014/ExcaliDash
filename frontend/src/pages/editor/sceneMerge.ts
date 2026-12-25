/**
 * Three-way merge of Excalidraw scenes, element by element and field by field.
 *
 *   base   = the last server version this page loaded, saved or merged,
 *   theirs = the server's current scene,
 *   mine   = the live canvas.
 *
 * A field changed on one side takes that side's value. Only a field changed on
 * both sides to different values, or an element deleted on one side and edited
 * on the other, is a conflict.
 */
type Element = Record<string, any>;

export type MergeSide = "mine" | "theirs";

export type MergeConflict = {
  id: string;
  label: string;
  fields: string[];
};

export type MergeResult = {
  elements: Element[];
  conflicts: MergeConflict[];
  /** Elements that differ from this page's canvas after the merge. */
  incoming: number;
  /** Whether the result contains anything the server does not have yet. */
  hasLocalChanges: boolean;
};

// Bookkeeping, z-order keys (array order decides) and image load state say
// nothing about what the user changed.
const IGNORED = new Set([
  "version",
  "versionNonce",
  "updated",
  "index",
  "status",
]);
const GEOMETRY = new Set([
  "x",
  "y",
  "width",
  "height",
  "angle",
  "points",
  "lastCommittedPoint",
  "fixedSegments",
  "startIsSpecial",
  "endIsSpecial",
  "startBinding",
  "endBinding",
]);

const same = (a: any, b: any): boolean => {
  if (a === b || (a == null && b == null)) return true;
  if (typeof a === "number" && typeof b === "number")
    return Math.abs(a - b) <= 1e-6;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => same(value, b[i]));
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    !Array.isArray(a) &&
    !Array.isArray(b)
  )
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
      same(a[key], b[key]),
    );
  return false;
};

const boundKey = (bound: any) => `${bound?.type}:${bound?.id}`;
const boundOf = (element?: Element): any[] =>
  Array.isArray(element?.boundElements) ? element.boundElements : [];

const sameField = (key: string, a?: Element, b?: Element): boolean => {
  if (key !== "boundElements") return same(a?.[key], b?.[key]);
  const left = new Set(boundOf(a).map(boundKey));
  const right = new Set(boundOf(b).map(boundKey));
  return left.size === right.size && [...left].every((id) => right.has(id));
};

const fieldsOf = (...elements: (Element | undefined)[]) =>
  [
    ...new Set(elements.flatMap((element) => Object.keys(element ?? {}))),
  ].filter((key) => !IGNORED.has(key));

export const sameElement = (a: Element, b: Element): boolean =>
  fieldsOf(a, b).every((key) => sameField(key, a, b));

/** Same drawing content, regardless of versions; tombstones do not count. */
export const sameSceneContent = (
  a: readonly Element[],
  b: readonly Element[],
): boolean => {
  const left = a.filter((element) => !element.isDeleted);
  const right = b.filter((element) => !element.isDeleted);
  return (
    left.length === right.length &&
    left.every(
      (element, i) =>
        element.id === right[i].id && sameElement(element, right[i]),
    )
  );
};

const mergeBound = (base?: Element, theirs?: Element, mine?: Element) => {
  const before = new Set(boundOf(base).map(boundKey));
  const inTheirs = new Set(boundOf(theirs).map(boundKey));
  const inMine = new Set(boundOf(mine).map(boundKey));
  const merged = new Map(
    [...boundOf(theirs), ...boundOf(mine)].map((bound) => [
      boundKey(bound),
      bound,
    ]),
  );
  // Keep additions from either side and removals from either side.
  return [...merged]
    .filter(
      ([key]) => !before.has(key) || (inTheirs.has(key) && inMine.has(key)),
    )
    .map(([, bound]) => bound);
};

const describe = (element: Element): string => {
  const text = typeof element.text === "string" ? element.text.trim() : "";
  const name = text || (typeof element.name === "string" ? element.name : "");
  return name
    ? `${element.type} “${name.replace(/\s+/g, " ").slice(0, 24)}”`
    : String(element.type ?? "element");
};

const commonOrder = (
  elements: readonly Element[],
  shared: ReadonlySet<string>,
) => elements.filter(({ id }) => shared.has(id)).map(({ id }) => id);

const byId = (elements: readonly Element[]) =>
  new Map(elements.map((element) => [element.id as string, element]));

export const mergeScenes = (
  baseElements: readonly Element[],
  theirElements: readonly Element[],
  myElements: readonly Element[],
  prefer?: MergeSide,
): MergeResult => {
  const base = byId(baseElements);
  const theirs = byId(theirElements);
  const mine = byId(myElements);
  const conflicts: MergeConflict[] = [];
  const merged = new Map<string, Element>();
  const winner: MergeSide = prefer ?? "mine";

  const moved = (id: unknown): boolean => {
    const before = typeof id === "string" ? base.get(id) : undefined;
    if (!before) return false;
    return [theirs.get(id as string), mine.get(id as string)].some(
      (after) =>
        after &&
        ["x", "y", "width", "height", "angle"].some(
          (key) => !same(before[key], after[key]),
        ),
    );
  };
  // Excalidraw recomputes labels and bound arrows when their shapes move, so
  // two such recomputations are not two competing edits by the user.
  const followsMovedShape = (...sides: Element[]) =>
    sides.some(
      (element) =>
        moved(element.containerId) ||
        moved(element.startBinding?.elementId) ||
        moved(element.endBinding?.elementId),
    );

  const mergeElement = (id: string): Element | null => {
    const b = base.get(id);
    const t = theirs.get(id);
    const m = mine.get(id);
    if (!t || !m) {
      const present = (t ?? m)!;
      const side: MergeSide = t ? "theirs" : "mine";
      // New on one side, or purged on the other after being deleted there.
      if (!b) return present;
      if (present.isDeleted || sameElement(present, b)) return null;
      conflicts.push({ id, label: describe(present), fields: ["deleted"] });
      return side === winner ? present : null;
    }
    if (sameElement(t, m)) return t;
    if (b && sameElement(m, b)) return t;
    if (b && sameElement(t, b)) return m;

    if (b && !b.isDeleted && Boolean(t.isDeleted) !== Boolean(m.isDeleted)) {
      conflicts.push({ id, label: describe(b), fields: ["deleted"] });
      const kept = winner === "mine" ? m : t;
      return stamp({ ...kept }, t, m);
    }
    if (t.isDeleted && m.isDeleted) return t;

    const result: Element = { ...t };
    const clashing: string[] = [];
    let derived: boolean | undefined;
    for (const key of fieldsOf(b, t, m)) {
      if (key === "boundElements") {
        const bound = mergeBound(b, t, m);
        result.boundElements = bound.length || t.boundElements ? bound : null;
        continue;
      }
      if (sameField(key, t, m) || (b && sameField(key, m, b))) continue;
      if (b && sameField(key, t, b)) {
        result[key] = m[key];
        continue;
      }
      if (GEOMETRY.has(key) && (derived ??= followsMovedShape(t, m))) {
        result[key] = m[key];
        continue;
      }
      clashing.push(key);
      if (winner === "mine") result[key] = m[key];
    }
    if (m.status === "saved") result.status = m.status;
    if (clashing.length)
      conflicts.push({ id, label: describe(m), fields: clashing });
    return stamp(result, t, m);
  };

  // Follow this page's z-order if only this page changed it, else theirs.
  const shared = new Set(
    [...base.keys()].filter((id) => theirs.has(id) && mine.has(id)),
  );
  const order = (elements: readonly Element[]) =>
    commonOrder(elements, shared).join("\n");
  const myOrder =
    order(myElements) !== order(baseElements) &&
    order(theirElements) === order(baseElements);
  const [skeleton, extra] = myOrder
    ? [myElements, theirElements]
    : [theirElements, myElements];
  const inSkeleton = new Set(skeleton.map(({ id }) => id));
  const following = new Map<string | null, string[]>();
  let anchor: string | null = null;
  for (const { id } of extra) {
    if (inSkeleton.has(id)) anchor = id;
    else following.set(anchor, [...(following.get(anchor) ?? []), id]);
  }
  const ids = [
    ...(following.get(null) ?? []),
    ...skeleton.flatMap(({ id }) => [id, ...(following.get(id) ?? [])]),
  ];
  for (const id of ids) {
    const element = mergeElement(id);
    if (element) merged.set(id, element);
  }

  const elements = repairReferences([...merged.values()]);
  const incoming =
    elements.filter((element) => {
      const current = mine.get(element.id);
      return current ? !sameElement(element, current) : !element.isDeleted;
    }).length +
    myElements.filter(({ id, isDeleted }) => !isDeleted && !merged.has(id))
      .length;
  const live = elements.filter((element) => !element.isDeleted);
  return {
    elements,
    conflicts,
    incoming,
    hasLocalChanges:
      !sameSceneContent(live, theirElements) ||
      elements.some(
        ({ id, isDeleted }) =>
          isDeleted && theirs.has(id) && !theirs.get(id)!.isDeleted,
      ),
  };
};

/** A combined element is newer than both of its sources. */
const stamp = (element: Element, theirs: Element, mine: Element): Element => ({
  ...element,
  version: Math.max(theirs.version ?? 0, mine.version ?? 0) + 1,
  versionNonce: Math.floor(Math.random() * 2 ** 31),
  updated: Date.now(),
});

/** Drop references to elements that did not survive the merge. */
const repairReferences = (elements: Element[]): Element[] => {
  const live = new Set(
    elements.filter((element) => !element.isDeleted).map(({ id }) => id),
  );
  const orphaned = (element: Element) =>
    !element.isDeleted &&
    element.type === "text" &&
    element.containerId &&
    !live.has(element.containerId);
  for (const element of elements)
    if (orphaned(element)) live.delete(element.id);
  return elements.map((element) => {
    if (element.isDeleted) return element;
    const patch: Element = {};
    if (orphaned(element)) patch.isDeleted = true;
    for (const key of ["startBinding", "endBinding"]) {
      if (element[key]?.elementId && !live.has(element[key].elementId))
        patch[key] = null;
    }
    if (element.frameId && !live.has(element.frameId)) patch.frameId = null;
    const bound = boundOf(element);
    if (bound.some(({ id }) => !live.has(id)))
      patch.boundElements = bound.filter(({ id }) => live.has(id));
    return Object.keys(patch).length
      ? stamp({ ...element, ...patch }, element, element)
      : element;
  });
};
