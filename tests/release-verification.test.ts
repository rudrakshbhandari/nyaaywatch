import { createServer, type Server } from "node:http";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildLadakhTestSnapshot,
  buildPunjabTestSnapshot,
  createTestApp,
  createTestContext,
  insertPublishedSnapshot,
  seedTestHighCourtSnapshot,
  seedTestSnapshot,
  seedTestSupremeCourtSnapshot,
} from "./helpers.js";
import { verifyPublicRelease } from "../src/dev/release-verification.js";

vi.setConfig({ testTimeout: 15_000 });

describe("verifyPublicRelease", () => {
  const pools: Array<{ end: () => Promise<void> }> = [];
  const servers: Server[] = [];

  async function listen(server: Server) {
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }
    return `http://127.0.0.1:${address.port}`;
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    while (servers.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const server = servers.pop();
        server?.close((error) => (error ? reject(error) : resolve()));
      });
    }

    while (pools.length > 0) {
      await pools.pop()?.end();
    }
  });

  it("verifies the public hostname, metadata parity, and operator auth boundary", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    await seedTestSnapshot(context.service);
    const app = createTestApp(context.config, context.service);
    const baseUrl = await listen(createServer(app));

    const result = await verifyPublicRelease(baseUrl);

    expect(result.health.stateCode).toBe("HP");
    expect(result.target.stateCode).toBe("HP");
    expect(result.districtCount).toBe(12);
    expect(result.trendCount).toBeGreaterThan(0);
    expect(result.csvMetadataParity).toBe(true);
    expect(result.publicDataCacheProtected).toBe(true);
    expect(result.operatorAuthProtected).toBe(true);
    expect(result.snapshot.methodologyVersion).toBe("2026.04-alpha");
  });

  it("verifies state-scoped Punjab public routes once Punjab is published", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    await seedTestSnapshot(context.service);
    await insertPublishedSnapshot(context.pool, {
      publicationId: "publication_pb_release_verify",
      snapshotId: "snapshot_pb_release_verify",
      runId: "run_pb_release_verify",
      stateCode: "PB",
      payload: buildPunjabTestSnapshot(),
    });

    const app = createTestApp(context.config, context.service, context.publicServices);
    const baseUrl = await listen(createServer(app));

    const result = await verifyPublicRelease(baseUrl, { stateSlug: "punjab" });

    expect(result.target.stateCode).toBe("PB");
    expect(result.target.stateSlug).toBe("punjab");
    expect(result.snapshot.methodologyVersion).toBe("2026.04-alpha");
    expect(result.districtCount).toBe(3);
    expect(result.trendCount).toBeGreaterThan(0);
    expect(result.csvMetadataParity).toBe(true);
    expect(result.publicDataCacheProtected).toBe(true);
  });

  it("verifies Union Territory public routes once Ladakh is published", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    await seedTestSnapshot(context.service);
    await insertPublishedSnapshot(context.pool, {
      publicationId: "publication_la_release_verify",
      snapshotId: "snapshot_la_release_verify",
      runId: "run_la_release_verify",
      stateCode: "LA",
      payload: buildLadakhTestSnapshot(),
    });

    const app = createTestApp(context.config, context.service, context.publicServices);
    const baseUrl = await listen(createServer(app));

    const result = await verifyPublicRelease(baseUrl, { stateSlug: "ladakh" });

    expect(result.target.stateCode).toBe("LA");
    expect(result.target.stateSlug).toBe("ladakh");
    expect(result.snapshot.methodologyVersion).toBe("2026.04-alpha");
    expect(result.districtCount).toBe(2);
    expect(result.trendCount).toBeGreaterThan(0);
    expect(result.csvMetadataParity).toBe(true);
    expect(result.publicDataCacheProtected).toBe(true);
  });

  it("verifies public High Court and Supreme Court release targets", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    await seedTestSnapshot(context.service);
    await seedTestHighCourtSnapshot(context.highCourtServices.HPHC!);
    await seedTestSupremeCourtSnapshot(context.supremeCourtService);

    const app = createTestApp(
      context.config,
      context.service,
      context.publicServices,
      context.highCourtServices,
      context.supremeCourtService,
    );
    const baseUrl = await listen(createServer(app));

    const highCourt = await verifyPublicRelease(baseUrl, { highCourtSlug: "himachal" });
    const supremeCourt = await verifyPublicRelease(baseUrl, { supremeCourt: true });

    expect(highCourt.target).toMatchObject({
      tier: "high_court",
      courtCode: "HPHC",
      courtSlug: "himachal",
      operatorAuthPath: "/operator/high-courts/himachal/publications",
    });
    expect(highCourt.districtCount).toBeNull();
    expect(highCourt.trendCount).toBeGreaterThan(0);
    expect(highCourt.csvMetadataParity).toBeNull();
    expect(highCourt.publicDataCacheProtected).toBe(true);
    expect(highCourt.operatorAuthProtected).toBe(true);

    expect(supremeCourt.target).toMatchObject({
      tier: "supreme_court",
      courtCode: "SCI",
      courtSlug: "supreme-court",
      operatorAuthPath: "/operator/supreme-court/publications",
    });
    expect(supremeCourt.districtCount).toBeNull();
    expect(supremeCourt.trendCount).toBeGreaterThan(0);
    expect(supremeCourt.csvMetadataParity).toBeNull();
    expect(supremeCourt.publicDataCacheProtected).toBe(true);
    expect(supremeCourt.operatorAuthProtected).toBe(true);
  });

  it("retries transient public endpoint failures before failing the release check", async () => {
    const trends = vi.fn(trendsResponse).mockImplementationOnce(() => new Response("temporary edge error", { status: 500 }));
    mockPublicFetch(trends);

    const result = await verifyPublicRelease("https://nyaaywatch.in");
    expect(result.trendCount).toBe(1);
    expect(trends).toHaveBeenCalledTimes(2);
  });

  it.each([
    { status: 404, body: "missing", error: /received 404/ },
    { status: 401, body: "unauthorized", error: /received 401/ },
    { status: 200, body: "{", error: /JSON/ },
  ])("does not retry permanent HTTP or parse errors ($status)", async ({ status, body, error }) => {
    const request = vi.spyOn(global, "fetch").mockImplementation(async () =>
      new Response(body, { status, headers: { "content-type": status === 200 ? "application/json" : "text/plain" } }),
    );
    await expect(verifyPublicRelease("https://example.test")).rejects.toThrow(error);
    expect(request.mock.calls.filter(([url]) => url === "https://example.test/health")).toHaveLength(1);
  });

  it("retries transient public endpoint body read failures before failing the release check", async () => {
    const trends = vi.fn(trendsResponse).mockImplementationOnce(() => {
      const response = trendsResponse();
      vi.spyOn(response, "json").mockRejectedValueOnce(new Error("The operation was aborted due to timeout"));
      return response;
    });
    mockPublicFetch(trends);

    const result = await verifyPublicRelease("https://nyaaywatch.in");
    expect(result.trendCount).toBe(1);
    expect(trends).toHaveBeenCalledTimes(2);
  });

  it("keeps endpoint detail when transient public endpoint failures persist", async () => {
    mockPublicFetch(() => new Response("persistent edge error", { status: 500 }));

    await expect(verifyPublicRelease("https://nyaaywatch.in")).rejects.toThrow(
      "Expected https://nyaaywatch.in/v1/trends to return 200, received 500: persistent edge error",
    );
  });

  it("fails when release metadata drifts between public endpoints", async () => {
    const baseUrl = await listen(releaseServer({
      trendsSnapshot: { ...snapshot, publishedAt: "2026-04-16T04:44:05.159Z", freshnessDays: 6 },
    }));
    await expect(verifyPublicRelease(baseUrl)).rejects.toThrow("Snapshot metadata mismatch for trends.");
  });

  it("fails when public data endpoints remain cacheable", async () => {
    const baseUrl = await listen(releaseServer({ cacheControl: "public, max-age=600" }));
    await expect(verifyPublicRelease(baseUrl)).rejects.toThrow(
      "public data page is missing a no-store Cache-Control header.",
    );
  });

  it("retries csv parity once and succeeds if the second districts.csv fetch is consistent", async () => {
    const csv = vi.fn(() => ({ body: currentCsv })).mockReturnValueOnce({ body: staleCsv });
    const baseUrl = await listen(releaseServer({ csv }));

    const result = await verifyPublicRelease(baseUrl, { csvParityRetryDelayMs: 0 });
    expect(result.csvMetadataParity).toBe(true);
    expect(csv).toHaveBeenCalledTimes(2);
  });

  it("fails when the retried districts.csv is parity-consistent but no longer cache-protected", async () => {
    const csv = vi.fn(() => ({ body: currentCsv, cacheControl: "public, max-age=600" }))
      .mockReturnValueOnce({ body: staleCsv, cacheControl: noStore });
    const baseUrl = await listen(releaseServer({ csv }));

    await expect(verifyPublicRelease(baseUrl, { csvParityRetryDelayMs: 0 })).rejects.toThrow(
      "district CSV is missing a no-store Cache-Control header.",
    );
    expect(csv).toHaveBeenCalledTimes(2);
  });

  it("fails after the csv parity retry if the second districts.csv fetch is still mismatched", async () => {
    const csv = vi.fn(() => ({ body: staleCsv }));
    const baseUrl = await listen(releaseServer({ csv }));

    await expect(verifyPublicRelease(baseUrl, { csvParityRetryDelayMs: 0 })).rejects.toThrow(
      "District CSV publication metadata does not match the public API snapshot.",
    );
    expect(csv).toHaveBeenCalledTimes(2);
  });
});

