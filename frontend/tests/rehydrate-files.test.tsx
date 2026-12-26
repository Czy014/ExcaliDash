import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rehydrateFilesProgressive } from "../src/utils/rehydrateFiles";

const files = Object.fromEntries(
  ["a", "b"].map((id) => [
    id,
    { id, mimeType: "image/png", dataURL: `/api/files/drawing/${id}` },
  ]),
);
const ok = { ok: true, status: 200, blob: async () => ({}) };
const status = (code: number) => ({ ok: false, status: code });
const fetchMock = vi.fn();

const load = async (isCancelled?: () => boolean) => {
  const loaded: string[] = [];
  const result = rehydrateFilesProgressive(
    files,
    (id) => loaded.push(id),
    isCancelled,
  );
  await vi.runAllTimersAsync();
  return { loaded, failed: await result };
};

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/png;base64,AA==";
      onload?: () => void;
      readAsDataURL() {
        this.onload?.();
      }
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("loading stored images", () => {
  it.each([
    ["a rate limit", async () => status(429)],
    ["a server error", async () => status(503)],
    ["a lost connection", async () => Promise.reject(new TypeError("offline"))],
  ])("recovers from %s", async (_name, failure) => {
    fetchMock.mockImplementationOnce(failure).mockResolvedValue(ok);
    expect(await load()).toEqual({ loaded: ["b", "a"], failed: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("reports images that keep failing", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/a") ? status(503) : ok,
    );
    expect(await load()).toEqual({ loaded: ["b"], failed: ["a"] });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("does not ask again for an image that does not exist", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/a") ? status(404) : ok,
    );
    expect(await load()).toEqual({ loaded: ["b"], failed: ["a"] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops retrying once the drawing was closed", async () => {
    let closed = false;
    fetchMock.mockImplementation(async () => {
      closed = true;
      return status(503);
    });
    expect((await load(() => closed)).loaded).toEqual([]);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
