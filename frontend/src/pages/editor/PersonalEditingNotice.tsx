import type { DrawingDraft } from "./draftStorage";
import type { MergeConflict, MergeSide } from "./sceneMerge";

const MAX_LISTED_CONFLICTS = 5;

type Props = {
  conflict: boolean;
  conflictElements: MergeConflict[];
  resolving: boolean;
  storageError: boolean;
  drafts: DrawingDraft[];
  onResolveConflict: (prefer: MergeSide) => void;
  onLoadLatest: () => void;
  onSaveCopy: () => void;
  onRecoverDraft: (draft: DrawingDraft) => void;
  onDismissDrafts: () => void;
  onExport: () => void;
};

export const PersonalEditingNotice = ({
  conflict,
  conflictElements,
  resolving,
  storageError,
  drafts,
  onResolveConflict,
  onLoadLatest,
  onSaveCopy,
  onRecoverDraft,
  onDismissDrafts,
  onExport,
}: Props) => {
  if (!conflict && !storageError && drafts.length === 0 && !resolving)
    return null;
  return (
    <aside
      className="fixed bottom-4 left-4 right-4 z-30 mx-auto max-w-2xl rounded-lg border border-amber-300 bg-white p-4 text-sm text-neutral-900 shadow-lg dark:bg-neutral-900 dark:text-white"
      aria-label="Local changes"
      aria-busy={resolving}
    >
      {conflict ? (
        <div role="alert">
          <p className="font-semibold">Save conflict — unsaved changes</p>
          <p>
            {conflictElements.length > 0
              ? `${conflictElements.length === 1 ? "One element was" : `${conflictElements.length} elements were`} changed both here and in a version saved elsewhere. Choose which to keep; all other changes are combined.`
              : "A different version was saved elsewhere. Choose which to keep where they differ; all other changes are combined."}
          </p>
          {conflictElements.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {conflictElements
                .slice(0, MAX_LISTED_CONFLICTS)
                .map(({ id, label, fields }) => (
                  <li key={id}>
                    {label}: {fields.join(", ")}
                  </li>
                ))}
              {conflictElements.length > MAX_LISTED_CONFLICTS ? (
                <li>
                  and {conflictElements.length - MAX_LISTED_CONFLICTS} more
                </li>
              ) : null}
            </ul>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className="ui-button-secondary px-3"
              disabled={resolving}
              onClick={() => onResolveConflict("mine")}
            >
              Keep mine
            </button>
            <button
              className="ui-button-secondary px-3"
              disabled={resolving}
              onClick={() => onResolveConflict("theirs")}
            >
              Use the other version
            </button>
            <button
              className="ui-button-secondary px-3"
              disabled={resolving}
              onClick={onLoadLatest}
            >
              Load latest version
            </button>
            <button
              className="ui-button-secondary px-3"
              disabled={resolving}
              onClick={onSaveCopy}
            >
              Save as copy
            </button>
          </div>
        </div>
      ) : null}
      {storageError ? (
        <p role="alert" className="mt-2">
          Local draft protection is unavailable. Server saving can still be
          tried; export a copy before leaving if changes are unsaved.
        </p>
      ) : null}
      {drafts.length > 0 ? (
        <div className="mt-2">
          <p>
            Unsaved local drafts are available. Recovery keeps other pages'
            drafts and does not save to the server.
          </p>
          <ul className="mt-2 max-h-36 overflow-auto">
            {drafts.map((draft) => (
              <li key={draft.pageId}>
                <button
                  className="ui-button-secondary my-1 px-3"
                  disabled={resolving}
                  onClick={() => onRecoverDraft(draft)}
                >
                  Recover draft · {new Date(draft.updatedAt).toLocaleString()}
                </button>
              </li>
            ))}
          </ul>
          <button
            className="ui-button-secondary px-3"
            disabled={resolving}
            onClick={onDismissDrafts}
          >
            Keep current scene
          </button>
        </div>
      ) : null}
      <button
        className="ui-button-secondary mt-2 px-3"
        disabled={resolving}
        onClick={onExport}
      >
        Export local drawing
      </button>
      {resolving ? (
        <p role="status">Working… the canvas is temporarily read-only.</p>
      ) : null}
    </aside>
  );
};
