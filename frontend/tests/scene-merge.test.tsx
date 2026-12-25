import { describe, expect, it } from "vitest";
import { mergeScenes, sameSceneContent } from "../src/pages/editor/sceneMerge";

const box = (id: string, extra = {}) => ({
  id,
  type: "rectangle",
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  strokeColor: "#000",
  isDeleted: false,
  version: 1,
  versionNonce: 1,
  boundElements: null as any,
  ...extra,
});
const ids = (elements: any[]) =>
  elements.filter((e) => !e.isDeleted).map((e) => e.id);
const find = (elements: any[], id: string) =>
  elements.find((e) => e.id === id)!;

describe("mergeScenes", () => {
  it("combines edits to different elements", () => {
    const base = [box("a"), box("b")];
    const result = mergeScenes(
      base,
      [box("a", { x: 5, version: 2 }), box("b"), box("theirs")],
      [box("a"), box("b", { y: 7, version: 2 }), box("mine")],
    );
    expect(result.conflicts).toEqual([]);
    expect(find(result.elements, "a").x).toBe(5);
    expect(find(result.elements, "b").y).toBe(7);
    expect(ids(result.elements).sort()).toEqual(["a", "b", "mine", "theirs"]);
    expect(result.incoming).toBe(2);
    expect(result.hasLocalChanges).toBe(true);
  });
  it("combines different fields of one element into a newer version", () => {
    const result = mergeScenes(
      [box("a")],
      [box("a", { strokeColor: "red", version: 4 })],
      [box("a", { x: 5, version: 9 })],
    );
    expect(result.conflicts).toEqual([]);
    expect(result.elements[0]).toMatchObject({
      x: 5,
      strokeColor: "red",
      version: 10,
    });
  });
  it("reports the same field changed on both sides and applies the choice", () => {
    const base = [box("a"), box("b")];
    const theirs = [box("a", { x: 1 }), box("b", { strokeColor: "red" })];
    const mine = [box("a", { x: 2 }), box("b"), box("new")];
    const { conflicts } = mergeScenes(base, theirs, mine);
    expect(conflicts).toEqual([{ id: "a", label: "rectangle", fields: ["x"] }]);
    for (const [prefer, x] of [
      ["mine", 2],
      ["theirs", 1],
    ] as const) {
      const { elements } = mergeScenes(base, theirs, mine, prefer);
      expect(find(elements, "a").x).toBe(x);
      // Everything that does not clash is kept whichever side wins.
      expect(find(elements, "b").strokeColor).toBe("red");
      expect(ids(elements)).toContain("new");
    }
  });
  it("takes deletions of untouched elements, as tombstones or purged", () => {
    const base = [box("a"), box("b"), box("c")];
    const result = mergeScenes(
      base,
      [box("a", { isDeleted: true }), box("c")],
      [box("a"), box("b"), box("c", { isDeleted: true })],
    );
    expect(result.conflicts).toEqual([]);
    expect(ids(result.elements)).toEqual([]);
    expect(result.hasLocalChanges).toBe(true);
  });
  it.each([
    ["tombstone", [box("a", { isDeleted: true })]],
    ["purged", []],
  ])("asks when a %s was edited here", (_, theirs) => {
    const mine = [box("a", { x: 3 })];
    expect(mergeScenes([box("a")], theirs, mine).conflicts).toHaveLength(1);
    expect(ids(mergeScenes([box("a")], theirs, mine, "mine").elements)).toEqual(
      ["a"],
    );
    expect(
      ids(mergeScenes([box("a")], theirs, mine, "theirs").elements),
    ).toEqual([]);
  });
  it("adopts the server scene when nothing changed here", () => {
    const base = [box("a"), box("b")];
    const theirs = [box("b"), box("c"), box("a", { x: 1 })];
    const result = mergeScenes(base, theirs, base);
    expect(result.elements).toEqual(theirs);
    expect(result.hasLocalChanges).toBe(false);
  });
  it("is a no-op for bookkeeping differences", () => {
    const result = mergeScenes(
      [box("a")],
      [box("a", { version: 5, index: "a5", updated: 3 })],
      [box("a", { version: 7, index: "a1", updated: 9, link: undefined })],
    );
    expect(result).toMatchObject({
      conflicts: [],
      incoming: 0,
      hasLocalChanges: false,
    });
  });
  it("keeps a z-order change made on either side", () => {
    const base = [box("a"), box("b"), box("c")];
    const reordered = [box("c"), box("a"), box("b")];
    const withNew = [box("a"), box("new"), box("b"), box("c")];
    expect(ids(mergeScenes(base, withNew, reordered).elements)).toEqual([
      "c",
      "a",
      "new",
      "b",
    ]);
    expect(ids(mergeScenes(base, reordered, withNew).elements)).toEqual([
      "c",
      "a",
      "new",
      "b",
    ]);
  });
  it("does not ask about arrows that merely followed moved shapes", () => {
    const arrow = (extra = {}) =>
      box("arrow", {
        type: "arrow",
        points: [
          [0, 0],
          [9, 9],
        ],
        startBinding: { elementId: "a" },
        endBinding: { elementId: "b" },
        ...extra,
      });
    const base = [box("a"), box("b"), arrow()];
    const result = mergeScenes(
      base,
      [box("a", { x: 5 }), box("b"), arrow({ x: 5 })],
      [box("a"), box("b", { x: 8 }), arrow({ x: 1, width: 17 })],
    );
    expect(result.conflicts).toEqual([]);
    // The user rerouting the same arrow on both sides is still a conflict.
    expect(
      mergeScenes(
        base,
        [box("a"), box("b"), arrow({ x: 5 })],
        [box("a"), box("b"), arrow({ x: 1 })],
      ).conflicts,
    ).toHaveLength(1);
  });
  it("unions bindings and drops references to deleted elements", () => {
    const bound = (id: string) => ({ type: "arrow", id });
    const arrow = (id: string) =>
      box(id, { type: "arrow", startBinding: { elementId: "a" } });
    const both = mergeScenes(
      [box("a")],
      [box("a", { boundElements: [bound("t")] }), arrow("t")],
      [box("a", { boundElements: [bound("m")] }), arrow("m")],
    );
    expect(both.conflicts).toEqual([]);
    expect(find(both.elements, "a").boundElements).toEqual([
      bound("t"),
      bound("m"),
    ]);
    const gone = mergeScenes(
      [box("a")],
      [box("a", { isDeleted: true })],
      [box("a"), arrow("m"), box("label", { type: "text", containerId: "a" })],
    );
    expect(ids(gone.elements)).toEqual(["m"]);
    expect(find(gone.elements, "m").startBinding).toBeNull();
  });
  it("keeps both sides when there is no common base", () => {
    const result = mergeScenes(
      [],
      [box("a", { x: 1 }), box("theirs")],
      [box("a", { x: 2 }), box("draft")],
      "mine",
    );
    expect(find(result.elements, "a").x).toBe(2);
    expect(ids(result.elements).sort()).toEqual(["a", "draft", "theirs"]);
  });
  it("does not modify its inputs", () => {
    const base = [box("a")];
    const theirs = [box("a", { x: 1 }), box("t", { frameId: "gone" })];
    const mine = [box("a", { y: 1 })];
    const before = structuredClone([base, theirs, mine]);
    mergeScenes(base, theirs, mine);
    expect([base, theirs, mine]).toEqual(before);
  });
});

it("compares scenes by content", () => {
  expect(
    sameSceneContent(
      [box("a", { version: 1 }), box("x", { isDeleted: true })],
      [box("a", { version: 8 })],
    ),
  ).toBe(true);
  expect(sameSceneContent([box("a")], [box("a", { x: 1 })])).toBe(false);
  expect(sameSceneContent([box("a"), box("b")], [box("b"), box("a")])).toBe(
    false,
  );
});
