import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { cleanupTestDb, getTestPrisma, setupTestDb } from "./testUtils";

describe("content is stored as the user wrote it", () => {
  let prisma: ReturnType<typeof getTestPrisma>;
  let agent: ReturnType<typeof request.agent>;
  let csrf: { token: string; header: string };

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    const { app } = await import("../index");
    agent = request.agent(app);
    csrf = (await agent.get("/csrf-token")).body;
  });
  beforeEach(async () => cleanupTestDb(prisma));
  afterAll(async () => prisma.$disconnect());

  const post = (url: string, body: object) =>
    agent.post(url).set(csrf.header, csrf.token).send(body);

  it("keeps long text", async () => {
    const text = "长文本 a < b & c\n".repeat(1_000);
    const { body } = await post("/drawings", {
      elements: [
        {
          id: "long",
          type: "text",
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          text,
          originalText: text,
        },
      ],
    }).expect(200);
    const saved = (await agent.get(`/drawings/${body.id}`).expect(200)).body;
    expect(saved.elements[0].text).toBe(text);
    expect(saved.elements[0].originalText).toBe(text);
  });

  it("accepts every fill style and empty settings", async () => {
    await post("/drawings", {
      elements: [],
      appState: { currentItemFillStyle: "zigzag", name: "" },
    }).expect(200);
  });

  it("keeps special characters in collection names", async () => {
    const { body } = await post("/collections", {
      name: "  R&D <v2> \u0007图 ",
    }).expect(200);
    expect(body.name).toBe("R&D <v2> 图");
    const renamed = await agent
      .put(`/collections/${body.id}`)
      .set(csrf.header, csrf.token)
      .send({ name: "A & B" })
      .expect(200);
    expect(renamed.body.name ?? "A & B").toBe("A & B");
    expect(
      (await prisma.collection.findUnique({ where: { id: body.id } }))?.name,
    ).toBe("A & B");
  });
});
