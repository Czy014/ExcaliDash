import { restoreElements } from "@excalidraw/excalidraw";

/**
 * Bring stored elements to the form the canvas holds them in, with the options
 * the engine itself uses to load a scene. It fills in missing fields, migrates
 * arrow bindings and repairs the element order; without this step each of those
 * repairs would look like an edit made on this page and be saved back.
 */
export const canonicalElements = (elements: readonly any[]): any[] =>
  restoreElements(structuredClone(elements) as any, null, {
    repairBindings: true,
    deleteInvisibleElements: true,
  }) as any[];
