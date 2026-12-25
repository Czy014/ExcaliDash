import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import express from "express";
import request from "supertest";
import { z } from "zod";
import type { PrismaClient } from "../generated/client";
import { registerDrawingCreateUpdateRoutes } from "../routes/dashboard/drawingCreateUpdateRoutes";
import { registerDrawingReadRoutes } from "../routes/dashboard/drawingReadRoutes";
import type { DrawingRouteContext } from "../routes/dashboard/drawingRouteContext";
import { cleanupTestDb, getTestPrisma, setupTestDb } from "./testUtils";
import { WORKSPACE_USER_ID } from "../middleware/workspace";

describe("HTTP scene persistence", () => {
  let prisma: PrismaClient;
  let ownerId: string;
  let app: express.Express;

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    const owner = await prisma.user.create({
      data: {
        id: WORKSPACE_USER_ID,
        email: "saved-scene@test.local",
        passwordHash: "unused",
        name: "Owner",
      },
    });
    ownerId = owner.id;
    app = express();
    app.use(express.json());
    const context = {
      prisma,
      asyncHandler: (handler) => (req, res, next) => {
        void handler(req, res, next).catch(next);
      },
      parseJsonField: (raw, fallback) => (raw ? JSON.parse(raw) : fallback),
      drawingUpdateSchema: z.object({
        elements: z.array(z.any()).optional(),
        files: z.record(z.string(), z.any()).optional(),
        preview: z.string().optional(),
        version: z.number().optional(),
        skipSnapshot: z.boolean().optional(),
      }),
      invalidateDrawingsCache: vi.fn(),
      config: { nodeEnv: "test" },
      internDrawingFiles: async (files) => files,
    } as DrawingRouteContext;
    registerDrawingCreateUpdateRoutes(app, context);
    registerDrawingReadRoutes(app, context);
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    await cleanupTestDb(prisma);
  });
  afterAll(async () => prisma.$disconnect());

  const createDrawing = () =>
    prisma.drawing.create({
      data: {
        userId: ownerId,
        name: "Saved scene",
        elements: JSON.stringify([{ id: "earlier", version: 1 }]),
        appState: "{}",
        files: JSON.stringify({
          earlierImage: { dataURL: "https://example.test/earlier.png" },
        }),
        version: 3,
      },
    });

  it("returns the committed scene and merged files without a collaboration server", async () => {
    const drawing = await createDrawing();
    const elements = [
      { id: "earlier", version: 1 },
      { id: "new", version: 1 },
    ];
    const response = await request(app)
      .put(`/drawings/${drawing.id}`)
      .send({
        elements,
        files: { newImage: { dataURL: "https://example.test/new.png" } },
        version: 3,
      });
    expect(response.status).toBe(200);
    expect(response.body.version).toBe(4);
    expect(response.body.elements).toEqual(elements);
    const saved = await prisma.drawing.findUniqueOrThrow({
      where: { id: drawing.id },
    });
    expect(JSON.parse(saved.elements)).toEqual(elements);
    expect(response.body.files).toHaveProperty("earlierImage");
    expect(response.body.files).toHaveProperty("newImage");
  });

  it("rejects a stale version without changing the saved scene", async () => {
    const drawing = await createDrawing();
    await request(app)
      .put(`/drawings/${drawing.id}`)
      .send({ elements: [{ id: "stale" }], version: 2 })
      .expect(409);
    const saved = await prisma.drawing.findUniqueOrThrow({
      where: { id: drawing.id },
    });
    expect(saved.version).toBe(3);
    expect(JSON.parse(saved.elements)).toEqual([{ id: "earlier", version: 1 }]);
  });

  it("does not change the scene version for preview-only updates", async () => {
    const drawing = await createDrawing();
    await request(app)
      .put(`/drawings/${drawing.id}`)
      .send({ preview: "<svg></svg>" })
      .expect(200);
    const saved = await prisma.drawing.findUniqueOrThrow({
      where: { id: drawing.id },
    });
    expect(saved.version).toBe(3);
    expect(saved.preview).toBe("<svg></svg>");
  });
  it("allows at most one of two simultaneous saves based on the same version", async () => {
    const drawing = await createDrawing();
    const responses = await Promise.all(
      ["a", "b"].map((id) =>
        request(app)
          .put(`/drawings/${drawing.id}`)
          .send({ elements: [{ id }], version: 3 }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const winner = responses.find((response) => response.status === 200)!;
    const loser = responses.find((response) => response.status === 409)!;
    expect(loser.body.code).toBe("VERSION_CONFLICT");
    const saved = await prisma.drawing.findUniqueOrThrow({
      where: { id: drawing.id },
    });
    expect(JSON.parse(saved.elements)).toEqual(winner.body.elements);
    expect(saved.version).toBe(4);
  });

  it("reports the current version without the scene", async () => {
    const drawing = await createDrawing();
    const response = await request(app)
      .get(`/drawings/${drawing.id}/version`)
      .expect(200);
    expect(response.body).toEqual({ version: 3 });
    await request(app).get("/drawings/missing/version").expect(404);
  });

  it("returns only the new version when the client asks for a minimal reply", async () => {
    const drawing = await createDrawing();
    const response = await request(app)
      .put(`/drawings/${drawing.id}`)
      .set("Prefer", "return=minimal")
      .send({ elements: [{ id: "new" }], version: 3 })
      .expect(200);
    expect(Object.keys(response.body).sort()).toEqual([
      "id",
      "updatedAt",
      "version",
    ]);
    expect(response.body.version).toBe(4);
  });

  it("skips a history entry only for a versioned save that asks for it", async () => {
    const drawing = await createDrawing();
    const save = (body: object) =>
      request(app)
        .put(`/drawings/${drawing.id}`)
        .send({ elements: [{ id: "new" }], ...body });
    const versions = async () =>
      (
        await prisma.drawingSnapshot.findMany({
          where: { drawingId: drawing.id },
          orderBy: { version: "asc" },
        })
      ).map(({ version }) => version);
    await save({ version: 3 }).expect(200);
    await save({ version: 4, skipSnapshot: true }).expect(200);
    expect(await versions()).toEqual([3]);
    // A stale save is still rejected, and an unversioned one still recorded.
    await save({ version: 4, skipSnapshot: true }).expect(409);
    await save({ skipSnapshot: true }).expect(200);
    expect(await versions()).toEqual([3, 5]);
  });
});
