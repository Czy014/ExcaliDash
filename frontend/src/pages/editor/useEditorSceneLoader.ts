import { useCallback, useEffect, useRef } from "react";
import type { MutableRefObject } from "react";
import { toast } from "sonner";
import * as api from "../../api";
import { rehydrateFilesProgressive } from "../../utils/rehydrateFiles";
import { canonicalElements } from "./canonicalElements";
import { loadLibrary } from "./librarySync";
import {
  getPersistedAppState,
  getStoredFileRefs,
  hasRenderableElements,
} from "./shared";
import type { UploadedFileRefs } from "./shared";

type AccessLevel = "none" | "owner";

const MISSING_IMAGES_TOAST = "missing-images";

type SceneLoaderParams = {
  id: string | undefined;
  refs: {
    elementVersionMap: MutableRefObject<Map<string, any>>;
    saveQueue: MutableRefObject<Promise<void>>;
    latestElements: MutableRefObject<readonly any[]>;
    initialSceneElements: MutableRefObject<readonly any[]>;
    latestFiles: MutableRefObject<any>;
    isSyncing: MutableRefObject<boolean>;
    lastSyncedFiles: MutableRefObject<Record<string, any>>;
    lastSyncedElementOrderSig: MutableRefObject<string>;
    lastPersistedFiles: MutableRefObject<Record<string, any>>;
    currentDrawingVersion: MutableRefObject<number | null>;
    lastPersistedElements: MutableRefObject<readonly any[]>;
    lastPersistedAppState: MutableRefObject<Record<string, any> | null>;
    suspiciousBlankLoad: MutableRefObject<boolean>;
    hasSceneChangesSinceLoad: MutableRefObject<boolean>;
    excalidrawAPI: MutableRefObject<any>;
    latestAppState: MutableRefObject<any>;
    uploadedRefs: MutableRefObject<UploadedFileRefs>;
    isBootstrappingScene: MutableRefObject<boolean>;
    hasHydratedInitialScene: MutableRefObject<boolean>;
  };
  setAccessLevel: (accessLevel: AccessLevel) => void;
  setDrawingName: (name: string) => void;
  setInitialData: (data: any) => void;
  setIsReady: (ready: boolean) => void;
  setIsSceneLoading: (loading: boolean) => void;
  setLoadError: (error: string | null) => void;
  recordElementVersion: (element: any) => void;
  computeElementOrderSig: (elements: readonly any[]) => string;
  normalizeImageElementStatus: (
    elements?: readonly any[],
    files?: Record<string, any> | null,
  ) => readonly any[];
};

const buildEmptyScene = () => ({
  elements: [],
  appState: {
    viewBackgroundColor: "#ffffff",
    gridSize: null,
    collaborators: new Map(),
  },
  files: {},
  scrollToContent: true,
});

export type SceneLoaderRefs = SceneLoaderParams["refs"];

