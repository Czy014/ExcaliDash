import React, { useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import { useEditorPersistence } from "../src/pages/editor/useEditorPersistence";
import { useEditorSync } from "../src/pages/editor/useEditorSync";

vi.mock("../src/api", () => ({
  getDrawing: vi.fn(),
  getDrawingVersion: vi.fn(),
  saveDrawingScene: vi.fn(),
  updateDrawing: vi.fn(),
  isAxiosError: (e: any) => Boolean(e.response),
}));
vi.mock("../src/utils/rehydrateFiles", () => ({
  rehydrateFilesFromUrls: vi.fn(async (files) =>
    Object.fromEntries(
      Object.entries(files).map(([id, file]: any) => [
        id,
        { ...file, dataURL: `data:${id}` },
      ]),
    ),
  ),
}));
vi.mock("../src/utils/imageCompression", () => ({
  compressExcalidrawFiles: vi.fn(async (files) => ({ files, changed: false })),
}));
vi.mock("@excalidraw/excalidraw", () => ({
  exportScene: vi.fn(),
  restoreElements: (elements: any[]) => elements,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn() } }));

const ref = <T,>(current: T) => ({ current });
const box = (id: string, extra = {}) => ({
  id,
  type: "rectangle",
  x: 0,
  version: 1,
  isDeleted: false,
  ...extra,
});
const server = (elements: any[], version = 11, extra = {}) => ({
  name: "Server drawing",
  version,
  elements,
  appState: {},
  files: {},
  ...extra,
});
let renderer: ReactTestRenderer | undefined;

