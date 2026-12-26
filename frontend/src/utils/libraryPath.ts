import { useLocation } from "react-router-dom";

/** Navigation options that let the editor return to the view it came from. */
export const fromLibrary = (path: string) => ({ state: { from: path } });

/** The library view the editor was opened from, or all drawings. */
export const useLibraryPath = (): string => {
  const from = useLocation().state?.from;
  return typeof from === "string" ? from : "/";
};
