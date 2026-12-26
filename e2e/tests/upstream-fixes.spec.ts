import { test, expect, type Page } from "@playwright/test";
import {
  API_URL,
  createCollection,
  createDrawing,
  deleteCollection,
  deleteDrawing,
  getDrawing,
  listDrawings,
  updateDrawing,
} from "./helpers/api";
import { insertElement, openEditor, sceneIds } from "./helpers/editor";

const rectangle = (id: string, x = 0, y = 0, extra = {}) => ({
  id,
  type: "rectangle",
  x,
  y,
  width: 100,
  height: 100,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 1,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  seed: 1,
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
  ...extra,
});

let drawingIds: string[] = [];
const create = async (
  request: Parameters<typeof createDrawing>[0],
  options: Parameters<typeof createDrawing>[1] = {},
) => {
  const drawing = await createDrawing(request, options);
  drawingIds.push(drawing.id);
  return drawing;
};
test.afterEach(async ({ request }) => {
  for (const id of drawingIds)
    await deleteDrawing(request, id).catch(() => undefined);
  drawingIds = [];
});

const dropFile = (page: Page, name: string, type: string, base64: string) =>
  page.evaluate(
    ({ name, type, base64 }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([bytes], name, { type }));
      const canvas = document.querySelector(
        "canvas.excalidraw__canvas.interactive",
      )!;
      for (const event of ["dragenter", "dragover", "drop"])
        canvas.dispatchEvent(
          new DragEvent(event, {
            dataTransfer,
            bubbles: true,
            cancelable: true,
            clientX: 500,
            clientY: 400,
          }),
        );
    },
    { name, type, base64 },
  );

test("clicking away saves a new drawing name, Escape does not", async ({
  page,
  request,
}) => {
  const drawing = await create(request, { name: `Rename_${Date.now()}` });
  const renamed = `${drawing.name}_new`;
  await openEditor(page, drawing.id);
  await page.getByRole("heading", { name: drawing.name }).dblclick();
  const input = page.locator("header input");
  await input.fill("discarded");
  await input.press("Escape");
  await expect(page.getByRole("heading", { name: drawing.name })).toBeVisible();

  await page.getByRole("heading", { name: drawing.name }).dblclick();
  await input.fill(renamed);
  await page
    .locator("canvas.excalidraw__canvas.interactive")
    .click({ position: { x: 600, y: 400 } });
  await expect
    .poll(async () => (await getDrawing(request, drawing.id)).name)
    .toBe(renamed);

  await page.goto("/");
  await page.getByPlaceholder("Search drawings...").fill(renamed);
  await page.getByRole("heading", { name: renamed }).dblclick();
  await page.locator(`#drawing-card-${drawing.id} input[type=text]`).fill("x1");
  await page.getByPlaceholder("Search drawings...").click();
  await expect
    .poll(async () => (await getDrawing(request, drawing.id)).name)
    .toBe("x1");
});

test("clicking away saves a new collection name", async ({ page, request }) => {
  const collection = await createCollection(request, `Side_${Date.now()}`);
  try {
    await page.goto("/");
    await page
      .getByRole("button", { name: collection.name })
      .first()
      .click({ button: "right" });
    await page.getByText("Rename Collection").click();
    await page.getByLabel("Collection name").fill(`${collection.name} & more`);
    await page.getByPlaceholder("Search drawings...").click();
    await expect(page.getByText(`${collection.name} & more`)).toBeVisible();
  } finally {
    await deleteCollection(request, collection.id);
  }
});

test("a drawing with a malformed order key opens", async ({
  page,
  request,
}) => {
  const drawing = await create(request, {
    elements: [
      rectangle("a", 0, 0, { index: "not a key!" }),
      rectangle("b", 200, 0, { index: "a0" }),
    ] as any,
  });
  await openEditor(page, drawing.id);
  await expect.poll(() => sceneIds(page)).toEqual(["a", "b"]);
});

test("a large drawing opens with all of it in view", async ({
  page,
  request,
}) => {
  const drawing = await create(request, {
    elements: [rectangle("a"), rectangle("b", 6_000, 4_000)] as any,
  });
  await openEditor(page, drawing.id);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { scrollX, scrollY, zoom, width, height } = (
          window as any
        ).__EXCALIDASH_EXCALIDRAW_API__.getAppState();
        return (
          scrollX * zoom.value >= 0 &&
          scrollY * zoom.value >= 0 &&
          (6_100 + scrollX) * zoom.value <= width &&
          (4_100 + scrollY) * zoom.value <= height
        );
      }),
    )
    .toBe(true);
  expect((await getDrawing(request, drawing.id)).version).toBe(drawing.version);
});