const harness = () => {
  const base = [box("a"), box("b")];
  let live: any[] = structuredClone(base);
  let state: any = { viewBackgroundColor: "#ffffff" };
  const refs = {
    currentDrawingVersion: ref<number | null>(10),
    hasSceneChangesSinceLoad: ref(false),
    latestElements: ref<readonly any[]>(live),
    initialSceneElements: ref<readonly any[]>([]),
    latestAppState: ref<any>(state),
    latestFiles: ref<any>({}),
    lastPersistedElements: ref<readonly any[]>(base),
    lastPersistedAppState: ref<any>({
      viewBackgroundColor: "#ffffff",
      gridSize: null,
    }),
    lastPersistedFiles: ref<any>({}),
    lastSyncedFiles: ref({}),
    lastSyncedElementOrderSig: ref(""),
    isSyncing: ref(false),
    isUnmounting: ref(false),
    lastLocalChangeAt: ref(0),
    suspiciousBlankLoad: ref(false),
    isBootstrappingScene: ref(false),
    hasHydratedInitialScene: ref(true),
    elementVersionMap: ref(new Map()),
    saveQueue: ref(Promise.resolve()),
    uploadedRefs: ref({}),
    debouncedSave: ref(null),
    excalidrawAPI: ref<any>(null),
  };
  const editor = {
    getSceneElementsIncludingDeleted: () => live,
    getAppState: () => state,
    getFiles: () => ({}),
    updateScene: vi.fn(({ elements }) => {
      live = elements;
    }),
    addFiles: vi.fn(),
    resetScene: vi.fn(),
  };
  refs.excalidrawAPI.current = editor;
  const drafts = {
    revision: ref(1),
    acknowledge: vi.fn(async () => {}),
    capture: vi.fn(() => {
      drafts.revision.current += 1;
    }),
    discard: vi.fn(async () => {}),
    ready: true,
    drafts: [] as any[],
  };
  const mergeLatest = ref<any>(null);
  let persistence!: ReturnType<typeof useEditorPersistence>;
  let sync!: ReturnType<typeof useEditorSync>;
  function Harness({ drawingId = "drawing" }: { drawingId?: string }) {
    const nextPersistence = useEditorPersistence({
      drawingId,
      canEdit: true,
      refs,
      drafts,
      mergeLatest,
      normalizeImageElementStatus: (elements = []) => elements,
      resolveSafeSnapshot: (snapshot = []) => ({
        snapshot,
        prevented: false,
        staleEmptySnapshot: false,
        staleNonRenderableSnapshot: false,
      }),
    });
    const nextSync = useEditorSync({
      loadImages: vi.fn(),
      drawingId,
      isReady: true,
      refs,
      mergeLatest,
      drafts,
      persistence: nextPersistence,
      setDrawingName: vi.fn(),
      computeElementOrderSig: () => "",
      recordElementVersion: vi.fn(),
      normalizeImageElementStatus: (elements) => elements,
    });
    useLayoutEffect(() => {
      persistence = nextPersistence;
      sync = nextSync;
    });
    return null;
  }
  return {
    Harness,
    refs,
    drafts,
    editor,
    get live() {
      return live;
    },
    setState: (next: any) => {
      state = { ...state, ...next };
    },
    edit: (elements: any[]) => {
      live = elements;
      refs.latestElements.current = elements;
      persistence.markChanged();
    },
    get persistence() {
      return persistence;
    },
    get sync() {
      return sync;
    },
  };
};
const mount = async (Component: React.ComponentType) => {
  await act(async () => {
    renderer = create(<Component />);
  });
};
const advance = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const focus = async () => {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await advance(0);
};
const serve = (drawing: ReturnType<typeof server>) => {
  vi.mocked(api.getDrawingVersion).mockResolvedValue(drawing.version);
  vi.mocked(api.getDrawing).mockResolvedValue(drawing as never);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), {
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    }),
  );
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { visibilityState: "visible" }),
  );
  vi.mocked(api.saveDrawingScene)
    .mockReset()
    .mockResolvedValue({ version: 12 });
  serve(server([box("a", { x: 5 }), box("b")]));
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("noticing saves made elsewhere", () => {
  it("shows them in a clean open page without writing back or resetting the view", async () => {
    const h = harness();
    await mount(h.Harness);
    await advance(5_100);
    expect(h.live[0].x).toBe(5);
    expect(h.refs.currentDrawingVersion.current).toBe(11);
    expect(h.editor.resetScene).not.toHaveBeenCalled();
    await advance(20_000);
    expect(api.saveDrawingScene).not.toHaveBeenCalled();
  });
  it("does not download the scene while its version is unchanged", async () => {
    const h = harness();
    vi.mocked(api.getDrawingVersion).mockResolvedValue(10);
    await mount(h.Harness);
    await advance(20_000);
    expect(api.getDrawingVersion).toHaveBeenCalled();
    expect(api.getDrawing).not.toHaveBeenCalled();
  });
  it("combines them with unsaved edits and saves the result", async () => {
    const h = harness();
    await mount(h.Harness);
    h.edit([box("a"), box("b", { x: 9 }), box("mine")]);
    await focus();
    expect(h.live.map(({ id, x }) => [id, x])).toEqual([
      ["a", 5],
      ["b", 9],
      ["mine", 0],
    ]);
    await advance(2_100);
    expect(api.saveDrawingScene).toHaveBeenCalledWith(
      "drawing",
      expect.objectContaining({ version: 11 }),
    );
    expect(h.persistence.saveState).toBe("saved");
  });
  it("keeps the canvas and asks when the same element changed", async () => {
    const h = harness();
    await mount(h.Harness);
    h.edit([box("a", { x: 7 }), box("b")]);
    await focus();
    expect(h.persistence.conflict).toBe(true);
    expect(h.persistence.conflictElements).toHaveLength(1);
    expect(h.live[0].x).toBe(7);
    expect(h.editor.updateScene).not.toHaveBeenCalled();
  });
  it.each([
    "saving",
    "conflict",
    "resolution",
    "history",
    "drafts",
    "loading-drafts",
    "hidden",
    "dragging",
    "typing",
  ])("does not check while %s", async (condition) => {
    const h = harness();
    if (condition === "drafts") h.drafts.drafts.push({ elements: [box("z")] });
    if (condition === "loading-drafts") h.drafts.ready = false;
    if (condition === "dragging") h.setState({ cursorButton: "down" });
    if (condition === "typing") h.setState({ editingTextElement: {} });
    await mount(h.Harness);
    if (condition === "saving") h.persistence.pendingSavesRef.current = 1;
    if (condition === "conflict") h.persistence.conflictRef.current = true;
    if (condition === "resolution")
      h.persistence.resolutionPendingRef.current = true;
    if (condition === "history")
      h.persistence.historyRestorePendingRef.current = true;
    if (condition === "hidden") (document as any).visibilityState = "hidden";
    await focus();
    expect(api.getDrawingVersion).not.toHaveBeenCalled();
  });
  it("waits for a gesture that starts during the download", async () => {
    const h = harness();
    await mount(h.Harness);
    vi.mocked(api.getDrawing).mockImplementationOnce(async () => {
      h.setState({ cursorButton: "down" });
      return server([box("a", { x: 5 }), box("b")]) as never;
    });
    await focus();
    await advance(1_000);
    expect(h.editor.updateScene).not.toHaveBeenCalled();
    h.edit([box("a"), box("b", { x: 3 })]);
    h.setState({ cursorButton: "up" });
    await advance(300);
    expect(h.live.map(({ x }) => x)).toEqual([5, 3]);
  });
  it("ignores an old drawing's response after navigation", async () => {
    const h = harness();
    await mount(h.Harness);
    let respond!: (drawing: any) => void;
    vi.mocked(api.getDrawing).mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    await focus();
    await act(async () => {
      renderer!.update(<h.Harness drawingId="other" />);
      respond(server([box("leaked")]));
    });
    expect(h.editor.updateScene).not.toHaveBeenCalled();
  });
  it.each(["version", "scene", "blank"])(
    "keeps the canvas when the %s read is unusable",
    async (failure) => {
      const h = harness();
      await mount(h.Harness);
      if (failure === "version")
        vi.mocked(api.getDrawingVersion).mockRejectedValue(
          new Error("offline"),
        );
      if (failure === "scene")
        vi.mocked(api.getDrawing).mockRejectedValue(new Error("offline"));
      if (failure === "blank") serve(server([], 11, { preview: "<svg />" }));
      await focus();
      expect(h.refs.currentDrawingVersion.current).toBe(10);
      expect(h.editor.updateScene).not.toHaveBeenCalled();
    },
  );
  it("loads only the images it does not have yet", async () => {
    const h = harness();
    h.refs.latestFiles.current = { known: { dataURL: "data:local" } };
    await mount(h.Harness);
    const image = (id: string) => box(id, { type: "image", fileId: id });
    serve(
      server([box("a"), box("b"), image("known"), image("new")], 11, {
        files: {
          known: { dataURL: "/api/files/d/known" },
          new: { dataURL: "/api/files/d/new" },
          unused: { dataURL: "/api/files/d/unused" },
        },
      }),
    );
    await focus();
    expect(h.editor.addFiles).toHaveBeenCalledWith([{ dataURL: "data:new" }]);
    expect(h.refs.latestFiles.current.known.dataURL).toBe("data:local");
  });
});

