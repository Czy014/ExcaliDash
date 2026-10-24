import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MutableRefObject } from "react";
import { exportScene } from "@excalidraw/excalidraw";
import debounce from "lodash/debounce";
import { toast } from "sonner";
import * as api from "../../api";
import { saveLibrary } from "./librarySync";
import type { useEditorDrafts } from "./useEditorDrafts";
import { compressExcalidrawFiles } from "../../utils/imageCompression";
import { isDefaultPreviewBackground } from "../../utils/previewSvg";
import {
  applyUploadedFileRefs,
  getFilesDelta,
  getPersistedAppState,
  hasRenderableElements,
} from "./shared";
import type { UploadedFileRefs } from "./shared";
import type { MergeConflict, MergeSide } from "./sceneMerge";

// Save shortly after the user pauses, and at least this often while they keep
// drawing. Short intervals also keep the window for diverging edits small.
const AUTOSAVE_IDLE_MS = 2_000;
const AUTOSAVE_MAX_WAIT_MS = 10_000;
// Consecutive autosaves of one page share a history entry for this long.
const HISTORY_INTERVAL_MS = 5 * 60_000;
const MAX_MERGE_ATTEMPTS = 3;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 60_000;

export type MergeOutcome =
  { status: "merged" } | { status: "conflict"; conflicts: MergeConflict[] };

export type MergeLatest = (prefer?: MergeSide) => Promise<MergeOutcome>;

export type SaveState = "saved" | "saving" | "failed" | "conflict";

class DrawingSaveConflictError extends Error {
  constructor(message = "Drawing version conflict") {
    super(message);
    this.name = "DrawingSaveConflictError";
  }
}

const isRetryable = (error: unknown): boolean => {
  if (error instanceof DrawingSaveConflictError) return false;
  const status = api.isAxiosError(error) ? error.response?.status : undefined;
  return status === undefined || status === 429 || status >= 500;
};

type PersistenceRefs = {
  hasSceneChangesSinceLoad: MutableRefObject<boolean>;
  currentDrawingVersion: MutableRefObject<number | null>;
  debouncedSave: MutableRefObject<
    | ((
        drawingId: string,
        elements: readonly any[],
        appState: any,
        files?: Record<string, any>,
      ) => void)
    | null
  >;
  excalidrawAPI: MutableRefObject<any>;
  isSyncing: MutableRefObject<boolean>;
  isUnmounting: MutableRefObject<boolean>;
  lastLocalChangeAt: MutableRefObject<number>;
  lastPersistedElements: MutableRefObject<readonly any[]>;
  lastPersistedAppState: MutableRefObject<Record<string, any> | null>;
  lastPersistedFiles: MutableRefObject<Record<string, any>>;
  lastSyncedFiles: MutableRefObject<Record<string, any>>;
  latestAppState: MutableRefObject<any>;
  latestElements: MutableRefObject<readonly any[]>;
  latestFiles: MutableRefObject<any>;
  saveQueue: MutableRefObject<Promise<void>>;
  suspiciousBlankLoad: MutableRefObject<boolean>;
  uploadedRefs: MutableRefObject<UploadedFileRefs>;
};

type UseEditorPersistenceParams = {
  drawingId?: string;
  canEdit: boolean;
  refs: PersistenceRefs;
  drafts: Pick<
    ReturnType<typeof useEditorDrafts>,
    "revision" | "acknowledge" | "capture"
  >;
  /** Merges the server's newer scene into the canvas after a version conflict. */
  mergeLatest?: MutableRefObject<MergeLatest | null>;
  normalizeImageElementStatus: (
    elements?: readonly any[],
    files?: Record<string, any> | null,
  ) => readonly any[];
  resolveSafeSnapshot: (candidateSnapshot?: readonly any[]) => {
    snapshot: readonly any[];
    prevented: boolean;
    staleEmptySnapshot: boolean;
    staleNonRenderableSnapshot: boolean;
  };
};

