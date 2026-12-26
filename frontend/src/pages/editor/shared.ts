import type { ExcalidrawInitialState } from "@excalidraw/excalidraw/types";

export interface ElementVersionInfo {
  version: number;
  versionNonce: number;
  updated: number;
  contentSig: string;
}

const toFiniteNumber = (value: any): number => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const getElementContentSig = (element: any): string => {
  if (!element || typeof element !== "object") return "";
  const type = typeof element.type === "string" ? element.type : "";
  const isDeleted = element.isDeleted ? "1" : "0";
  const status = typeof element.status === "string" ? element.status : "";
  const x = toFiniteNumber(element.x);
  const y = toFiniteNumber(element.y);
  const w = toFiniteNumber(element.width);
  const h = toFiniteNumber(element.height);
  const angle = toFiniteNumber(element.angle);
  const fileId = typeof element.fileId === "string" ? element.fileId : "";
  const text = typeof element.text === "string" ? element.text : "";
  const textSig = text ? `t${text.length}:${text.slice(0, 64)}` : "";
  let pointsSig = "";
  if (Array.isArray(element.points)) {
    const pts = element.points as any[];
    const len = pts.length;
    const last = len > 0 ? pts[len - 1] : null;
    const lastX = Array.isArray(last) ? toFiniteNumber(last[0]) : 0;
    const lastY = Array.isArray(last) ? toFiniteNumber(last[1]) : 0;
    pointsSig = `p${len}:${lastX},${lastY}`;
  }
  return `${type}|${isDeleted}|${status}|${x}|${y}|${w}|${h}|${angle}|${pointsSig}|${fileId}|${textSig}`;
};

export const getPersistedAppState = (
  appState: Record<string, any> | null | undefined,
) => {
  const base: Record<string, any> = {
    viewBackgroundColor: appState?.viewBackgroundColor ?? "#ffffff",
    gridSize: appState?.gridSize ?? null,
  };
  if (appState?.gridStep != null) base.gridStep = appState.gridStep;
  if (appState?.gridModeEnabled != null)
    base.gridModeEnabled = appState.gridModeEnabled;
  return base;
};

export const haveSameElements = (
  a: readonly any[] = [],
  b: readonly any[] = [],
) => {
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (!left || !right) return false;
    if (left.id !== right.id) return false;
    if ((left.version ?? 0) !== (right.version ?? 0)) return false;
    if ((left.versionNonce ?? 0) !== (right.versionNonce ?? 0)) return false;
    // Some Excalidraw interactions (notably drag/resize) can update geometry while
    // keeping version/versionNonce stable until commit; `updated` catches those frames.
    const leftUpdated =
      typeof left.updated === "number"
        ? left.updated
        : Number(left.updated) || 0;
    const rightUpdated =
      typeof right.updated === "number"
        ? right.updated
        : Number(right.updated) || 0;
    if (leftUpdated !== rightUpdated) return false;
  }
  return true;
};

export const hasRenderableElements = (elements: readonly any[] = []): boolean =>
  elements.some((element: any) => !element?.isDeleted);

export const getRequiredSceneFiles = (
  elements: readonly any[],
  files: Record<string, any>,
) =>
  Object.fromEntries(
    [
      ...new Set(
        elements
          .filter((element) => !element.isDeleted && element.type === "image")
          .map((element) => element.fileId),
      ),
    ].map((id) => {
      const file = files[id];
      if (!file?.dataURL) throw new Error("Image bytes are not ready");
      return [id, file];
    }),
  );

/**
 * Guard against transient empty snapshots (e.g. hydration/reload races) from
 * overwriting a previously persisted non-empty drawing.
 */
export const isSuspiciousEmptySnapshot = (
  previousPersisted: readonly any[] = [],
  nextSnapshot: readonly any[] = [],
): boolean => {
  if (!Array.isArray(nextSnapshot) || nextSnapshot.length > 0) return false;
  return hasRenderableElements(previousPersisted);
};

/**
 * Detects a stale empty snapshot that is older than the current in-memory scene.
 * This prevents race conditions where an outdated empty `onChange` event can
 * overwrite a newer non-empty scene.
 */
export const isStaleEmptySnapshot = (
  latestSnapshot: readonly any[] = [],
  candidateSnapshot: readonly any[] = [],
): boolean => {
  if (!Array.isArray(candidateSnapshot) || candidateSnapshot.length > 0)
    return false;
  if (!hasRenderableElements(latestSnapshot)) return false;
  return !haveSameElements(latestSnapshot, candidateSnapshot);
};

/**
 * Detects a stale snapshot that has no renderable elements while the latest
 * in-memory scene still has renderable content.
 *
 * This covers cases where Excalidraw emits a transient non-renderable scene
 * (e.g. hydration race) that should not overwrite newer content.
 */
export const isStaleNonRenderableSnapshot = (
  latestSnapshot: readonly any[] = [],
  candidateSnapshot: readonly any[] = [],
): boolean => {
  if (!Array.isArray(candidateSnapshot)) return false;
  if (hasRenderableElements(candidateSnapshot)) return false;
  if (!hasRenderableElements(latestSnapshot)) return false;
  return !haveSameElements(latestSnapshot, candidateSnapshot);
};

