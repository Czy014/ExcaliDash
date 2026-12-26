import { test, expect, type Page } from "@playwright/test";
import { API_URL, createDrawing, deleteDrawing } from "./helpers/api";
import { imageSize, insertElement, openEditor } from "./helpers/editor";

const libraryNames = async (page: Page) =>
  (await (await page.request.get(`${API_URL}/library`)).json()).items
    .map((item: any) => item.elements[0].id)
    .sort();

/** Add a shape to the library the way a user does, through the canvas menu. */
const addToLibrary = async (page: Page, id: string) => {
  await insertElement(page, id);
  const canvas = page.locator("canvas.excalidraw__canvas.interactive");
  const box = (await canvas.boundingBox())!;
  // Center the shape, which insertElement puts at (200, 200) with size 100.
  await page.evaluate(
    ({ id, width, height }) =>
      (window as any).__EXCALIDASH_EXCALIDRAW_API__.updateScene({
        appState: {
          selectedElementIds: { [id]: true },
          scrollX: width / 2 - 250,
          scrollY: height / 2 - 250,
        },
      }),
    { id, width: box.width, height: box.height },
  );
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/library") &&
      response.request().method() === "PUT",
  );
  // The outline of the shape: an empty rectangle has no clickable inside.
  await page.mouse.click(box.x + box.width / 2 - 50, box.y + box.height / 2, {
    button: "right",
  });
  await page.getByText("Add to library", { exact: true }).click();
  await saved;
};

test("a page that was open all along keeps library items added elsewhere", async ({
  context,
  request,
}) => {
  const first = await createDrawing(request, { name: `Lib_A_${Date.now()}` });
  const second = await createDrawing(request, { name: `Lib_B_${Date.now()}` });
  try {
    const a = await context.newPage();
    const b = await context.newPage();
    await openEditor(a, first.id);
    await openEditor(b, second.id);
    const before = await libraryNames(a);
    await a.bringToFront();
    await addToLibrary(a, "library-a");
    await b.bringToFront();
    await addToLibrary(b, "library-b");
    expect(await libraryNames(a)).toHaveLength(before.length + 2);

    let writes = 0;
    const c = await context.newPage();
    c.on("request", (r) => {
      if (r.url().endsWith("/library") && r.method() === "PUT") writes += 1;
    });
    await openEditor(c, first.id);
    await c.waitForTimeout(2_500);
    expect(writes).toBe(0);
  } finally {
    await deleteDrawing(request, first.id);
    await deleteDrawing(request, second.id);
  }
});

test("images recover from failed requests, and stay retryable when they do not", async ({
  page,
  request,
}) => {
  const drawing = await createDrawing(request, {
    name: `Missing_Images_${Date.now()}`,
  });
  const loaded = () => imageSize(page, "file-picture").catch(() => null);
  try {
    await openEditor(page, drawing.id);
    await insertElement(page, "picture", true);
    await expect(page.getByTestId("save-status")).toHaveText("Saved");

    let failures = 1;
    await page.route(`**/api/files/${drawing.id}/**`, (route) =>
      failures-- > 0 ? route.fulfill({ status: 429 }) : route.continue(),
    );
    await openEditor(page, drawing.id);
    await expect.poll(loaded).toEqual([10, 10]);
    await expect(page.getByText(/could not be loaded/)).toHaveCount(0);

    failures = Number.POSITIVE_INFINITY;
    await openEditor(page, drawing.id);
    const notice = page.getByText("1 image could not be loaded");
    await expect(notice).toBeVisible({ timeout: 15_000 });
    expect(await loaded()).toBeNull();
    failures = 0;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect.poll(loaded).toEqual([10, 10]);
    await expect(notice).toHaveCount(0);
  } finally {
    await deleteDrawing(request, drawing.id);
  }
});
