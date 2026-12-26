import * as api from "../api";
import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useTheme } from "../context/ThemeContext";
import { useLibraryPath } from "../utils/libraryPath";
import { usePreference } from "../context/PreferencesContext";
import { useEditorChrome } from "./editor/useEditorChrome";
import { useEditorAutoHide } from "./editor/useEditorAutoHide";
import { EditorDialogs } from "./editor/EditorDialogs";
import { EditorView } from "./editor/EditorView";
import { useLibraryImportFromUrl } from "./editor/useLibraryImportFromUrl";
import { useEditorSnapshotGuards } from "./editor/useEditorSnapshotGuards";
import { useEditorSceneLoader } from "./editor/useEditorSceneLoader";
import { useEditorPersistence } from "./editor/useEditorPersistence";
import { useEditorCanvasHandlers } from "./editor/useEditorCanvasHandlers";
import { useEditorCommands } from "./editor/useEditorCommands";
import { useEditorElementTracking } from "./editor/useEditorElementTracking";
import { useEditorLocalChanges } from "./editor/useEditorLocalChanges";
import { useEditorDrafts } from "./editor/useEditorDrafts";
import { useEditorRecovery } from "./editor/useEditorRecovery";
import { useEditorSync } from "./editor/useEditorSync";
import type { MergeLatest } from "./editor/useEditorPersistence";
import { PersonalEditingNotice } from "./editor/PersonalEditingNotice";
import { useEditorFileUploads } from "./editor/useEditorFileUploads";
import { useEditorSceneApi } from "./editor/useEditorSceneApi";
import { useEditorGridStep } from "./editor/useEditorGridStep";
import { useKeyboardLayoutFix } from "./editor/useKeyboardLayoutFix";
import { DEFAULT_GRID_STEP } from "../components/GridStepSelector";

export const Editor: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  // Keep a departing drawing's queue and refs alive for its unmount flush,
  // while the next drawing starts with its own scene, version and permissions.
  return <ExcalidrawEditor key={id} />;
};