const snapshot = {
  stateCode: "HP",
  stateName: "Himachal Pradesh",
  sourceName: "NJDG",
  sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
  publishedAt: "2026-04-15T04:44:05.159Z",
  methodologyVersion: "2026.04-alpha",
  qualityState: "complete",
  freshnessDays: 5,
  sourceAttribution: "NJDG",
};
const trends = [{ snapshotDate: "2026-04-10T00:00:00.000Z", pendingCases: 1, disposalRate: 1 }];
const noStore = "no-store, max-age=0, must-revalidate";
const dataPage = "<html><body>data</body></html>";
const csvHeader = "snapshot_date,published_at,methodology_version,district_id\n";
const currentCsv = csvHeader + "2026-04-10T00:00:00.000Z,2026-04-15T04:44:05.159Z,2026.04-alpha,kangra\n";
const staleCsv = csvHeader + "2026-04-09T00:00:00.000Z,2026-04-14T00:00:00.000Z,2026.04-alpha,kangra\n";

const jsonRoutes = new Map<string, unknown>([
  ["/health", { ok: true, region: "centralindia", stateCode: "HP" }],
  ["/v1/stats/himachal", {
    snapshot,
    stats: { pendingCases: 1, disposalRate: 1, medianCaseAgeDays: 1, flaggedDistricts: 1 },
  }],
  ["/v1/districts", { snapshot, districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }] }],
  ["/operator/publications", { error: "Operator token required." }],
]);

