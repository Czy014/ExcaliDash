import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Item = { id: string; name?: string; elements: any[] };
let server: Item[] = [];
const getLibrary = vi.fn(async () => structuredClone(server));
const updateLibrary = vi.fn(async (items: Item[]) => {
  server = structuredClone(items);
  return structuredClone(server);
});
vi.mock("../src/api", () => ({
  getLibrary: () => getLibrary(),
  updateLibrary: (items: Item[]) => updateLibrary(items),
}));
// The engine fills in missing fields while loading a library.
vi.mock("@excalidraw/excalidraw", () => ({
  restoreLibraryItems: (items: Item[]) =>
    items.map((item) => ({ status: "unpublished", ...item })),
}));
vi.mock("sonner", () => ({
  toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const item = (id: string, version = 1, extra = {}): Item => ({
  id,
  elements: [{ id: `${id}-shape`, version, versionNonce: version }],
  ...extra,
});
// Each browser tab has its own module instance (and so its own library state).
const openTab = async () => {
  vi.resetModules();
  const sync = await import("../src/pages/editor/librarySync");
  return { ...sync, items: (await sync.loadLibrary()) as Item[] };
};
const ids = () => server.map(({ id }) => id).sort();

beforeEach(() => {
  server = [];
  getLibrary.mockClear();
  updateLibrary.mockClear();
});

describe("library sync across tabs", () => {
  it("writes nothing when the editor only echoes the loaded library", async () => {
    server = [item("a"), item("b")];
    const tab = await openTab();
    await tab.saveLibrary(structuredClone(tab.items));
    expect(updateLibrary).not.toHaveBeenCalled();
  });

  it("keeps items another tab added", async () => {
    server = [item("a")];
    const stale = await openTab();
    const fresh = await openTab();
    await fresh.saveLibrary([item("x"), item("y"), ...fresh.items]);
    await stale.saveLibrary([item("mine"), ...stale.items]);
    expect(ids()).toEqual(["a", "mine", "x", "y"]);
    // The stale tab never saw x and y, so removing its own item keeps them.
    await stale.saveLibrary(stale.items);
    expect(ids()).toEqual(["a", "x", "y"]);
  });

  it("does not bring back items another tab removed", async () => {
    server = [item("a"), item("b")];
    const stale = await openTab();
    const fresh = await openTab();
    await fresh.saveLibrary(fresh.items.filter(({ id }) => id !== "b"));
    await stale.saveLibrary([item("mine"), ...stale.items]);
    expect(ids()).toEqual(["a", "mine"]);
  });

  it("applies only the item that changed", async () => {
    server = [item("a"), item("b")];
    const one = await openTab();
    const two = await openTab();
    await one.saveLibrary([item("a", 2), one.items[1]]);
    await two.saveLibrary([two.items[0], { ...two.items[1], name: "Named" }]);
    expect(server.find(({ id }) => id === "a")!.elements[0].version).toBe(2);
    expect(server.find(({ id }) => id === "b")!.name).toBe("Named");
  });

  it("clears the library when the user removes every item", async () => {
    server = [item("a"), item("b")];
    const tab = await openTab();
    await tab.saveLibrary([]);
    expect(server).toEqual([]);
  });

  it("keeps the stored library when it could not be loaded", async () => {
    server = [item("a")];
    getLibrary.mockRejectedValueOnce(new Error("offline"));
    const tab = await openTab();
    expect(tab.items).toEqual([]);
    await tab.saveLibrary([item("mine")]);
    expect(ids()).toEqual(["a", "mine"]);
  });

  it("runs overlapping saves one after another and loads after them", async () => {
    const tab = await openTab();
    updateLibrary.mockImplementationOnce(async (items) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      server = structuredClone(items);
      return items;
    });
    void tab.saveLibrary([item("a")]);
    void tab.saveLibrary([item("a"), item("b")]);
    const reopened = (await tab.loadLibrary()) as Item[];
    expect(reopened.map(({ id }) => id).sort()).toEqual(["a", "b"]);
  });

  it("sends a change again after a failed save", async () => {
    const tab = await openTab();
    updateLibrary.mockRejectedValueOnce(new Error("offline"));
    await expect(tab.saveLibrary([item("a")])).rejects.toThrow("offline");
    await tab.saveLibrary([item("a")]);
    expect(ids()).toEqual(["a"]);
  });
});

describe("library import from a URL", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("stores the items the editor merged", async () => {
    server = [item("existing")];
    const sync = await openTab();
    vi.stubGlobal("window", {
      location: {
        hash: "#addLibrary=/lib.excalidrawlib",
        href: "http://localhost/editor/1",
        origin: "http://localhost",
        pathname: "/editor/1",
        search: "",
      },
      history: { replaceState: vi.fn() },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, blob: async () => ({ size: 10 }) })),
    );
    const { useLibraryImportFromUrl } =
      await import("../src/pages/editor/useLibraryImportFromUrl");
    const excalidrawAPIRef = {
      current: {
        updateLibrary: vi.fn(async () => [item("imported"), ...sync.items]),
        getAppState: () => ({}),
      },
    };
    const Probe = () => {
      useLibraryImportFromUrl({ excalidrawAPIRef, isReady: true });
      return null;
    };
    await act(async () => {
      create(<Probe />);
    });
    await vi.waitFor(() => expect(updateLibrary).toHaveBeenCalled());
    expect(ids()).toEqual(["existing", "imported"]);
  });
});