describe("settling a conflict", () => {
  it.each([
    ["mine", 7],
    ["theirs", 5],
  ] as const)("applies %s and keeps other edits", async (prefer, x) => {
    const h = harness();
    await mount(h.Harness);
    h.edit([box("a", { x: 7 }), box("b"), box("mine")]);
    await focus();
    await act(async () => h.sync.resolveConflict(prefer));
    expect(h.live.find(({ id }) => id === "a").x).toBe(x);
    expect(h.live.map(({ id }) => id)).toContain("mine");
    expect(h.persistence.conflict).toBe(false);
    await advance(2_100);
    expect(api.saveDrawingScene).toHaveBeenCalledOnce();
  });
  it("stays in conflict when the other version cannot be read", async () => {
    const h = harness();
    await mount(h.Harness);
    h.edit([box("a", { x: 7 }), box("b")]);
    await focus();
    vi.mocked(api.getDrawing).mockRejectedValue(new Error("offline"));
    await act(async () => h.sync.resolveConflict("mine"));
    expect(h.persistence.conflict).toBe(true);
    expect(h.live[0].x).toBe(7);
  });
});

it("forgets drafts whose content already reached the server", async () => {
  const h = harness();
  const saved = { elements: [box("a", { version: 3 }), box("b")] };
  const unsaved = { elements: [box("a"), box("b"), box("lost")] };
  h.drafts.drafts.push(saved, unsaved);
  await mount(h.Harness);
  expect(h.drafts.discard).toHaveBeenCalledWith([saved]);
});