function releaseServer({
  trendsSnapshot = snapshot,
  cacheControl = noStore,
  csv = () => ({ body: currentCsv }),
}: {
  trendsSnapshot?: typeof snapshot;
  cacheControl?: string;
  csv?: () => { body: string; cacheControl?: string };
}) {
  return createServer((request, response) => {
    const path = request.url ?? "/";
    if (path === "/data") {
      response.writeHead(200, { "content-type": "text/html", "cache-control": cacheControl });
      response.end(dataPage);
    } else if (path === "/data/districts.csv") {
      const result = csv();
      response.writeHead(200, { "content-type": "text/csv", "cache-control": result.cacheControl ?? cacheControl });
      response.end(result.body);
    } else if (path === "/v1/trends" || jsonRoutes.has(path)) {
      const payload = path === "/v1/trends" ? { snapshot: trendsSnapshot, trends } : jsonRoutes.get(path);
      response.writeHead(path === "/operator/publications" ? 401 : 200, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    } else {
      response.writeHead(404).end("not found");
    }
  });
}

function trendsResponse() {
  return jsonResponse({ snapshot, trends });
}

function mockPublicFetch(fetchTrends: () => Response) {
  vi.spyOn(global, "fetch").mockImplementation(async (input) => {
    const path = new URL(String(input)).pathname;
    if (path === "/v1/trends") {
      return fetchTrends();
    }
    if (path === "/data") {
      return new Response(dataPage, { headers: { "content-type": "text/html", "cache-control": noStore } });
    }
    if (path === "/data/districts.csv") {
      return new Response(currentCsv, { headers: { "content-type": "text/csv", "cache-control": noStore } });
    }
    if (jsonRoutes.has(path)) {
      return jsonResponse(jsonRoutes.get(path), path === "/operator/publications" ? 401 : 200);
    }
    return new Response("not found", { status: 404 });
  });
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}
