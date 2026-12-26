import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { MutableRefObject } from "react";
import { toast } from "sonner";
import * as api from "../../api";
import { rehydrateFilesFromUrls } from "../../utils/rehydrateFiles";
import { canonicalElements } from "./canonicalElements";
import { mergeScenes, sameSceneContent } from "./sceneMerge";
import type { MergeSide } from "./sceneMerge";
import { getPersistedAppState, getStoredFileRefs } from "./shared";
import type { useEditorDrafts } from "./useEditorDrafts";
import type { MergeLatest, useEditorPersistence } from "./useEditorPersistence";
import type { SceneLoaderRefs } from "./useEditorSceneLoader";

const POLL_INTERVAL_MS = 5_000;
const IDLE_CHECK_MS = 200;

type SyncParams = {
  drawingId?: string;
  isReady: boolean;
  refs: SceneLoaderRefs;
  mergeLatest: MutableRefObject<MergeLatest | null>;
  loadImages: (files: Record<string, any>) => Promise<void>;
  drafts: Pick<
    ReturnType<typeof useEditorDrafts>,
    "ready" | "drafts" | "revision" | "acknowledge" | "discard"
  >;
  persistence: ReturnType<typeof useEditorPersistence>;
  setDrawingName: (name: string) => void;
  computeElementOrderSig: (elements: readonly any[]) => string;
  recordElementVersion: (element: any) => void;
  normalizeImageElementStatus: (
    elements: readonly any[],
    files: Record<string, any>,
  ) => readonly any[];
};

const isInline = (file: any): boolean =>
  typeof file?.dataURL === "string" && file.dataURL.startsWith("data:");

/** Replacing the scene mid-gesture would drop what is under the pointer. */
const isBusy = (editor: any): boolean => {
  const state = editor.getAppState?.() ?? {};
  return Boolean(
    state.cursorButton === "down" ||
    state.editingTextElement ||
    state.newElement ||
    state.multiElement,
  );
};