test("images keep their size when optimization is off", async ({
  page,
  request,
}) => {
  const drawing = await create(request);
  await page.addInitScript(() =>
    localStorage.setItem("excalidash-image-compression", "false"),
  );
  await openEditor(page, drawing.id);
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3_000;
    canvas.height = 200;
    canvas.getContext("2d")!.fillRect(0, 0, 3_000, 200);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await dropFile(page, "wide.png", "image/png", base64);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const [file] = Object.values<any>(
          (window as any).__EXCALIDASH_EXCALIDRAW_API__.getFiles(),
        );
        if (!file) return null;
        const image = new Image();
        image.src = file.dataURL;
        await image.decode();
        return image.naturalWidth;
      }),
    )
    .toBe(3_000);
});

test("the history preview shows stored images", async ({ page, request }) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#ff0000"/></svg>`;
  const drawing = await create(request, {
    elements: [
      rectangle("image", 0, 0, {
        type: "image",
        fileId: "red",
        status: "saved",
        scale: [1, 1],
        crop: null,
      }),
    ] as any,
    files: {
      red: {
        id: "red",
        mimeType: "image/svg+xml",
        dataURL: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
        created: 1,
      },
    },
  });
  await updateDrawing(request, drawing.id, {
    elements: [],
    version: drawing.version,
  } as any);
  await openEditor(page, drawing.id);
  await page.getByTitle("Version History").click();
  await page.getByText(`Version ${drawing.version}`, { exact: true }).click();
  await expect
    .poll(
      () =>
        page
          .getByLabel("Historical drawing preview")
          .locator("canvas.excalidraw__canvas.static")
          .evaluate((canvas: HTMLCanvasElement) => {
            const { data } = canvas
              .getContext("2d")!
              .getImageData(0, 0, canvas.width, canvas.height);
            for (let i = 0; i < data.length; i += 4)
              if (data[i] > 240 && data[i + 1] < 20 && data[i + 2] < 20)
                return true;
            return false;
          }),
      { timeout: 8_000 },
    )
    .toBe(true);
});

test("imports files with upper-case endings and images with a scene", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const scene = JSON.stringify({
    type: "excalidraw",
    version: 2,
    elements: [rectangle("imported")],
    appState: {},
    files: {},
  });
  await page.goto("/");
  const svg = await (async () => {
    const drawing = await create(request, {
      elements: [rectangle("embedded")] as any,
    });
    await openEditor(page, drawing.id);
    return page.evaluate(async () => {
      const path = "/node_modules/.vite/deps/@excalidraw_excalidraw.js";
      const { exportScene } = await import(/* @vite-ignore */ path);
      const editor = (window as any).__EXCALIDASH_EXCALIDRAW_API__;
      const element = await exportScene({
        type: "svg",
        data: {
          elements: editor.getSceneElements(),
          appState: { exportEmbedScene: true },
          files: {},
        },
        config: { embedScene: true },
      });
      return element.outerHTML as string;
    });
  })();
  await page.goto("/");
  await page.locator("#dashboard-import").setInputFiles([
    {
      name: `Upper ${stamp}.EXCALIDRAW`,
      mimeType: "application/json",
      buffer: Buffer.from(scene),
    },
    {
      name: `Image ${stamp}.excalidraw.svg`,
      mimeType: "image/svg+xml",
      buffer: Buffer.from(svg),
    },
  ]);
  const found = async () => {
    const drawings = await listDrawings(request, { search: String(stamp) });
    drawingIds.push(...drawings.map(({ id }) => id));
    return drawings.map(({ name }) => name).sort();
  };
  await expect.poll(found).toEqual([`Image ${stamp}`, `Upper ${stamp}`]);
});

test("a drawing deleted elsewhere can be left", async ({ page, request }) => {
  const drawing = await create(request);
  await openEditor(page, drawing.id);
  await request.delete(`${API_URL}/drawings/${drawing.id}`);
  await deleteDrawing(request, drawing.id).catch(() => undefined);
  await insertElement(page, "late");
  page.on("dialog", (dialog) => void dialog.accept());
  await page.locator("header button").first().click();
  await expect(page.getByPlaceholder("Search drawings...")).toBeVisible();
});
