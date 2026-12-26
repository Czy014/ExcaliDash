/** Read the drawing that Excalidraw embeds in PNG and SVG exports. */
export const loadSceneFromImage = async (file: File) => {
  const { loadFromBlob } = await import("@excalidraw/excalidraw");
  // A file picker can report no type or a generic one; the name decides.
  const type = /\.png$/i.test(file.name) ? "image/png" : "image/svg+xml";
  try {
    return await loadFromBlob(new Blob([file], { type }), null, null);
  } catch (error) {
    const hasNoScene =
      (error as { code?: unknown } | null)?.code ===
      "IMAGE_NOT_CONTAINS_SCENE_DATA";
    throw new Error(
      hasNoScene
        ? "This image does not contain an Excalidraw drawing"
        : "The drawing in this image could not be read",
      { cause: error },
    );
  }
};
