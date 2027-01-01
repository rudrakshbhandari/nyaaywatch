import request from "supertest";
import satori from "satori";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  buildPunjabTestSnapshot,
  createTestApp,
  createTestContext,
  insertPublishedSnapshot,
  seedTestHighCourtSnapshot,
  seedTestSnapshot,
  seedTestSupremeCourtSnapshot,
} from "./helpers.js";

// Inspect the labels handed to the real renderer as well as the PNG dimensions.
vi.mock("satori", { spy: true });

describe("share cards", () => {
  let context: Awaited<ReturnType<typeof createTestContext>>;
  let app: ReturnType<typeof createTestApp>;

  beforeAll(async () => {
    context = await createTestContext();
    const { config, service, publicServices, highCourtServices, supremeCourtService, pool } = context;
    const hp = await seedTestSnapshot(service);
    const pb = buildPunjabTestSnapshot();
    pb.snapshot.publishedAt = hp.snapshot.payload.snapshot.publishedAt;
    pb.districts[0].districtId = "kangra";
    pb.districts[0].filedLastMonthCases = 0;
    await insertPublishedSnapshot(pool, {
      stateCode: "PB", payload: pb, snapshotId: "pb", publicationId: "pub", runId: "run",
    });
    await seedTestHighCourtSnapshot(highCourtServices.HPHC!);
    await seedTestSupremeCourtSnapshot(supremeCourtService);
    app = createTestApp(config, service, publicServices, highCourtServices, supremeCourtService);
  });

  afterAll(async () => { await context.pool.end(); });

  async function card(path: string, square = false, target = app) {
    vi.mocked(satori).mockClear();
    const { body } = await request(target).get(path)
      .expect(200)
      .expect("Content-Type", /image\/png/)
      .expect("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
    expect([body.readUInt32BE(16), body.readUInt32BE(20)]).toEqual(square ? [1080, 1080] : [1200, 630]);
    expect(satori).toHaveBeenCalledOnce();
    return JSON.stringify(vi.mocked(satori).mock.calls[0][0]);
  }

  it("renders the home alias separately from the Himachal Pradesh landscape card", async () => {
    const home = await card("/og/home.png");
    expect(home).toContain("HIMACHAL PRADESH");
    expect(await card("/og/state/himachal-pradesh.png")).toEqual(home);
    await request(app).get("/og/home-square.png").expect(404);
  });

  it.each(["/og/state/punjab-square.png", "/og/district/shimla-square.png"])(
    "does not mark a failed render as a cacheable PNG for %s",
    async (path) => {
      vi.mocked(satori).mockRejectedValueOnce(new Error("render failed"));
      const response = await request(app).get(path).expect(500);
      expect(response.headers["cache-control"] ?? "").not.toMatch(/public/);
      expect(response.headers["content-type"]).not.toBe("image/png");
    },
  );

  it("keeps square variants distinct from landscape IDs", async () => {
    await card("/og/state/himachal-pradesh-square.png", true);
    await card("/og/district/kangra-square.png", true);
    await card("/og/state/punjab/district/kangra-square.png", true);
  });

  it("scopes district page images and cache entries even for matching IDs and publication times", async () => {
    const page = await request(app).get("/states/punjab/districts/kangra").expect(200);
    expect(page.text).toContain("/og/state/punjab/district/kangra.png");
    expect(await card("/og/district/kangra.png")).toContain("HIMACHAL PRADESH");
    const district = await card("/og/state/punjab/district/kangra.png");
    expect(district).toContain("Ludhiana");
    expect(district).toContain("N/A");
    await request(app).get("/og/state/unknown/district/kangra.png").expect(404);
  });

  it("uses only published lower-court snapshots when the Supreme Court is absent", async () => {
    const { config, service } = context;
    const fallback = createTestApp(config, service, { HP: service, PB: undefined });
    const path = "/og/national.png";
    expect(await card(path, false, fallback)).toContain("1 STATES & UNION TERRITORIES PUBLISHED");
    await request(fallback).get(path).expect(200);
    expect(satori).toHaveBeenCalledOnce();

    vi.spyOn(service, "getPublishedSnapshot").mockResolvedValueOnce(null);
    await request(fallback).get(path).expect(404);
  });

  it("identifies the court tier and does not turn missing filings into a zero rate", async () => {
    const hc = context.highCourtServices.HPHC!;
    const sc = context.supremeCourtService;
    const high = (await hc.getPublishedSnapshot())!;
    const supreme = (await sc.getPublishedSnapshot())!;
    high.payload.stats.institutedLastMonthTotalCases = 0;
    supreme.payload.stats.institutedLastMonthTotalCases = 0;
    vi.spyOn(hc, "getPublishedSnapshot").mockResolvedValueOnce(high);
    vi.spyOn(sc, "getPublishedSnapshot").mockResolvedValueOnce(supreme);
    const highCard = await card("/og/high-court/himachal.png");
    expect(highCard).toContain("HIGH COURT");
    expect(highCard).toContain("N/A");
    const supremeCard = await card("/og/supreme-court.png");
    expect(supremeCard).toContain("SUPREME COURT");
    expect(supremeCard).not.toContain("HIGH COURT");
    expect(supremeCard).toContain("N/A");
    expect(await card("/og/national.png")).toContain("SUPREME COURT OF INDIA");
    expect(await card("/og/state/punjab.png")).toContain("N/A");
  });
});
