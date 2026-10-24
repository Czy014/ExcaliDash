import { useCallback, useEffect } from "react";
import type { FormEvent, MutableRefObject } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import * as api from "../../api";
import { exportFromEditor } from "../../utils/exportUtils";
import {
  applyUploadedFileRefs,
  getPersistedAppState,
  hasRenderableElements,
} from "./shared";
import type { UploadedFileRefs } from "./shared";
import { saveDrawingKeepalive } from "./keepaliveSave";

// Leaves room for app state and file references under the 64 KiB limit.
const KEEPALIVE_SAFE_BYTES = 48 * 1024;

type EditorCommandRefs = {
  canSave: () => boolean;
  historyRestorePending: MutableRefObject<boolean>;
  currentDrawingVersion: MutableRefObject<number | null>;
  excalidrawAPI: MutableRefObject<any>;
  hasSceneChangesSinceLoad: MutableRefObject<boolean>;
  latestFiles: MutableRefObject<any>;
  saveData: MutableRefObject<
    | ((
        drawingId: string,
        elements: readonly any[],
        appState: any,
        files?: Record<string, any>,
      ) => Promise<void>)
    | null
  >;
  savePreview: MutableRefObject<
    | ((
        drawingId: string,
        elements: readonly any[],
        appState: any,
        files: any,
      ) => Promise<void>)
    | null
  >;
  suspiciousBlankLoad: MutableRefObject<boolean>;
  uploadedRefs: MutableRefObject<UploadedFileRefs>;
};

type UseEditorCommandsParams = {
  autoHideEnabled: boolean;
  canEdit: boolean;
  debouncedSaveLibrary: (items: any[]) => void;
  drawingId: string | undefined;
  drawingName: string;
  isSavingOnLeave: boolean;
  newName: string;
  refs: EditorCommandRefs;
  resolveSafeSnapshot: (candidateSnapshot?: readonly any[]) => {
    snapshot: readonly any[];
    prevented: boolean;
    staleEmptySnapshot: boolean;
    staleNonRenderableSnapshot: boolean;
  };
  enqueueSceneSave: (
    drawingId: string,
    elements: readonly any[],
    appState: any,
    files?: Record<string, any>,
    options?: { suppressErrors?: boolean },
  ) => Promise<void>;
  libraryPath: string;
  setAutoHideEnabled: (enabled: boolean) => void;
  setDrawingName: (name: string) => void;
  setIsHeaderVisible: (visible: boolean) => void;
  setIsRenaming: (isRenaming: boolean) => void;
  setIsSavingOnLeave: (isSaving: boolean) => void;
  setNewName: (name: string) => void;
};