export const useEditorSceneLoader = ({
  id,
  refs,
  setAccessLevel,
  setDrawingName,
  setInitialData,
  setIsReady,
  setIsSceneLoading,
  setLoadError,
  recordElementVersion,
  computeElementOrderSig,
  normalizeImageElementStatus,
}: SceneLoaderParams) => {
  const fileLoadGeneration = useRef(0);
  const invalidateFileLoads = useCallback(() => {
    fileLoadGeneration.current += 1;
    toast.dismiss(MISSING_IMAGES_TOAST);
  }, []);
  const resetRefs = useCallback(() => {
    refs.isBootstrappingScene.current = true;
    refs.hasHydratedInitialScene.current = false;
    refs.elementVersionMap.current.clear();
    refs.saveQueue.current = Promise.resolve();
    refs.latestElements.current = [];
    refs.initialSceneElements.current = [];
    refs.latestFiles.current = {};
    refs.lastSyncedFiles.current = {};
    refs.lastSyncedElementOrderSig.current = "";
    refs.lastPersistedFiles.current = {};
    refs.currentDrawingVersion.current = null;
    refs.lastPersistedElements.current = [];
    refs.lastPersistedAppState.current = null;
    refs.suspiciousBlankLoad.current = false;
    refs.hasSceneChangesSinceLoad.current = false;
    refs.excalidrawAPI.current = null;
  }, [refs]);

  /**
   * Stream referenced files into the canvas as they land, and offer another
   * attempt for the ones that are used but could not be loaded.
   */
  const loadImages = useCallback(
    async (files: Record<string, any>): Promise<void> => {
      const generation = fileLoadGeneration.current;
      const isStale = () => fileLoadGeneration.current !== generation;
      // Files that arrive before the Excalidraw API is registered wait here
      // and flush once it appears.
      const pendingCanvasFiles: Record<string, any>[] = [];
      let flushScheduled = false;
      const scheduleFlush = () => {
        if (flushScheduled) return;
        flushScheduled = true;
        setTimeout(() => {
          flushScheduled = false;
          if (isStale() || pendingCanvasFiles.length === 0) return;
          if (pushToCanvas(pendingCanvasFiles)) pendingCanvasFiles.length = 0;
          else scheduleFlush();
        }, 50);
      };
      // `isSyncing` wraps the addFiles push so it doesn't trigger the local
      // save loop.
      const pushToCanvas = (batch: Record<string, any>[]): boolean => {
        const editor = refs.excalidrawAPI.current;
        if (typeof editor?.addFiles !== "function") return false;
        refs.isSyncing.current = true;
        try {
          editor.addFiles(batch);
        } finally {
          refs.isSyncing.current = false;
        }
        return true;
      };
      const failed = await rehydrateFilesProgressive(
        files,
        (fileId, file) => {
          // Written to all three in one step, so the inlined bytes are never
          // diffed by getFilesDelta as a changed file and saved again. This
          // mirrors compressedFilesResult in useEditorPersistence.
          for (const known of [
            refs.latestFiles,
            refs.lastSyncedFiles,
            refs.lastPersistedFiles,
          ])
            known.current = { ...known.current, [fileId]: file };
          if (!pushToCanvas([file])) {
            pendingCanvasFiles.push(file);
            scheduleFlush();
          }
        },
        isStale,
      );
      if (failed.length === 0 || isStale()) return;

      const findMissing = () => {
        const known = refs.latestFiles.current ?? {};
        return Object.fromEntries(
          refs.latestElements.current
            .filter(({ isDeleted, fileId }) => !isDeleted && known[fileId])
            .map(({ fileId }) => [fileId, known[fileId]])
            .filter(([, file]) => !file.dataURL?.startsWith("data:")),
        );
      };
      const count = Object.keys(findMissing()).length;
      if (count === 0) return;
      toast.error(
        `${count} ${count === 1 ? "image" : "images"} could not be loaded`,
        {
          id: MISSING_IMAGES_TOAST,
          duration: Infinity,
          closeButton: true,
          action: {
            label: "Retry",
            onClick: () => void loadImagesRef.current(findMissing()),
          },
        },
      );
    },
    [refs],
  );
  const loadImagesRef = useRef(loadImages);

  useEffect(() => {
    // A slow, stale load must never write its result into the persistence refs
    // after the user has navigated to a different drawing — that is how one
    // drawing's data used to leak into another. The cleanup flips this flag and
    // every post-await step bails on it.
    let cancelled = false;
    invalidateFileLoads();
    resetRefs();
    setIsReady(false);
    setIsSceneLoading(true);
    setLoadError(null);
    setInitialData(null);

    const loadData = async () => {
      if (!id) {
        if (cancelled) return;
        setInitialData(buildEmptyScene());
        setIsSceneLoading(false);
        return;
      }
      try {
        const [data, libraryItems] = await Promise.all([
          api.getDrawing(id),
          loadLibrary(),
        ]);
        if (cancelled) return;
        setDrawingName(data.name);
        setAccessLevel("owner");
        const rawElements = data.elements || [];
        // Paint first, stream images in. In S3 (or db-ref) mode the loaded
        // files carry `/api/files/...` (or public S3) references rather than
        // inline data: URLs. We no longer await re-inlining before the first
        // paint — the scene renders immediately with whatever is inline and the
        // referenced files stream into the canvas as each fetch lands. Inline
        // image elements are flipped to `saved` so they render at once; ref-only
        // elements stay non-saved and show Excalidraw's own loading state until
        // their bytes arrive.
        const files: Record<string, any> = data.files || {};
        const elements = normalizeImageElementStatus(
          canonicalElements(rawElements),
          files,
        );
        const hasPreview =
          typeof data.preview === "string" && data.preview.trim().length > 0;
        const loadedRenderable = hasRenderableElements(elements);
        refs.suspiciousBlankLoad.current = !loadedRenderable && hasPreview;
        refs.hasSceneChangesSinceLoad.current = false;
        refs.latestElements.current = elements;
        refs.initialSceneElements.current = elements;
        refs.latestFiles.current = files;
        refs.uploadedRefs.current = getStoredFileRefs(id, files);
        refs.lastSyncedFiles.current = files;
        refs.lastPersistedFiles.current = files;
        refs.currentDrawingVersion.current =
          typeof data.version === "number" ? data.version : null;
        refs.lastPersistedElements.current = structuredClone(elements);
        elements.forEach((element: any) => recordElementVersion(element));
        refs.lastSyncedElementOrderSig.current =
          computeElementOrderSig(elements);
        const persistedAppState = getPersistedAppState(data.appState || {});
        refs.lastPersistedAppState.current = persistedAppState;
        const hydratedAppState = {
          ...persistedAppState,
          collaborators: new Map(),
        };
        refs.latestAppState.current = hydratedAppState;
        setInitialData({
          elements,
          appState: hydratedAppState,
          // addFiles ignores existing IDs, so reserve referenced files for the
          // progressive loader that supplies their actual bytes.
          files: Object.fromEntries(
            Object.entries(files).filter(
              ([, file]) =>
                typeof file?.dataURL === "string" &&
                file.dataURL.startsWith("data:"),
            ),
          ),
          scrollToContent: true,
          libraryItems,
        });

        void loadImages(files);
      } catch (err) {
        if (cancelled) return;
        console.error("Failed to load drawing", err);
        let message = "Failed to load drawing";
        if (api.isAxiosError(err)) {
          const responseMessage =
            typeof err.response?.data?.message === "string"
              ? err.response.data.message
              : null;
          if (responseMessage) {
            message = responseMessage;
          } else if (err.response?.status === 403) {
            message = "You do not have access to this drawing";
          } else if (err.response?.status === 404) {
            message = "Drawing not found";
          }
        }
        toast.error(message);
        refs.latestElements.current = [];
        refs.initialSceneElements.current = [];
        refs.latestFiles.current = {};
        refs.lastSyncedFiles.current = {};
        refs.lastSyncedElementOrderSig.current = "";
        refs.lastPersistedFiles.current = {};
        refs.currentDrawingVersion.current = null;
        refs.lastPersistedElements.current = [];
        refs.lastPersistedAppState.current = null;
        refs.suspiciousBlankLoad.current = false;
        refs.hasSceneChangesSinceLoad.current = false;
        setLoadError(message);
        setInitialData(null);
      } finally {
        if (!cancelled) setIsSceneLoading(false);
      }
    };

    loadData();
    return () => {
      cancelled = true;
      invalidateFileLoads();
    };
  }, [
    id,
    normalizeImageElementStatus,
    recordElementVersion,
    computeElementOrderSig,
    refs,
    resetRefs,
    invalidateFileLoads,
    loadImages,
    setAccessLevel,
    setDrawingName,
    setInitialData,
    setIsReady,
    setIsSceneLoading,
    setLoadError,
  ]);
  return { invalidateFileLoads, loadImages };
};
