import { test, expect } from "@playwright/test";
import {
  createDrawing,
  deleteDrawing,
  getDrawing,
  updateDrawing,
} from "./helpers/api";
import {
  openEditor,
  sceneIds,
  insertElement,
  moveElement,
  elementX,
  localDrafts,
  blockWrites,
  imageSize,
} from "./helpers/editor";

test.describe("personal editing", () => {
  let drawingId: string;
  test.beforeEach(async ({ request }) => {
    drawingId = (
      await createDrawing(request, { name: `Personal_${Date.now()}` })
    ).id;
  });
  test.afterEach(async ({ request }) => {
    await deleteDrawing(request, drawingId);
  });

  test("saves over HTTP without a realtime transport and shows saves in other open pages", async ({
    context,
    request,
  }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    const realtime: string[] = [];
    context.on("request", (req) => {
      if (/socket\.io|engine\.io/.test(req.url())) realtime.push(req.url());
    });
    const recordSocket = (socket: { url: () => string }) => {
      const url = new URL(socket.url());
      // Vite's development hot reload is the only permitted WebSocket.
      if (url.pathname === "/" && url.searchParams.has("token")) return;
      realtime.push(socket.url());
    };
    a.on("websocket", recordSocket);
    b.on("websocket", recordSocket);
    await openEditor(a, drawingId);
    await openEditor(b, drawingId);
    await insertElement(a, "saved-a");
    await expect
      .poll(async () =>
        (await getDrawing(request, drawingId)).elements?.map((e: any) => e.id),
      )
      .toEqual(["saved-a"]);
    await expect.poll(() => sceneIds(b)).toEqual(["saved-a"]);
    await a.reload();
    await a.waitForFunction(() =>
      Boolean((window as any).__EXCALIDASH_EXCALIDRAW_API__),
    );
    await expect.poll(() => sceneIds(a)).toEqual(["saved-a"]);
    await expect(a.getByTestId("collaborator-avatar")).toHaveCount(0);
    expect(realtime).toEqual([]);
  });

  test("opens a scene that needs repairs without writing it back", async ({
    page,
    request,
  }) => {
    const base = {
      y: 0,
      width: 100,
      height: 60,
      angle: 0,
      strokeColor: "#1e1e1e",
      backgroundColor: "transparent",
      isDeleted: false,
      version: 1,
      versionNonce: 1,
      seed: 1,
    };
    // Written by an API client: no order keys and an old arrow binding.
    const { version } = await updateDrawing(request, drawingId, {
      elements: [
        { ...base, id: "box", type: "rectangle", x: 0 },
        {
          ...base,
          id: "arrow",
          type: "arrow",
          x: -100,
          height: 0,
          points: [
            [0, 0],
            [94, 0],
          ],
          endBinding: { elementId: "box", focus: 0, gap: 6 },
        },
      ],
    });
    await openEditor(page, drawingId);
    await expect.poll(() => sceneIds(page)).toEqual(["box", "arrow"]);
    // Longer than the autosave delay.
    await page.waitForTimeout(4000);
    expect((await getDrawing(request, drawingId)).version).toBe(version);

    await moveElement(page, "box", 40);
    await expect
      .poll(async () => (await getDrawing(request, drawingId)).version)
      .toBe(version! + 1);
  });

  test("combines different edits made in two pages without asking", async ({
    context,
    request,
  }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await openEditor(a, drawingId);
    await openEditor(b, drawingId);
    // Both pages edit from the same version, before either has saved.
    await Promise.all([insertElement(a, "from-a"), insertElement(b, "from-b")]);
    for (const page of [a, b])
      await expect
        .poll(async () => (await sceneIds(page)).sort(), { timeout: 20_000 })
        .toEqual(["from-a", "from-b"]);
    await expect
      .poll(async () =>
        (await getDrawing(request, drawingId)).elements
          ?.map((e: any) => e.id)
          .sort(),
      )
      .toEqual(["from-a", "from-b"]);
    for (const page of [a, b]) {
      await expect(
        page.getByText("Save conflict — unsaved changes", { exact: true }),
      ).toHaveCount(0);
      await expect(page.getByTestId("save-status")).toHaveText("Saved");
    }
    // Two idle pages settle instead of saving over each other forever.
    const { version } = await getDrawing(request, drawingId);
    await a.waitForTimeout(8_000);
    expect((await getDrawing(request, drawingId)).version).toBe(version);
  });

  test("asks only about an element changed in both places and applies the choice", async ({
    context,
    request,
  }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await openEditor(a, drawingId);
    await insertElement(a, "shared");
    await expect(a.getByTestId("save-status")).toHaveText("Saved");
    await openEditor(b, drawingId);
    await Promise.all([
      moveElement(a, "shared", 400),
      moveElement(b, "shared", 600),
      insertElement(b, "from-b"),
    ]);
    const conflict = (page: typeof a) =>
      page.getByText("Save conflict — unsaved changes", { exact: true });
    await expect
      .poll(
        async () => (await conflict(a).count()) + (await conflict(b).count()),
      )
      .toBe(1);
    // Whichever page saved second has to choose.
    const [loser, winner, own, other] = (await conflict(b).isVisible())
      ? [b, a, 600, 400]
      : [a, b, 400, 600];
    const shared = async () =>
      (await getDrawing(request, drawingId)).elements?.find(
        (e: any) => e.id === "shared",
      )?.x;
    expect(await elementX(loser, "shared")).toBe(own);
    expect(await shared()).toBe(other);
    await expect
      .poll(async () =>
        (await localDrafts(loser, drawingId)).some((draft) =>
          draft.elements.some((e: any) => e.id === "shared" && e.x === own),
        ),
      )
      .toBe(true);

    await loser.route(`**/api/drawings/${drawingId}`, (route) =>
      route.request().method() === "GET" ? route.abort() : route.continue(),
    );
    await loser.getByRole("button", { name: "Keep mine", exact: true }).click();
    await expect(
      loser.getByText(/Could not load the other version/),
    ).toBeVisible();
    await expect(conflict(loser)).toBeVisible();
    await loser.unroute(`**/api/drawings/${drawingId}`);

    await loser.getByRole("button", { name: "Keep mine", exact: true }).click();
    await expect(conflict(loser)).toHaveCount(0);
    await expect.poll(shared).toBe(own);
    await expect.poll(() => elementX(winner, "shared")).toBe(own);
    for (const page of [a, b])
      await expect
        .poll(async () => (await sceneIds(page)).sort())
        .toEqual(["from-b", "shared"]);
  });

  test("loads the latest version only after confirmation", async ({
    context,
    request,
  }) => {
    const page = await context.newPage();
    await openEditor(page, drawingId);
    await insertElement(page, "shared");
    await expect(page.getByTestId("save-status")).toHaveText("Saved");
    const saved = await getDrawing(request, drawingId);
    await blockWrites(page);
    await moveElement(page, "shared", 600);
    await updateDrawing(request, drawingId, {
      elements: saved.elements!.map((e: any) => ({
        ...e,
        x: 400,
        version: e.version + 1,
      })),
      version: saved.version,
    });
    const loadLatest = page.getByRole("button", {
      name: "Load latest version",
      exact: true,
    });
    await expect(loadLatest).toBeVisible();
    page.once("dialog", (dialog) => dialog.dismiss());
    await loadLatest.click();
    expect(await elementX(page, "shared")).toBe(600);
    page.once("dialog", (dialog) => dialog.accept());
    await loadLatest.click();
    await expect.poll(() => elementX(page, "shared")).toBe(400);
    await expect(loadLatest).toHaveCount(0);
  });

  test("recovers an offline image draft after closing, without touching another page's draft", async ({
    context,
  }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await openEditor(a, drawingId);
    await openEditor(b, drawingId);
    await blockWrites(a);
    await blockWrites(b);
    await context.setOffline(true);
    await insertElement(a, "offline-image", true);
    await insertElement(b, "other-page");
    await expect.poll(() => localDrafts(a, drawingId)).toHaveLength(2);
    const original = await localDrafts(a, drawingId);
    const imageDraft = original.find((draft) =>
      draft.elements.some((e: any) => e.id === "offline-image"),
    );
    expect(imageDraft.files["file-offline-image"].dataURL).toMatch(
      /^data:image\//,
    );
    const otherDraft = original.find(
      (draft) => draft.pageId !== imageDraft.pageId,
    );
    await a.close();
    await context.setOffline(false);
    const reopened = await context.newPage();
    await blockWrites(reopened);
    await openEditor(reopened, drawingId);
    await reopened.clock.install();
    const sceneWrites: string[] = [];
    reopened.on("request", (req) => {
      if (
        req.method() === "PUT" &&
        new URL(req.url()).pathname === `/api/drawings/${drawingId}`
      )
        sceneWrites.push(req.url());
    });
    await expect(
      reopened.getByRole("button", { name: /Recover draft/ }),
    ).toHaveCount(2);
    // Drafts are newest first, choose the one containing our image by its recorded timestamp.
    const index = [...original]
      .sort((x, y) => y.updatedAt - x.updatedAt)
      .findIndex((draft) => draft.pageId === imageDraft.pageId);
    await reopened
      .getByRole("button", { name: /Recover draft/ })
      .nth(index)
      .click();
    await expect.poll(() => sceneIds(reopened)).toEqual(["offline-image"]);
    await reopened.clock.runFor(3000);
    expect(sceneWrites).toEqual([]);
    expect(
      await reopened.evaluate(
        () =>
          (window as any).__EXCALIDASH_EXCALIDRAW_API__.getFiles()[
            "file-offline-image"
          ].dataURL,
      ),
    ).toMatch(/^data:image\//);
    expect(await imageSize(reopened, "file-offline-image")).toEqual([10, 10]);
    expect(await localDrafts(reopened, drawingId)).toEqual(
      expect.arrayContaining([otherDraft]),
    );
  });
});