const buildFileSignature = (file: any): string => {
  const mimeType = typeof file?.mimeType === "string" ? file.mimeType : "";
  const id = typeof file?.id === "string" ? file.id : "";
  const dataURL = typeof file?.dataURL === "string" ? file.dataURL : "";
  const prefix = dataURL.slice(0, 32);
  const suffix = dataURL.slice(-32);
  return `${id}|${mimeType}|${dataURL.length}|${prefix}|${suffix}`;
};

export const getFilesDelta = (
  previous: Record<string, any>,
  next: Record<string, any>,
): Record<string, any> => {
  const delta: Record<string, any> = {};
  const prev = previous || {};
  const nxt = next || {};

  for (const fileId of Object.keys(nxt)) {
    const nextFile = nxt[fileId];
    const nextHasDataUrl =
      typeof nextFile?.dataURL === "string" && nextFile.dataURL.length > 0;
    if (!nextHasDataUrl) continue;

    const prevFile = prev[fileId];
    if (!prevFile) {
      delta[fileId] = nextFile;
      continue;
    }

    if (buildFileSignature(prevFile) !== buildFileSignature(nextFile)) {
      delta[fileId] = nextFile;
    }
  }

  return delta;
};

/**
 * Map of Excalidraw fileId → stored ref URL (`/api/files/<drawingId>/<fileId>`)
 * for images that have been uploaded out-of-band via the per-file upload
 * endpoint. Consumed by {@link applyUploadedFileRefs}.
 */
export type UploadedFileRefs = Record<string, string>;

/** Refs of the images a loaded drawing already stores on the server. */
export const getStoredFileRefs = (
  drawingId: string,
  files: Record<string, any> | null | undefined,
): UploadedFileRefs =>
  Object.fromEntries(
    Object.entries(files ?? {})
      .filter(
        ([, file]) =>
          typeof file?.dataURL === "string" &&
          file.dataURL.startsWith(`/api/files/${drawingId}/`),
      )
      .map(([fileId, file]) => [fileId, file.dataURL]),
  );

/**
 * Replace the inline base64 dataURL of any already-uploaded file with a small
 * metadata + ref entry so scene PUTs carry KB, not MB.
 *
 * Only entries that (a) have a recorded ref and (b) still carry an inline
 * `data:` URL are rewritten — entries not yet uploaded keep their inline bytes
 * (the server interns them, so an upload race never loses data), and entries
 * already ref-shaped pass through untouched. Returns the input unchanged when
 * nothing was substituted.
 */
export const applyUploadedFileRefs = (
  files: Record<string, any> | null | undefined,
  uploadedRefs: UploadedFileRefs | null | undefined,
): Record<string, any> => {
  if (!files || typeof files !== "object") return files ?? {};
  if (!uploadedRefs || Object.keys(uploadedRefs).length === 0) return files;

  let changed = false;
  const result: Record<string, any> = {};
  for (const [fileId, file] of Object.entries(files)) {
    const refUrl = uploadedRefs[fileId];
    const dataURL = (file as any)?.dataURL;
    if (
      refUrl &&
      file &&
      typeof dataURL === "string" &&
      dataURL.startsWith("data:")
    ) {
      changed = true;
      result[fileId] = {
        id: (file as any).id ?? fileId,
        mimeType: (file as any).mimeType,
        created: (file as any).created,
        lastRetrieved: (file as any).lastRetrieved ?? Date.now(),
        dataURL: refUrl,
      };
    } else {
      result[fileId] = file;
    }
  }
  return changed ? result : files;
};

export const UIOptions = {
  canvasActions: {
    saveToActiveFile: false,
    loadScene: false,
    export: false,
    // App preference owns the theme; disable Excalidraw's independent action.
    toggleTheme: false,
  },
} as const;

/**
 * Allow user-selected web embeds without permitting scriptable or local URL
 * schemes. Excalidraw otherwise falls back to its short built-in domain list,
 * which makes the generic Web Embed tool reject most websites.
 */
export const validateEmbeddableUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const privateName =
      hostname === "localhost" ||
      !hostname.includes(".") ||
      [
        ".localhost",
        ".local",
        ".localdomain",
        ".internal",
        ".lan",
        ".home",
      ].some((suffix) => hostname.endsWith(suffix));
    const ipv4 = hostname.split(".").map(Number);
    const isIpv4 =
      ipv4.length === 4 &&
      ipv4.every((part) => Number.isInteger(part) && part >= 0 && part <= 255);
    const privateIpv4 =
      isIpv4 &&
      (ipv4[0] === 0 ||
        ipv4[0] === 10 ||
        ipv4[0] === 127 ||
        (ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127) ||
        (ipv4[0] === 169 && ipv4[1] === 254) ||
        (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) ||
        (ipv4[0] === 192 && ipv4[1] === 168) ||
        ipv4[0] >= 224);

    return (
      url.protocol === "https:" &&
      hostname.length > 0 &&
      !privateName &&
      !privateIpv4 &&
      !hostname.includes(":") &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
};

/**
 * Open a drawing with all of it in view, clear of the toolbars and never
 * enlarged. Without this a drawing larger than the window opens centered on the
 * element closest to the origin.
 */
export const getInitialViewport = (
  elements: readonly any[] = [],
): ExcalidrawInitialState | undefined => {
  const target = elements.filter((element) => element && !element.isDeleted);
  if (target.length === 0) return undefined;
  return { viewport: { target, fit: "scale-down", offsets: { ui: true } } };
};
