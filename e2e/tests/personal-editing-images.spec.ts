import { test, expect } from "@playwright/test";
import {
  createDrawing,
  deleteDrawing,
  getDrawing,
  API_URL,
} from "./helpers/api";
import {
  openEditor,
  sceneIds,
  insertElement,
  moveElement,
  imageSize,
} from "./helpers/editor";

test("creates a complete local conflict copy whose images survive deletion of the original", async ({
  context,
  request,
}) => {
  const original = await createDrawing(request, {
    name: `Personal_Image_${Date.now()}`,
  });
  let copyId: string | undefined;
  try {
    const a = await context.newPage();
    const b = await context.newPage();
    await openEditor(a, original.id);
    await insertElement(a, "shared");
    await expect(a.getByTestId("save-status")).toHaveText("Saved");
    await openEditor(b, original.id);
    // Hold b's save back so that a wins, then clash on the same element.
    await b.route(`**/api/drawings/${original.id}`, (route) =>
      route.request().method() === "PUT" ? route.abort() : route.continue(),
    );
    await insertElement(b, "copy-image", true);
    await moveElement(b, "shared", 600);
    await moveElement(a, "shared", 400);
    await expect(
      b.getByText("Save conflict — unsaved changes", { exact: true }),
    ).toBeVisible();
    await b.route("**/api/drawings", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await b.getByRole("button", { name: "Save as copy", exact: true }).click();
    await expect(b.getByText(/Could not complete the operation/)).toBeVisible();
    expect(await sceneIds(b)).toEqual(["shared", "copy-image"]);
    await b.unroute("**/api/drawings");
    await b.getByRole("button", { name: "Save as copy", exact: true }).click();
    await expect(b).not.toHaveURL(new RegExp(`/editor/${original.id}$`));
    copyId = new URL(b.url()).pathname.split("/").pop()!;
    await expect.poll(() => sceneIds(b)).toEqual(["shared", "copy-image"]);
    expect(
      (await getDrawing(request, original.id)).elements?.map((e: any) => e.id),
    ).toEqual(["shared"]);
    await deleteDrawing(request, original.id);
    const copy = await getDrawing(request, copyId);
    expect(copy.collectionId).toBeNull();
    expect(copy.elements?.map((e: any) => e.id)).toEqual([
      "shared",
      "copy-image",
    ]);
    const image = await request.get(
      `${API_URL}/files/${copyId}/file-copy-image`,
    );
    expect(image.ok()).toBe(true);
    expect(image.headers()["content-type"]).toContain("image/png");
    expect((await image.body()).length).toBeGreaterThan(0);
    await b.reload();
    await b.waitForFunction(() => {
      const files = (window as any).__EXCALIDASH_EXCALIDRAW_API__?.getFiles();
      return files?.["file-copy-image"]?.dataURL?.startsWith("data:");
    });
    await expect.poll(() => sceneIds(b)).toEqual(["shared", "copy-image"]);
    expect(await imageSize(b, "file-copy-image")).toEqual([10, 10]);
  } finally {
    if (copyId) await deleteDrawing(request, copyId);
    await deleteDrawing(request, original.id).catch(() => undefined);
  }
});

test("does not upload images again that the drawing already stores", async ({
  context,
  request,
}) => {
  const drawing = await createDrawing(request, {
    name: `Personal_Reopen_${Date.now()}`,
  });
  try {
    const first = await context.newPage();
    await openEditor(first, drawing.id);
    await insertElement(first, "photo", true);
    await expect(first.getByTestId("save-status")).toHaveText("Saved");
    await expect
      .poll(async () =>
        Object.values((await getDrawing(request, drawing.id)).files ?? {}).map(
          (file: any) => file.dataURL.startsWith("/api/files/"),
        ),
      )
      .toEqual([true]);
    await first.close();

    const page = await context.newPage();
    const uploads: string[] = [];
    const saves: any[] = [];
    page.on("request", (req) => {
      if (req.method() !== "PUT") return;
      const { pathname } = new URL(req.url());
      if (pathname.includes("/files/")) uploads.push(pathname);
      else if (pathname.endsWith(`/drawings/${drawing.id}`))
        saves.push(req.postData());
    });
    await openEditor(page, drawing.id);
    await expect(() => imageSize(page, "file-photo")).toPass();
    // Longer than the interval that looks for new images.
    await page.waitForTimeout(5000);
    await moveElement(page, "photo", 300);
    await expect(page.getByTestId("save-status")).toHaveText("Saved");
    await expect.poll(() => saves.length).toBeGreaterThan(0);
    expect(uploads).toEqual([]);
    expect(saves.some((body) => body.includes("data:image"))).toBe(false);
    await page.reload();
    await expect(() => imageSize(page, "file-photo")).toPass();
  } finally {
    await deleteDrawing(request, drawing.id);
  }
});