export const useEditorPersistence = ({
  drawingId: activeDrawingId,
  canEdit,
  refs,
  drafts,
  mergeLatest,
  normalizeImageElementStatus,
  resolveSafeSnapshot,
}: UseEditorPersistenceParams) => {
  const historyRestorePendingRef = useRef(false);
  const conflictRef = useRef(false);
  const resolutionPendingRef = useRef(false);
  const pendingSavesRef = useRef(0);
  const [conflict, setConflict] = useState(false);
  const [conflictElements, setConflictElements] = useState<MergeConflict[]>([]);
  // The server version this page wrote itself, and when it last left the
  // version before it in history.
  const ownVersionRef = useRef<number | null>(null);
  const lastHistoryEntryAtRef = useRef(0);
  const retryTimerRef = useRef<number | undefined>(undefined);
  const [unsaved, setUnsaved] = useState(false);
  const [resolving, setResolving] = useState(false);
  const drawingSessionRef = useRef({ drawingId: activeDrawingId });
  useLayoutEffect(() => {
    if (drawingSessionRef.current.drawingId !== activeDrawingId) {
      drawingSessionRef.current = { drawingId: activeDrawingId };
      historyRestorePendingRef.current = false;
      conflictRef.current = false;
      resolutionPendingRef.current = false;
      setConflict(false);
      setUnsaved(false);
      setResolving(false);
    }
  }, [activeDrawingId]);
  const pendingPreviewSavesRef = useRef(new Set<Promise<void>>());
  const canEditRef = useRef(canEdit);
  useLayoutEffect(() => {
    canEditRef.current = canEdit;
  }, [canEdit]);
  const saveDataRef = useRef<
    | ((
        drawingId: string,
        elements: readonly any[],
        appState: any,
        files?: Record<string, any>,
        attempt?: number,
      ) => Promise<void>)
    | null
  >(null);
  const savePreviewRef = useRef<
    | ((
        drawingId: string,
        elements: readonly any[],
        appState: any,
        files: any,
      ) => Promise<void>)
    | null
  >(null);
  const saveLibraryRef = useRef<((items: any[]) => Promise<void>) | null>(null);
  const [autosaveFailing, setAutosaveFailing] = useState(false);
  const autosaveFailureCountRef = useRef(0);

  const isSavePaused = () =>
    conflictRef.current ||
    resolutionPendingRef.current ||
    refs.currentDrawingVersion.current === null;
  const canSave = useCallback(
    () =>
      canEditRef.current &&
      !historyRestorePendingRef.current &&
      !conflictRef.current &&
      !resolutionPendingRef.current &&
      refs.currentDrawingVersion.current !== null,
    [refs],
  );
  const captureDraft = drafts.capture;
  const markChanged = useCallback(() => {
    refs.hasSceneChangesSinceLoad.current = true;
    refs.lastLocalChangeAt.current = Date.now();
    captureDraft();
    setUnsaved(true);
  }, [captureDraft, refs]);

  saveDataRef.current = async (
    drawingId: string,
    elements: readonly any[],
    appState: any,
    files?: Record<string, any>,
    attempt = 0,
  ) => {
    const session = drawingSessionRef.current;
    const editor = refs.excalidrawAPI.current;
    const isCurrent = () =>
      drawingSessionRef.current === session &&
      (session.drawingId === undefined || session.drawingId === drawingId) &&
      refs.excalidrawAPI.current === editor;
    if (!canEditRef.current || !drawingId || !isCurrent()) return;
    if (isSavePaused())
      throw new DrawingSaveConflictError(
        "Saving is paused. Resolve the conflict or load a drawing version first.",
      );
    const savedRevision = drafts.revision.current;
    try {
      const persistableAppState = getPersistedAppState(
        editor?.getAppState?.() ?? refs.latestAppState.current ?? appState,
      );
      // Sample the live scene when the queued save starts, including tombstones.
      const liveElements = editor?.getSceneElementsIncludingDeleted?.();
      const candidateElements = Array.isArray(liveElements)
        ? liveElements
        : Array.isArray(refs.latestElements.current)
          ? refs.latestElements.current
          : elements;
      const {
        snapshot: safeElements,
        prevented,
        staleEmptySnapshot,
        staleNonRenderableSnapshot,
      } = resolveSafeSnapshot(candidateElements);
      const persistableElements = Array.from(safeElements);
      if (
        refs.suspiciousBlankLoad.current &&
        !hasRenderableElements(persistableElements)
      ) {
        console.warn(
          "[Editor] Blocking non-renderable save due to suspicious blank load",
          { drawingId, elementCount: persistableElements.length },
        );
        return;
      }
      if (staleEmptySnapshot || staleNonRenderableSnapshot) {
        console.warn("[Editor] Skipping stale snapshot save", {
          drawingId,
          candidateElementCount: candidateElements.length,
          fallbackElementCount: persistableElements.length,
          prevented,
          staleEmptySnapshot,
          staleNonRenderableSnapshot,
        });
        return;
      }
      let persistableFiles = {
        ...files,
        ...refs.latestFiles.current,
        ...editor?.getFiles?.(),
      };
      const editorFilesBeforeCompression = persistableFiles;
      const compressedFilesResult =
        await compressExcalidrawFiles(persistableFiles);
      if (!canEditRef.current || !isCurrent()) return;
      if (isSavePaused()) throw new DrawingSaveConflictError();
      if (compressedFilesResult.changed) {
        persistableFiles = compressedFilesResult.files;
        if (
          refs.excalidrawAPI.current &&
          typeof refs.excalidrawAPI.current.addFiles === "function"
        ) {
          refs.isSyncing.current = true;
          try {
            refs.excalidrawAPI.current.addFiles(
              Object.values(persistableFiles),
            );
          } finally {
            refs.isSyncing.current = false;
          }
        }
        refs.latestFiles.current = {
          ...refs.latestFiles.current,
          ...persistableFiles,
        };
        // Excalidraw may retain the original blob when addFiles receives an
        // existing content-derived ID, so compare local changes against
        // the file map that is still in the editor.
        refs.lastSyncedFiles.current = editorFilesBeforeCompression;
      }
      // Swap inline bytes for a ref on any file already uploaded out-of-band so
      // the PUT ships KB, not MB. Files not yet uploaded keep their inline
      // dataURL and the server interns them — no data loss on an upload race.
      const filesToPersist = applyUploadedFileRefs(
        persistableFiles,
        refs.uploadedRefs.current,
      );
      const filesChangedSincePersist =
        Object.keys(
          getFilesDelta(
            refs.lastPersistedFiles.current || {},
            filesToPersist || {},
          ),
        ).length > 0;
      // Excalidraw mutates elements in place. Freeze what is being sent: it is
      // also the base that later merges compare both sides against.
      const normalizedElementsForSave = structuredClone(
        Array.from(
          normalizeImageElementStatus(persistableElements, filesToPersist),
        ),
      );
      const version = refs.currentDrawingVersion.current!;
      const skipSnapshot =
        ownVersionRef.current === version &&
        Date.now() - lastHistoryEntryAtRef.current < HISTORY_INTERVAL_MS;
      const updated = await api.saveDrawingScene(drawingId, {
        elements: normalizedElementsForSave,
        appState: persistableAppState,
        ...(filesChangedSincePersist ? { files: filesToPersist } : {}),
        version,
        ...(skipSnapshot ? { skipSnapshot } : {}),
      });
      if (!canEditRef.current || !isCurrent()) return;
      if (typeof updated.version !== "number")
        throw new Error("Save response has no version");
      refs.currentDrawingVersion.current = updated.version;
      ownVersionRef.current = updated.version;
      if (!skipSnapshot) lastHistoryEntryAtRef.current = Date.now();
      refs.lastPersistedElements.current = normalizedElementsForSave;
      refs.lastPersistedAppState.current = persistableAppState;
      if (filesChangedSincePersist)
        refs.lastPersistedFiles.current = filesToPersist;
      refs.hasSceneChangesSinceLoad.current =
        drafts.revision.current !== savedRevision;
      setUnsaved(refs.hasSceneChangesSinceLoad.current);
      void drafts.acknowledge(savedRevision);
    } catch (caught) {
      let err: unknown = caught;
      if (!isCurrent()) return;
      if (api.isAxiosError(err) && err.response?.status === 409) {
        let outcome: MergeOutcome | undefined;
        try {
          if (attempt < MAX_MERGE_ATTEMPTS && !refs.isUnmounting.current)
            outcome = await mergeLatest?.current?.();
          if (!isCurrent()) return;
          if (outcome?.status !== "merged") {
            enterConflict(outcome?.conflicts);
            err = new DrawingSaveConflictError();
          }
        } catch (mergeError) {
          if (!isCurrent()) return;
          // The latest scene could not be read. Nothing diverged further, so
          // treat it like any other failed save and try again later.
          outcome = undefined;
          err = mergeError;
        }
        if (outcome?.status === "merged") {
          if (!refs.hasSceneChangesSinceLoad.current) return;
          return saveDataRef.current!(
            drawingId,
            elements,
            appState,
            files,
            attempt + 1,
          );
        }
      }
      if (err instanceof DrawingSaveConflictError) {
        throw err;
      }
      setUnsaved(true);
      setAutosaveFailing(true);
      console.error("Failed to save drawing", err);
      if (api.isAxiosError(err) && err.response?.status === 404)
        toast.error("This drawing no longer exists. Changes can't be saved.", {
          id: "drawing-deleted",
        });
      else if (autosaveFailureCountRef.current === 0)
        toast.error("Failed to save changes");
      throw err;
    }
  };

  const enterConflict = (elements: MergeConflict[] = []) => {
    conflictRef.current = true;
    setConflict(true);
    setConflictElements(elements);
    setUnsaved(true);
    debouncedSave.cancel();
    debouncedSavePreview.cancel();
  };

  /** Run scene work between saves, never during one. */
  const runBetweenSaves = useCallback(
    (work: () => Promise<void>): Promise<void> => {
      const session = drawingSessionRef.current;
      pendingSavesRef.current += 1;
      const result = refs.saveQueue.current
        .catch(() => undefined)
        .then(async () => {
          try {
            if (drawingSessionRef.current === session) await work();
          } finally {
            pendingSavesRef.current -= 1;
          }
        });
      refs.saveQueue.current = result;
      return result;
    },
    [refs],
  );

  const enqueueSceneSave = useCallback(
    (
      drawingId: string,
      elements: readonly any[],
      appState: any,
      files?: Record<string, any>,
      options?: { suppressErrors?: boolean },
    ) => {
      // Restore owns the scene until reload (or failure). Existing saves may
      // drain, but late file timers must not enqueue another save.
      if (historyRestorePendingRef.current) return Promise.resolve();
      const suppressErrors = options?.suppressErrors ?? true;
      const session = drawingSessionRef.current;
      pendingSavesRef.current += 1;
      refs.saveQueue.current = refs.saveQueue.current
        .catch(() => undefined)
        .then(async () => {
          if (!saveDataRef.current || drawingSessionRef.current !== session) {
            pendingSavesRef.current -= 1;
            return;
          }
          try {
            await saveDataRef.current(drawingId, elements, appState, files);
            // A version saved on purpose stays available in history.
            if (!suppressErrors) ownVersionRef.current = null;
            window.clearTimeout(retryTimerRef.current);
            // A successful save (autosave or explicit) clears the indicator.
            if (
              drawingSessionRef.current === session &&
              autosaveFailureCountRef.current !== 0
            ) {
              autosaveFailureCountRef.current = 0;
              setAutosaveFailing(false);
            }
          } catch (err) {
            if (suppressErrors) {
              // Best-effort autosave: after repeated failures raise a
              // persistent unsaved-changes indicator instead of silently
              // dropping every error.
              if (drawingSessionRef.current !== session) return;
              autosaveFailureCountRef.current += 1;
              if (autosaveFailureCountRef.current >= 2) {
                setAutosaveFailing(true);
              }
              if (isRetryable(err) && !refs.isUnmounting.current) {
                window.clearTimeout(retryTimerRef.current);
                retryTimerRef.current = window.setTimeout(
                  () =>
                    refs.debouncedSave.current?.(
                      drawingId,
                      elements,
                      appState,
                      files,
                    ),
                  Math.min(
                    RETRY_MAX_MS,
                    RETRY_BASE_MS * 2 ** (autosaveFailureCountRef.current - 1),
                  ),
                );
              }
              return;
            }
            throw err;
          } finally {
            pendingSavesRef.current -= 1;
          }
        });
      return refs.saveQueue.current;
    },
    [refs],
  );

  const savePreview = async (
    drawingId: string,
    elements: readonly any[],
    appState: any,
    files: any,
  ) => {
    if (!canSave() || !drawingId) return;
    const session = drawingSessionRef.current;
    if (session.drawingId !== undefined && session.drawingId !== drawingId)
      return;
    try {
      const snapshotFromArgs = Array.isArray(elements) ? elements : [];
      const snapshotFromRef = refs.latestElements.current ?? [];
      const candidateSnapshot =
        hasRenderableElements(snapshotFromArgs) ||
        !hasRenderableElements(snapshotFromRef)
          ? snapshotFromArgs
          : snapshotFromRef;
      const {
        snapshot: currentSnapshot,
        prevented: preventedPreviewOverwrite,
      } = resolveSafeSnapshot(candidateSnapshot);
      const currentFiles = refs.latestFiles.current ?? files;
      const normalizedSnapshot = normalizeImageElementStatus(
        currentSnapshot,
        currentFiles,
      );
      if (
        refs.suspiciousBlankLoad.current &&
        !hasRenderableElements(currentSnapshot)
      ) {
        return;
      }
      if (preventedPreviewOverwrite) {
        console.warn("[Editor] Prevented stale snapshot preview overwrite", {
          drawingId,
          fallbackElementCount: currentSnapshot.length,
        });
      }
      const background = appState.viewBackgroundColor;
      const svg = await exportScene({
        type: "svg",
        data: { elements: normalizedSnapshot, files: currentFiles },
        config: {
          canvasBackgroundColor: isDefaultPreviewBackground(background)
            ? false
            : background || "#ffffff",
        },
      });
      if (
        !canEditRef.current ||
        historyRestorePendingRef.current ||
        isSavePaused() ||
        drawingSessionRef.current !== session
      )
        return;
      await api.updateDrawing(drawingId, { preview: svg.outerHTML });
    } catch (err) {
      console.error("Failed to save preview", err);
    }
  };

  savePreviewRef.current = (...args) => {
    const pendingSave = savePreview(...args);
    pendingPreviewSavesRef.current.add(pendingSave);
    void pendingSave.finally(() =>
      pendingPreviewSavesRef.current.delete(pendingSave),
    );
    return pendingSave;
  };

  saveLibraryRef.current = async (items: any[]) => {
    try {
      await saveLibrary(items);
    } catch (err) {
      console.error("Failed to save library", err);
      toast.error("Failed to save library");
    }
  };

  const debouncedSave = useMemo(
    () =>
      debounce(
        (drawingId, elements, appState, files) => {
          enqueueSceneSave(drawingId, elements, appState, files);
        },
        AUTOSAVE_IDLE_MS,
        { maxWait: AUTOSAVE_MAX_WAIT_MS },
      ),
    [enqueueSceneSave],
  );
  refs.debouncedSave.current = debouncedSave;

  const debouncedSavePreview = useMemo(
    () =>
      debounce((drawingId: string) => {
        if (!savePreviewRef.current || !drawingId) return;
        if (refs.isUnmounting.current || refs.isSyncing.current) return;
        const expectedChangeAt = refs.lastLocalChangeAt.current;
        const run = () => {
          if (!savePreviewRef.current) return;
          if (refs.isUnmounting.current || refs.isSyncing.current) return;
          if (refs.lastLocalChangeAt.current !== expectedChangeAt) return;
          const appState = refs.latestAppState.current;
          if (!appState) return;
          void savePreviewRef.current(
            drawingId,
            refs.latestElements.current,
            appState,
            refs.latestFiles.current || {},
          );
        };
        const w = window as any;
        if (typeof w.requestIdleCallback === "function") {
          w.requestIdleCallback(run, { timeout: 2000 });
        } else {
          setTimeout(run, 0);
        }
      }, 30_000),
    [refs],
  );

  const debouncedSaveLibrary = useMemo(
    () =>
      debounce((items: any[]) => {
        if (saveLibraryRef.current) saveLibraryRef.current(items);
      }, 1000),
    [],
  );

  useEffect(() => {
    // Leaving the tab is when other pages and tools get to change the drawing.
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") debouncedSave.flush();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () =>
      document.removeEventListener("visibilitychange", flushWhenHidden);
  }, [debouncedSave]);

  useEffect(() => {
    return () => {
      window.clearTimeout(retryTimerRef.current);
      // Flush pending scene/library saves on unmount so a fast navigation
      // away doesn't drop the user's last debounced edits. The preview is a
      // regenerable thumbnail, so it is safe to cancel.
      debouncedSave.flush();
      debouncedSaveLibrary.flush();
      debouncedSavePreview.cancel();
    };
  }, [debouncedSave, debouncedSaveLibrary, debouncedSavePreview]);

  const runHistoryRestore = useCallback(
    async (drawingId: string, restore: () => Promise<unknown>) => {
      if (historyRestorePendingRef.current) return;
      if (!canSave()) throw new DrawingSaveConflictError();
      // Back up the live scene before restoring; a stale debounce cannot replace it.
      debouncedSave.cancel();
      const editor = refs.excalidrawAPI.current;
      if (!editor) throw new Error("Drawing is still loading");
      const finalLiveSave = enqueueSceneSave(
        drawingId,
        editor.getSceneElementsIncludingDeleted(),
        editor.getAppState(),
        editor.getFiles() || {},
        { suppressErrors: false },
      );
      historyRestorePendingRef.current = true;
      debouncedSavePreview.cancel();
      try {
        await finalLiveSave;
        await Promise.all(pendingPreviewSavesRef.current);
        await restore();
        // Keep writes blocked through reload, including pagehide/unmount flushes.
      } catch (error) {
        historyRestorePendingRef.current = false;
        throw error;
      }
    },
    [canSave, debouncedSave, debouncedSavePreview, enqueueSceneSave, refs],
  );

  const saveState: SaveState = conflict
    ? "conflict"
    : autosaveFailing
      ? "failed"
      : unsaved
        ? "saving"
        : "saved";

  return {
    saveState,
    unsaved,
    conflict,
    conflictElements,
    conflictRef,
    resolutionPendingRef,
    pendingSavesRef,
    resolving,
    canSave,
    markChanged,
    enterConflict,
    leaveConflict: () => {
      conflictRef.current = false;
      setConflict(false);
      setConflictElements([]);
    },
    markSaved: () => {
      refs.hasSceneChangesSinceLoad.current = false;
      setUnsaved(false);
      setAutosaveFailing(false);
      autosaveFailureCountRef.current = 0;
    },
    runBetweenSaves,
    setResolutionPending: (pending: boolean) => {
      resolutionPendingRef.current = pending;
      setResolving(pending);
      if (pending) {
        debouncedSave.cancel();
        debouncedSavePreview.cancel();
      }
    },
    resetSaveState: () => {
      conflictRef.current = false;
      refs.hasSceneChangesSinceLoad.current = false;
      setConflict(false);
      setConflictElements([]);
      setUnsaved(false);
      setAutosaveFailing(false);
      autosaveFailureCountRef.current = 0;
    },
    historyRestorePendingRef,
    runHistoryRestore,
    debouncedSave,
    debouncedSaveLibrary,
    debouncedSavePreview,
    enqueueSceneSave,
    saveDataRef,
    savePreviewRef,
  };
};
