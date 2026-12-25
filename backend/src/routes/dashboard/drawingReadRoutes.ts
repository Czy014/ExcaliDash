import { WORKSPACE_USER_ID } from "../../middleware/workspace";
import express from "express";
import { toPublicTrashCollectionId } from "./trash";
import type { DrawingRouteContext } from "./drawingRouteContext";

export const registerDrawingReadRoutes = (
  app: express.Express,
  context: DrawingRouteContext,
) => {
  const { prisma, asyncHandler, parseJsonField } = context;
  // Open editors poll this to notice saves made elsewhere, so it must not read
  // the scene, files or preview columns.
  app.get(
    "/drawings/:id/version",
    asyncHandler(async (req, res) => {
      const drawing = await prisma.drawing.findFirst({
        where: { id: req.params.id, userId: WORKSPACE_USER_ID },
        select: { version: true },
      });
      if (!drawing) return res.status(404).json({ error: "Drawing not found" });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ version: drawing.version });
    }),
  );

  app.get(
    "/drawings/:id",
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const drawing = await prisma.drawing.findFirst({
        where: { id, userId: WORKSPACE_USER_ID },
      });
      if (!drawing) {
        return res.status(404).json({
          error: "Drawing not found",
          message: "Drawing does not exist",
        });
      }

      return res.json({
        ...drawing,
        collectionId: toPublicTrashCollectionId(
          drawing.collectionId,
          WORKSPACE_USER_ID,
        ),
        elements: parseJsonField(drawing.elements, []),
        appState: parseJsonField(drawing.appState, {}),
        files: parseJsonField(drawing.files, {}),
        accessLevel: "owner",
      });
    }),
  );
};