export const useEditorCommands = ({
  autoHideEnabled,
  canEdit,
  debouncedSaveLibrary,
  drawingId,
  drawingName,
  enqueueSceneSave,
  isSavingOnLeave,
  libraryPath,
  newName,
  refs,
  resolveSafeSnapshot,
  setAutoHideEnabled,
  setDrawingName,
  setIsHeaderVisible,
  setIsRenaming,
  setIsSavingOnLeave,
  setNewName,
}: UseEditorCommandsParams) => {
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (!canEdit || !refs.canSave()) return;
        if (!(
          refs.excalidrawAPI.current &&
          refs.saveData.current &&
          refs.savePreview.current
        )) {
          return;
        }
        if (!drawingId) return;
        const elements =
          refs.excalidrawAPI.current.getSceneElementsIncludingDeleted();
        const { snapshot: safeElements } = resolveSafeSnapshot(elements);
        const appState = refs.excalidrawAPI.current.getAppState();
        const files = refs.excalidrawAPI.current.getFiles() || {};
        refs.latestFiles.current = files;
        try {
          await enqueueSceneSave(drawingId, safeElements, appState, files, {
            suppressErrors: false,
          });
          refs.savePreview.current(drawingId, safeElements, appState, files);
          if (!refs.hasSceneChangesSinceLoad.current)
            toast.success("Saved changes to server");
        } catch (err) {
          console.error("Failed to save on Ctrl+S", err);
          // enqueueSceneSave surfaces its own conflict/error toast; avoid a
          // false "Saved" confirmation when the save actually failed.
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canEdit, drawingId, enqueueSceneSave, refs, resolveSafeSnapshot]);

  useEffect(() => {
    // Flush the latest scene when the tab is being hidden/closed. Debounced
    // autosave may have pending edits that would otherwise be lost; a
    // keepalive PUT survives the unload where the normal save pipeline can't.
    const handlePageHide = () => {
      if (!canEdit || !drawingId || !refs.canSave()) return;
      const editor = refs.excalidrawAPI.current;
      if (!editor) return;
      if (!refs.hasSceneChangesSinceLoad.current) return;
      const elements = editor.getSceneElementsIncludingDeleted();
      const { snapshot: safeElements } = resolveSafeSnapshot(elements);
      if (
        refs.suspiciousBlankLoad.current &&
        !hasRenderableElements(safeElements)
      ) {
        return;
      }
      const appState = editor.getAppState();
      const files = editor.getFiles() || {};
      saveDrawingKeepalive(drawingId, {
        elements: Array.from(safeElements),
        appState: getPersistedAppState(appState),
        // Same slimmed shape as the debounced save: uploaded images ship as a
        // ref, un-uploaded ones stay inline (server interns them on receipt).
        files: applyUploadedFileRefs(files, refs.uploadedRefs.current),
        version: refs.currentDrawingVersion.current!,
      });
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [canEdit, drawingId, refs, resolveSafeSnapshot]);

  useEffect(() => {
    // Browsers cap keepalive bodies at 64 KiB, so closing the page cannot save
    // a larger scene. Start a normal save and let the browser ask to wait.
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!canEdit || !drawingId || !refs.hasSceneChangesSinceLoad.current)
        return;
      const editor = refs.excalidrawAPI.current;
      if (!editor) return;
      const elements = editor.getSceneElementsIncludingDeleted();
      if (
        refs.canSave() &&
        new Blob([JSON.stringify(elements)]).size < KEEPALIVE_SAFE_BYTES
      )
        return;
      event.preventDefault();
      if (refs.canSave())
        void enqueueSceneSave(
          drawingId,
          elements,
          editor.getAppState(),
          editor.getFiles() || {},
        );
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [canEdit, drawingId, enqueueSceneSave, refs]);

  const handleRenameSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!canEdit || !drawingId || refs.historyRestorePending.current) return;
      const trimmed = newName.trim();
      // Empty or unchanged name: just close the editor, save nothing.
      if (!trimmed || trimmed === drawingName) {
        setIsRenaming(false);
        return;
      }
      const previousName = drawingName;
      // Optimistically show the trimmed name, but revert if the save fails so
      // the header never diverges from what is actually persisted.
      setDrawingName(trimmed);
      setNewName(trimmed);
      setIsRenaming(false);
      try {
        await api.updateDrawing(drawingId, { name: trimmed });
      } catch (err) {
        console.error("Failed to rename", err);
        setDrawingName(previousName);
        toast.error("Failed to rename drawing");
      }
    },
    [
      canEdit,
      drawingId,
      drawingName,
      newName,
      refs,
      setDrawingName,
      setIsRenaming,
      setNewName,
    ],
  );

  const handleLibraryChange = useCallback(
    (items: readonly any[]) => {
      if (!canEdit) return;
      debouncedSaveLibrary([...items]);
    },
    [canEdit, debouncedSaveLibrary],
  );

  const handleBackClick = useCallback(async () => {
    if (isSavingOnLeave || refs.historyRestorePending.current) return;
    if (canEdit && refs.hasSceneChangesSinceLoad.current && !refs.canSave()) {
      toast.error(
        "Changes are unsaved. Resolve the conflict or export a local copy before leaving.",
      );
      return;
    }
    setIsSavingOnLeave(true);
    let shouldNavigate = false;
    try {
      if (!(
        refs.excalidrawAPI.current &&
        refs.saveData.current &&
        refs.savePreview.current
      )) {
        shouldNavigate = true;
      } else if (!canEdit || !refs.hasSceneChangesSinceLoad.current) {
        shouldNavigate = true;
      } else if (!drawingId) {
        shouldNavigate = true;
      } else {
        const elements =
          refs.excalidrawAPI.current.getSceneElementsIncludingDeleted();
        const { snapshot: safeElements } = resolveSafeSnapshot(elements);
        const appState = refs.excalidrawAPI.current.getAppState();
        const files = refs.excalidrawAPI.current.getFiles() || {};
        refs.latestFiles.current = files;
        if (
          refs.suspiciousBlankLoad.current &&
          !hasRenderableElements(safeElements)
        ) {
          toast.warning(
            "Blank scene detected on load. Skipping save to protect existing data.",
          );
          shouldNavigate = true;
        } else {
          await enqueueSceneSave(drawingId, safeElements, appState, files, {
            suppressErrors: false,
          });
          if (refs.hasSceneChangesSinceLoad.current)
            throw new Error("New edits are still unsaved");
          await refs.savePreview.current(
            drawingId,
            safeElements,
            appState,
            files,
          );
          shouldNavigate = true;
        }
      }
    } catch (err) {
      if (api.isAxiosError(err) && err.response?.status === 404) {
        // The drawing was deleted while open (another tab, a collaborator or
        // the API). A retry can never succeed, so do not keep the user here;
        // the save path has already said the changes could not be saved.
        shouldNavigate = true;
      } else {
        console.error("Failed to save on back navigation", err);
        toast.error("Failed to save changes. Please retry before leaving.");
      }
    } finally {
      setIsSavingOnLeave(false);
    }
    if (shouldNavigate) navigate(libraryPath);
  }, [
    canEdit,
    drawingId,
    enqueueSceneSave,
    isSavingOnLeave,
    libraryPath,
    navigate,
    refs,
    resolveSafeSnapshot,
    setIsSavingOnLeave,
  ]);

  const handleExportClick = useCallback(async () => {
    if (!refs.excalidrawAPI.current || !drawingId) return;
    const elements =
      refs.excalidrawAPI.current.getSceneElementsIncludingDeleted();
    const appState = refs.excalidrawAPI.current.getAppState();
    const files = refs.excalidrawAPI.current.getFiles() || {};
    try {
      await exportFromEditor(drawingId, drawingName, elements, appState, files);
      toast.success("Drawing exported");
    } catch (error) {
      console.error("Failed to export drawing", error);
      toast.error("Failed to bundle drawing images. Please try again.");
    }
  }, [drawingId, drawingName, refs]);

  const handleToggleAutoHide = useCallback(() => {
    setAutoHideEnabled(!autoHideEnabled);
    setIsHeaderVisible(true);
  }, [autoHideEnabled, setAutoHideEnabled, setIsHeaderVisible]);

  const handleRenameStart = useCallback(() => {
    if (!canEdit) return;
    setNewName(drawingName);
    setIsRenaming(true);
  }, [canEdit, drawingName, setIsRenaming, setNewName]);

  return {
    handleBackClick,
    handleExportClick,
    handleLibraryChange,
    handleRenameStart,
    handleRenameSubmit,
    handleToggleAutoHide,
  };
};