/** Keep this page's canvas and the server's scene in step by merging. */
export const useEditorSync = ({
  drawingId,
  isReady,
  refs,
  mergeLatest: mergeLatestRef,
  loadImages,
  drafts,
  persistence,
  setDrawingName,
  computeElementOrderSig,
  recordElementVersion,
  normalizeImageElementStatus,
}: SyncParams) => {
  const sessionRef = useRef({ drawingId });
  const mounted = useRef(true);
  useLayoutEffect(() => {
    sessionRef.current = { drawingId };
  }, [drawingId]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const mergeLatest: MergeLatest = async (prefer) => {
    const session = sessionRef.current;
    const editor = refs.excalidrawAPI.current;
    const assertCurrent = () => {
      if (
        !mounted.current ||
        sessionRef.current !== session ||
        refs.excalidrawAPI.current !== editor
      )
        throw new Error("The drawing was closed");
    };
    if (!drawingId || !editor) throw new Error("Drawing is still loading");

    const latest = await api.getDrawing(drawingId);
    if (typeof latest.version !== "number")
      throw new Error("Drawing has no version");
    if (latest.elements.length === 0 && latest.preview)
      throw new Error("Blank scene has an existing preview");
    const theirFiles: Record<string, any> = latest.files ?? {};
    const used = new Set(
      latest.elements.filter((e) => !e.isDeleted).map((e) => e.fileId),
    );
    const known = { ...refs.latestFiles.current, ...editor.getFiles() };
    const fetched = await rehydrateFilesFromUrls(
      Object.fromEntries(
        Object.entries(theirFiles).filter(
          ([id]) => used.has(id) && !isInline(known[id]),
        ),
      ),
    );
    while (mounted.current && isBusy(editor))
      await new Promise((resolve) => setTimeout(resolve, IDLE_CHECK_MS));
    assertCurrent();

    // From here on everything is synchronous: no edit can slip in between.
    const files: Record<string, any> = {
      ...theirFiles,
      ...refs.latestFiles.current,
      ...fetched,
      ...editor.getFiles(),
    };
    const theirs = canonicalElements(
      normalizeImageElementStatus(latest.elements, files),
    );
    const result = mergeScenes(
      canonicalElements(refs.lastPersistedElements.current),
      theirs,
      editor.getSceneElementsIncludingDeleted(),
      prefer,
    );
    if (result.conflicts.length > 0 && !prefer)
      return { status: "conflict", conflicts: result.conflicts };

    const baseAppState = refs.lastPersistedAppState.current;
    const theirAppState = getPersistedAppState(latest.appState);
    const myAppState = getPersistedAppState(editor.getAppState());
    const appState = Object.fromEntries(
      [
        ...new Set([...Object.keys(theirAppState), ...Object.keys(myAppState)]),
      ].map((key) => [
        key,
        baseAppState &&
        (baseAppState[key] ?? null) === (myAppState[key] ?? null)
          ? (theirAppState[key] ?? myAppState[key])
          : (myAppState[key] ?? theirAppState[key]),
      ]),
    );

    refs.isSyncing.current = true;
    try {
      const inline = Object.values(fetched).filter(isInline);
      if (inline.length > 0) editor.addFiles(inline);
      editor.updateScene({
        elements: result.elements,
        appState,
        captureUpdate: "NEVER",
      });
    } finally {
      refs.isSyncing.current = false;
    }
    const applied = editor.getSceneElementsIncludingDeleted();
    refs.elementVersionMap.current.clear();
    applied.forEach(recordElementVersion);
    refs.lastSyncedElementOrderSig.current = computeElementOrderSig(applied);
    refs.latestElements.current = applied;
    refs.latestAppState.current = {
      ...refs.latestAppState.current,
      ...appState,
    };
    refs.latestFiles.current = files;
    refs.lastSyncedFiles.current = files;
    refs.lastPersistedFiles.current = Object.fromEntries(
      Object.keys(theirFiles).map((id) => [id, files[id]]),
    );
    Object.assign(
      refs.uploadedRefs.current,
      getStoredFileRefs(drawingId, theirFiles),
    );
    refs.lastPersistedElements.current = structuredClone(theirs);
    refs.lastPersistedAppState.current = theirAppState;
    refs.currentDrawingVersion.current = latest.version;
    setDrawingName(latest.name);
    // Images that did not arrive with the merge keep loading behind it.
    void loadImages(
      Object.fromEntries(
        Object.keys(fetched)
          .filter((id) => !isInline(files[id]))
          .map((id) => [id, files[id]]),
      ),
    );

    const appStateChanged = Object.keys(appState).some(
      (key) => (appState[key] ?? null) !== (theirAppState[key] ?? null),
    );
    if (result.hasLocalChanges || appStateChanged) persistence.markChanged();
    else {
      persistence.markSaved();
      void drafts.acknowledge(drafts.revision.current);
    }
    if (result.incoming > 0)
      toast.info(
        `Merged ${result.incoming} ${result.incoming === 1 ? "change" : "changes"} saved elsewhere`,
        { id: "merged-changes" },
      );
    return { status: "merged" };
  };
  useLayoutEffect(() => {
    mergeLatestRef.current = mergeLatest;
  });

  const saveIfChanged = useCallback(() => {
    const editor = refs.excalidrawAPI.current;
    if (!drawingId || !editor || !refs.hasSceneChangesSinceLoad.current) return;
    persistence.debouncedSave(
      drawingId,
      editor.getSceneElementsIncludingDeleted(),
      editor.getAppState(),
      editor.getFiles() ?? {},
    );
  }, [drawingId, persistence, refs]);

  // A page closed right after its last save reached the server still has that
  // edit stored as a draft. Offering to "recover" it would only raise doubts.
  const { discard, drafts: storedDrafts, ready: draftsReady } = drafts;
  useEffect(() => {
    if (!isReady || !draftsReady || storedDrafts.length === 0) return;
    if (refs.currentDrawingVersion.current === null) return;
    const server = canonicalElements(refs.lastPersistedElements.current);
    const saved = storedDrafts.filter((draft) =>
      sameSceneContent(canonicalElements(draft.elements), server),
    );
    if (saved.length > 0) void discard(saved);
  }, [discard, draftsReady, isReady, refs, storedDrafts]);

  const checkRef = useRef<() => Promise<void>>(async () => undefined);
  const checking = useRef(false);
  useLayoutEffect(() => {
    checkRef.current = async () => {
      const canCheck = () =>
        mounted.current &&
        document.visibilityState !== "hidden" &&
        drafts.ready &&
        drafts.drafts.length === 0 &&
        refs.currentDrawingVersion.current !== null &&
        persistence.pendingSavesRef.current === 0 &&
        !persistence.conflictRef.current &&
        !persistence.resolutionPendingRef.current &&
        !persistence.historyRestorePendingRef.current &&
        refs.excalidrawAPI.current &&
        !isBusy(refs.excalidrawAPI.current);
      if (!drawingId || checking.current || !canCheck()) return;
      checking.current = true;
      try {
        const version = await api.getDrawingVersion(drawingId);
        if (
          typeof version !== "number" ||
          version === refs.currentDrawingVersion.current ||
          !canCheck()
        )
          return;
        await persistence.runBetweenSaves(async () => {
          const outcome = await mergeLatest();
          if (outcome.status === "conflict")
            persistence.enterConflict(outcome.conflicts);
          else saveIfChanged();
        });
      } catch {
        // A failed check leaves the canvas and its base version intact.
      } finally {
        checking.current = false;
      }
    };
  });
  useEffect(() => {
    const check = () => void checkRef.current();
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    const timer = window.setInterval(check, POLL_INTERVAL_MS);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  /** Settle elements changed on both sides, keeping all other edits. */
  const resolveConflict = async (prefer: MergeSide) => {
    if (persistence.resolutionPendingRef.current) return;
    const session = sessionRef.current;
    persistence.setResolutionPending(true);
    try {
      await refs.saveQueue.current.catch(() => undefined);
      await mergeLatest(prefer);
      persistence.leaveConflict();
    } catch {
      if (mounted.current && sessionRef.current === session)
        toast.error(
          "Could not load the other version. Your changes are still here.",
        );
    } finally {
      if (mounted.current && sessionRef.current === session)
        persistence.setResolutionPending(false);
    }
    if (!persistence.conflictRef.current) saveIfChanged();
  };

  return { resolveConflict };
};