const ExcalidrawEditor: React.FC = () => {
  useKeyboardLayoutFix();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const libraryPath = useLibraryPath();
  const { theme, toggleTheme } = useTheme();
  const [accessLevel, setAccessLevel] = useState<"none" | "owner">("none");
  const canEdit = accessLevel === "owner";
  const [drawingName, setDrawingName] = useState("Drawing Editor");
  const [isRenaming, setIsRenaming] = useState(false);
  const [newName, setNewName] = useState("");
  const [initialData, setInitialData] = useState<any>(null);
  const [isSceneLoading, setIsSceneLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSavingOnLeave, setIsSavingOnLeave] = useState(false);
  const [editorAutoHide] = usePreference("editorAutoHide", false);
  const { autoHideEnabled, setAutoHideEnabled } = useEditorAutoHide(
    id,
    editorAutoHide,
  );
  const [gridStep, setGridStep] = usePreference("gridStep", DEFAULT_GRID_STEP);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  const [historyPreview, setHistoryPreview] =
    useState<api.DrawingSnapshotFull | null>(null);
  const { isHeaderVisible, setIsHeaderVisible } = useEditorChrome({
    drawingName,
    autoHideEnabled,
    isRenaming,
  });
  const [isReady, setIsReady] = useState(false);
  const {
    computeElementOrderSig,
    elementVersionMap,
    hasElementChanged,
    recordElementVersion,
  } = useEditorElementTracking();
  const isBootstrappingScene = useRef(true);
  const hasHydratedInitialScene = useRef(false);
  const isUnmounting = useRef(false);
  const isSyncing = useRef(false);
  const latestElementsRef = useRef<readonly any[]>([]);
  const initialSceneElementsRef = useRef<readonly any[]>([]);
  const latestFilesRef = useRef<any>(null);
  const lastSyncedFilesRef = useRef<Record<string, any>>({});
  const lastSyncedElementOrderSigRef = useRef<string>("");
  const lastPersistedFilesRef = useRef<Record<string, any>>({});
  // fileId -> stored ref URL for images uploaded via the per-file endpoint.
  const uploadedFileRefsRef = useRef<Record<string, string>>({});
  const latestAppStateRef = useRef<any>(null);
  const debouncedSaveRef = useRef<
    | ((
        drawingId: string,
        elements: readonly any[],
        appState: any,
        files?: Record<string, any>,
      ) => void)
    | null
  >(null);
  const currentDrawingVersionRef = useRef<number | null>(null);
  const lastPersistedElementsRef = useRef<readonly any[]>([]);
  const lastPersistedAppStateRef = useRef<Record<string, any> | null>(null);
  const mergeLatestRef = useRef<MergeLatest | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const suspiciousBlankLoadRef = useRef(false);
  const hasSceneChangesSinceLoadRef = useRef(false);
  const lastLocalChangeAtRef = useRef<number>(0);
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const excalidrawAPI = useRef<any>(null);
  const { resolveSafeSnapshot, normalizeImageElementStatus } =
    useEditorSnapshotGuards({
      lastPersistedElementsRef,
      initialSceneElementsRef,
      latestElementsRef,
    });
  useEffect(() => {
    isUnmounting.current = false;
    return () => {
      isUnmounting.current = true;
    };
  }, []);
  const { scanNow: scanFileUploads } = useEditorFileUploads({
    canEdit,
    drawingId: id,
    isReady,
    excalidrawAPI,
    isSyncing,
    latestFiles: latestFilesRef,
    uploadedRefs: uploadedFileRefsRef,
  });
  useLibraryImportFromUrl({ excalidrawAPIRef: excalidrawAPI, isReady });
  useEditorGridStep({ excalidrawAPI, isReady, gridStep });
  const persistenceRefs = React.useMemo(
    () => ({
      currentDrawingVersion: currentDrawingVersionRef,
      hasSceneChangesSinceLoad: hasSceneChangesSinceLoadRef,
      debouncedSave: debouncedSaveRef,
      excalidrawAPI,
      isSyncing,
      isUnmounting,
      lastLocalChangeAt: lastLocalChangeAtRef,
      lastPersistedElements: lastPersistedElementsRef,
      lastPersistedAppState: lastPersistedAppStateRef,
      lastPersistedFiles: lastPersistedFilesRef,
      lastSyncedFiles: lastSyncedFilesRef,
      latestAppState: latestAppStateRef,
      latestElements: latestElementsRef,
      latestFiles: latestFilesRef,
      saveQueue: saveQueueRef,
      suspiciousBlankLoad: suspiciousBlankLoadRef,
      uploadedRefs: uploadedFileRefsRef,
    }),
    [isSyncing],
  );
  const drafts = useEditorDrafts({
    drawingId: id,
    account: "anonymous",
    refs: persistenceRefs,
  });
  const persistence = useEditorPersistence({
    drawingId: id,
    canEdit,
    refs: persistenceRefs,
    drafts,
    mergeLatest: mergeLatestRef,
    normalizeImageElementStatus,
    resolveSafeSnapshot,
  });
  const {
    saveState,
    conflict,
    conflictElements,
    resolving,
    markChanged,
    debouncedSave,
    debouncedSaveLibrary,
    debouncedSavePreview,
    enqueueSceneSave,
    saveDataRef,
    savePreviewRef,
    historyRestorePendingRef,
    runHistoryRestore,
  } = persistence;
  const recordLocalChanges = useEditorLocalChanges({
    drawingId: id,
    excalidrawAPI,
    lastSyncedElementOrderSigRef,
    lastSyncedFilesRef,
    latestAppStateRef,
    latestFilesRef,
    debouncedSave,
    debouncedSavePreview,
    computeElementOrderSig,
    hasElementChanged,
    normalizeImageElementStatus,
    recordElementVersion,
    markChanged,
    latestElementsRef,
  });
  const { setExcalidrawAPI } = useEditorSceneApi({
    canEdit,
    excalidrawAPIRef: excalidrawAPI,
    isSyncing,
    latestFilesRef,
    recordLocalChanges,
    scanFileUploads,
    setIsReady,
  });
  const sceneLoaderRefs = React.useMemo(
    () => ({
      elementVersionMap,
      saveQueue: saveQueueRef,
      latestElements: latestElementsRef,
      initialSceneElements: initialSceneElementsRef,
      latestFiles: latestFilesRef,
      isSyncing,
      lastSyncedFiles: lastSyncedFilesRef,
      lastSyncedElementOrderSig: lastSyncedElementOrderSigRef,
      lastPersistedFiles: lastPersistedFilesRef,
      currentDrawingVersion: currentDrawingVersionRef,
      lastPersistedElements: lastPersistedElementsRef,
      lastPersistedAppState: lastPersistedAppStateRef,
      suspiciousBlankLoad: suspiciousBlankLoadRef,
      hasSceneChangesSinceLoad: hasSceneChangesSinceLoadRef,
      excalidrawAPI,
      latestAppState: latestAppStateRef,
      uploadedRefs: uploadedFileRefsRef,
      isBootstrappingScene,
      hasHydratedInitialScene,
    }),
    [elementVersionMap, isSyncing],
  );
  const { invalidateFileLoads, loadImages } = useEditorSceneLoader({
    id,
    refs: sceneLoaderRefs,
    setAccessLevel,
    setDrawingName,
    setInitialData,
    setIsReady,
    setIsSceneLoading,
    setLoadError,
    recordElementVersion,
    computeElementOrderSig,
    normalizeImageElementStatus,
  });
  const recovery = useEditorRecovery({
    drawingId: id,
    drawingName,
    libraryPath,
    refs: sceneLoaderRefs,
    drafts,
    persistence,
    invalidateFileLoads,
    setDrawingName,
    setAccessLevel,
    computeElementOrderSig,
    recordElementVersion,
    normalizeImageElementStatus,
    uploadedRefs: uploadedFileRefsRef,
  });
  const { resolveConflict } = useEditorSync({
    drawingId: id,
    isReady,
    refs: sceneLoaderRefs,
    mergeLatest: mergeLatestRef,
    loadImages,
    drafts,
    persistence,
    setDrawingName,
    computeElementOrderSig,
    recordElementVersion,
    normalizeImageElementStatus,
  });
  const canvasHandlerRefs = React.useMemo(
    () => ({
      excalidrawAPI,
      hasHydratedInitialScene,
      initialSceneElements: initialSceneElementsRef,
      isBootstrappingScene,
      isSyncing,
      isUnmounting,
      latestAppState: latestAppStateRef,
      latestElements: latestElementsRef,
      latestFiles: latestFilesRef,
      suspiciousBlankLoad: suspiciousBlankLoadRef,
    }),
    [isSyncing],
  );
  const { handleCanvasChange, handleCanvasDropCapture, generateIdForFile } =
    useEditorCanvasHandlers({
      canEdit,
      drawingId: id,
      isReady,
      refs: canvasHandlerRefs,
      resolveSafeSnapshot,
      recordLocalChanges,
    });
  const commandRefs = React.useMemo(
    () => ({
      currentDrawingVersion: currentDrawingVersionRef,
      canSave: persistence.canSave,
      historyRestorePending: historyRestorePendingRef,
      excalidrawAPI,
      hasSceneChangesSinceLoad: hasSceneChangesSinceLoadRef,
      latestFiles: latestFilesRef,
      saveData: saveDataRef,
      savePreview: savePreviewRef,
      suspiciousBlankLoad: suspiciousBlankLoadRef,
      uploadedRefs: uploadedFileRefsRef,
    }),
    [
      historyRestorePendingRef,
      saveDataRef,
      savePreviewRef,
      persistence.canSave,
    ],
  );
  const {
    handleBackClick,
    handleExportClick,
    handleLibraryChange,
    handleRenameStart,
    handleRenameSubmit,
    handleToggleAutoHide,
  } = useEditorCommands({
    autoHideEnabled,
    canEdit,
    debouncedSaveLibrary,
    drawingId: id,
    drawingName,
    enqueueSceneSave,
    isSavingOnLeave,
    libraryPath,
    newName,
    refs: commandRefs,
    resolveSafeSnapshot,
    setAutoHideEnabled,
    setDrawingName,
    setIsHeaderVisible,
    setIsRenaming,
    setIsSavingOnLeave,
    setNewName,
  });

  return (
    <>
      <EditorView
        id={id}
        autoHideEnabled={autoHideEnabled}
        saveState={saveState}
        resolving={resolving}
        canEdit={canEdit}
        drawingName={drawingName}
        editorContainerRef={editorContainerRef}
        initialData={initialData}
        isHeaderVisible={isHeaderVisible}
        isHistoryOpen={isHistoryOpen}
        historyPreview={isHistoryOpen ? historyPreview : null}
        historyButtonRef={historyButtonRef}
        isRenaming={isRenaming}
        isSavingOnLeave={isSavingOnLeave}
        isSceneLoading={isSceneLoading}
        loadError={loadError}
        newName={newName}
        theme={theme}
        onBackClick={handleBackClick}
        onCanvasChange={handleCanvasChange}
        onCanvasDropCapture={handleCanvasDropCapture}
        generateIdForFile={generateIdForFile}
        onExportClick={handleExportClick}
        onLibraryChange={handleLibraryChange}
        onNavigateHome={() => navigate(libraryPath)}
        onNewNameChange={setNewName}
        onRenameCancel={() => setIsRenaming(false)}
        onRenameStart={handleRenameStart}
        onRenameSubmit={handleRenameSubmit}
        onSetExcalidrawAPI={setExcalidrawAPI}
        gridStep={gridStep}
        onSetGridStep={setGridStep}
        onHistoryOpen={() => setIsHistoryOpen(true)}
        onToggleAutoHide={handleToggleAutoHide}
        onToggleTheme={toggleTheme}
      />
      <PersonalEditingNotice
        conflict={conflict}
        conflictElements={conflictElements}
        resolving={resolving}
        storageError={drafts.storageError}
        drafts={canEdit && isReady ? drafts.drafts : []}
        onResolveConflict={resolveConflict}
        onLoadLatest={recovery.loadLatest}
        onSaveCopy={recovery.saveCopy}
        onRecoverDraft={recovery.recoverDraft}
        onDismissDrafts={drafts.dismiss}
        onExport={handleExportClick}
      />
      <EditorDialogs
        drawingId={id}
        historyButtonRef={historyButtonRef}
        getCurrentVersion={() => currentDrawingVersionRef.current}
        isHistoryOpen={isHistoryOpen}
        onPreviewHistory={setHistoryPreview}
        onRestoreSnapshot={(snapshotId) =>
          runHistoryRestore(id!, () =>
            api.restoreDrawingSnapshot(id!, snapshotId),
          )
        }
        onCloseHistory={() => setIsHistoryOpen(false)}
      />
    </>
  );
};
