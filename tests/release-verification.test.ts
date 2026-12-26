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

  afterEach(async () => {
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
    const server = createServer(app);
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    const result = await verifyPublicRelease(`http://127.0.0.1:${address.port}`);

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
    const server = createServer(app);
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    const result = await verifyPublicRelease(`http://127.0.0.1:${address.port}`, { stateSlug: "punjab" });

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
    const server = createServer(app);
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    const result = await verifyPublicRelease(`http://127.0.0.1:${address.port}`, { stateSlug: "ladakh" });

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
    const server = createServer(app);
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    const baseUrl = `http://127.0.0.1:${address.port}`;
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
    const originalFetch = global.fetch;
    let trendsAttempts = 0;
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

    global.fetch = vi.fn(async (input) => {
      const url = String(input);
      const path = new URL(url).pathname;
      if (path === "/health") {
        return jsonResponse({ ok: true, region: "centralindia", stateCode: "HP" });
      }
      if (path === "/v1/stats/himachal") {
        return jsonResponse({
          snapshot,
          stats: {
            pendingCases: 1,
            disposalRate: 1,
            medianCaseAgeDays: 1,
            flaggedDistricts: 1,
          },
        });
      }
      if (path === "/v1/districts") {
        return jsonResponse({
          snapshot,
          districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }],
        });
      }
      if (path === "/v1/trends") {
        trendsAttempts += 1;
        if (trendsAttempts === 1) {
          return new Response("temporary edge error", { status: 500, headers: { "content-type": "text/plain" } });
        }
        return jsonResponse({
          snapshot,
          trends: [{ snapshotDate: "2026-04-10T00:00:00.000Z", pendingCases: 1, disposalRate: 1 }],
        });
      }
      if (path === "/operator/publications") {
        return jsonResponse({ error: "Operator token required." }, 401);
      }
      if (path === "/data") {
        return new Response("<html><body>data</body></html>", {
          status: 200,
          headers: {
            "content-type": "text/html",
            "cache-control": "no-store, max-age=0, must-revalidate",
          },
        });
      }
      if (path === "/data/districts.csv") {
        return new Response(
          "snapshot_date,published_at,methodology_version,district_id\n2026-04-10T00:00:00.000Z,2026-04-15T04:44:05.159Z,2026.04-alpha,kangra\n",
          {
            status: 200,
            headers: {
              "content-type": "text/csv",
              "cache-control": "no-store, max-age=0, must-revalidate",
            },
          },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    try {
      const result = await verifyPublicRelease("https://nyaaywatch.in");

      expect(result.trendCount).toBe(1);
      expect(trendsAttempts).toBe(2);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it.each([
    { status: 404, body: "missing", error: /received 404/ },
    { status: 401, body: "unauthorized", error: /received 401/ },
    { status: 200, body: "{", error: /JSON/ },
  ])("does not retry permanent HTTP or parse errors ($status)", async ({ status, body, error }) => {
    const request = vi.spyOn(global, "fetch").mockImplementation(async () =>
      new Response(body, { status, headers: { "content-type": status === 200 ? "application/json" : "text/plain" } }),
    );
    try {
      await expect(verifyPublicRelease("https://example.test")).rejects.toThrow(error);
      expect(request.mock.calls.filter(([url]) => url === "https://example.test/health")).toHaveLength(1);
    } finally {
      request.mockRestore();
    }
  });

  it("retries transient public endpoint body read failures before failing the release check", async () => {
    const originalFetch = global.fetch;
    let trendsAttempts = 0;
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

    global.fetch = vi.fn(async (input) => {
      const url = String(input);
      const path = new URL(url).pathname;
      if (path === "/health") {
        return jsonResponse({ ok: true, region: "centralindia", stateCode: "HP" });
      }
      if (path === "/v1/stats/himachal") {
        return jsonResponse({
          snapshot,
          stats: {
            pendingCases: 1,
            disposalRate: 1,
            medianCaseAgeDays: 1,
            flaggedDistricts: 1,
          },
        });
      }
      if (path === "/v1/districts") {
        return jsonResponse({
          snapshot,
          districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }],
        });
      }
      if (path === "/v1/trends") {
        trendsAttempts += 1;
        const response = jsonResponse({
          snapshot,
          trends: [{ snapshotDate: "2026-04-10T00:00:00.000Z", pendingCases: 1, disposalRate: 1 }],
        });
        if (trendsAttempts === 1) {
          vi.spyOn(response, "json").mockRejectedValueOnce(new Error("The operation was aborted due to timeout"));
        }
        return response;
      }
      if (path === "/operator/publications") {
        return jsonResponse({ error: "Operator token required." }, 401);
      }
      if (path === "/data") {
        return new Response("<html><body>data</body></html>", {
          status: 200,
          headers: {
            "content-type": "text/html",
            "cache-control": "no-store, max-age=0, must-revalidate",
          },
        });
      }
      if (path === "/data/districts.csv") {
        return new Response(
          "snapshot_date,published_at,methodology_version,district_id\n2026-04-10T00:00:00.000Z,2026-04-15T04:44:05.159Z,2026.04-alpha,kangra\n",
          {
            status: 200,
            headers: {
              "content-type": "text/csv",
              "cache-control": "no-store, max-age=0, must-revalidate",
            },
          },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    try {
      const result = await verifyPublicRelease("https://nyaaywatch.in");

      expect(result.trendCount).toBe(1);
      expect(trendsAttempts).toBe(2);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("keeps endpoint detail when transient public endpoint failures persist", async () => {
    const originalFetch = global.fetch;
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

    global.fetch = vi.fn(async (input) => {
      const url = String(input);
      const path = new URL(url).pathname;
      if (path === "/health") {
        return jsonResponse({ ok: true, region: "centralindia", stateCode: "HP" });
      }
      if (path === "/v1/stats/himachal") {
        return jsonResponse({
          snapshot,
          stats: {
            pendingCases: 1,
            disposalRate: 1,
            medianCaseAgeDays: 1,
            flaggedDistricts: 1,
          },
        });
      }
      if (path === "/v1/districts") {
        return jsonResponse({
          snapshot,
          districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }],
        });
      }
      if (path === "/v1/trends") {
        return new Response("persistent edge error", { status: 500, headers: { "content-type": "text/plain" } });
      }
      if (path === "/operator/publications") {
        return jsonResponse({ error: "Operator token required." }, 401);
      }
      if (path === "/data") {
        return new Response("<html><body>data</body></html>", {
          status: 200,
          headers: {
            "content-type": "text/html",
            "cache-control": "no-store, max-age=0, must-revalidate",
          },
        });
      }
      if (path === "/data/districts.csv") {
        return new Response(
          "snapshot_date,published_at,methodology_version,district_id\n2026-04-10T00:00:00.000Z,2026-04-15T04:44:05.159Z,2026.04-alpha,kangra\n",
          {
            status: 200,
            headers: {
              "content-type": "text/csv",
              "cache-control": "no-store, max-age=0, must-revalidate",
            },
          },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    try {
      await expect(verifyPublicRelease("https://nyaaywatch.in")).rejects.toThrow(
        "Expected https://nyaaywatch.in/v1/trends to return 200, received 500: persistent edge error",
      );
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("fails when release metadata drifts between public endpoints", async () => {
    const server = createServer((_request, response) => {
      const path = _request.url ?? "/";
      if (path === "/health") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ ok: true, region: "centralindia", stateCode: "HP" }));
        return;
      }

      if (path === "/v1/stats/himachal") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            snapshot: {
              stateCode: "HP",
              stateName: "Himachal Pradesh",
              sourceName: "NJDG",
              sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
              publishedAt: "2026-04-15T04:44:05.159Z",
              methodologyVersion: "2026.04-alpha",
              qualityState: "complete",
              freshnessDays: 5,
              sourceAttribution: "NJDG",
            },
            stats: {
              pendingCases: 1,
              disposalRate: 1,
              medianCaseAgeDays: 1,
              flaggedDistricts: 1,
            },
          }),
        );
        return;
      }

      if (path === "/v1/districts") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            snapshot: {
              stateCode: "HP",
              stateName: "Himachal Pradesh",
              sourceName: "NJDG",
              sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
              publishedAt: "2026-04-15T04:44:05.159Z",
              methodologyVersion: "2026.04-alpha",
              qualityState: "complete",
              freshnessDays: 5,
              sourceAttribution: "NJDG",
            },
            districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }],
          }),
        );
        return;
      }

      if (path === "/v1/trends") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            snapshot: {
              stateCode: "HP",
              stateName: "Himachal Pradesh",
              sourceName: "NJDG",
              sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
              publishedAt: "2026-04-16T04:44:05.159Z",
              methodologyVersion: "2026.04-alpha",
              qualityState: "complete",
              freshnessDays: 6,
              sourceAttribution: "NJDG",
            },
            trends: [{ snapshotDate: "2026-04-10T00:00:00.000Z", pendingCases: 1, disposalRate: 1 }],
          }),
        );
        return;
      }

      if (path === "/operator/publications") {
        response.statusCode = 401;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ error: "Operator token required." }));
        return;
      }

      if (path === "/data") {
        response.setHeader("content-type", "text/html");
        response.setHeader("cache-control", "no-store, max-age=0, must-revalidate");
        response.end("<html><body>data</body></html>");
        return;
      }

      if (path === "/data/districts.csv") {
        response.setHeader("content-type", "text/csv");
        response.setHeader("cache-control", "no-store, max-age=0, must-revalidate");
        response.end(
          "snapshot_date,published_at,methodology_version,district_id\n2026-04-10T00:00:00.000Z,2026-04-15T04:44:05.159Z,2026.04-alpha,kangra\n",
        );
        return;
      }

      response.statusCode = 404;
      response.end("not found");
    });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    await expect(verifyPublicRelease(`http://127.0.0.1:${address.port}`)).rejects.toThrow(
      "Snapshot metadata mismatch for trends.",
    );
  });

  it("fails when public data endpoints remain cacheable", async () => {
    const server = createServer((_request, response) => {
      const path = _request.url ?? "/";
      if (path === "/health") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ ok: true, region: "centralindia", stateCode: "HP" }));
        return;
      }

      if (path === "/v1/stats/himachal") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            snapshot: {
              stateCode: "HP",
              stateName: "Himachal Pradesh",
              sourceName: "NJDG",
              sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
              publishedAt: "2026-04-15T04:44:05.159Z",
              methodologyVersion: "2026.04-alpha",
              qualityState: "complete",
              freshnessDays: 5,
              sourceAttribution: "NJDG",
            },
            stats: {
              pendingCases: 1,
              disposalRate: 1,
              medianCaseAgeDays: 1,
              flaggedDistricts: 1,
            },
          }),
        );
        return;
      }

      if (path === "/v1/districts") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            snapshot: {
              stateCode: "HP",
              stateName: "Himachal Pradesh",
              sourceName: "NJDG",
              sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
              publishedAt: "2026-04-15T04:44:05.159Z",
              methodologyVersion: "2026.04-alpha",
              qualityState: "complete",
              freshnessDays: 5,
              sourceAttribution: "NJDG",
            },
            districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }],
          }),
        );
        return;
      }

      if (path === "/v1/trends") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            snapshot: {
              stateCode: "HP",
              stateName: "Himachal Pradesh",
              sourceName: "NJDG",
              sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
              publishedAt: "2026-04-15T04:44:05.159Z",
              methodologyVersion: "2026.04-alpha",
              qualityState: "complete",
              freshnessDays: 5,
              sourceAttribution: "NJDG",
            },
            trends: [{ snapshotDate: "2026-04-10T00:00:00.000Z", pendingCases: 1, disposalRate: 1 }],
          }),
        );
        return;
      }

      if (path === "/operator/publications") {
        response.statusCode = 401;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ error: "Operator token required." }));
        return;
      }

      if (path === "/data") {
        response.setHeader("content-type", "text/html");
        response.setHeader("cache-control", "public, max-age=600");
        response.end("<html><body>data</body></html>");
        return;
      }

      if (path === "/data/districts.csv") {
        response.setHeader("content-type", "text/csv");
        response.setHeader("cache-control", "public, max-age=600");
        response.end(
          "snapshot_date,published_at,methodology_version,district_id\n2026-04-10T00:00:00.000Z,2026-04-15T04:44:05.159Z,2026.04-alpha,kangra\n",
        );
        return;
      }

      response.statusCode = 404;
      response.end("not found");
    });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    await expect(verifyPublicRelease(`http://127.0.0.1:${address.port}`)).rejects.toThrow(
      "public data page is missing a no-store Cache-Control header.",
    );
  });

  it("retries csv parity once and succeeds if the second districts.csv fetch is consistent", async () => {
    let csvFetchCount = 0;
    const server = createServer((_request, response) => {
      const path = _request.url ?? "/";
      if (path === "/health") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ ok: true, region: "centralindia", stateCode: "HP" }));
        return;
      }
      if (path === "/v1/stats/himachal") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          stats: { pendingCases: 1, disposalRate: 1, medianCaseAgeDays: 1, flaggedDistricts: 1 },
        }));
        return;
      }
      if (path === "/v1/districts") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }],
        }));
        return;
      }
      if (path === "/v1/trends") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          trends: [{ snapshotDate: "2026-04-10T00:00:00.000Z", pendingCases: 1, disposalRate: 1 }],
        }));
        return;
      }
      if (path === "/operator/publications") {
        response.statusCode = 401;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ error: "Operator token required." }));
        return;
      }
      if (path === "/data") {
        response.setHeader("content-type", "text/html");
        response.setHeader("cache-control", "no-store, max-age=0, must-revalidate");
        response.end("<html><body>data</body></html>");
        return;
      }
      if (path === "/data/districts.csv") {
        csvFetchCount++;
        response.setHeader("content-type", "text/csv");
        response.setHeader("cache-control", "no-store, max-age=0, must-revalidate");
        // First request: CDN still serving the previous publish's metadata (parity mismatch).
        // Second request: cache has propagated, now consistent with the stats API.
        if (csvFetchCount === 1) {
          response.end("snapshot_date,published_at,methodology_version,district_id\n2026-04-09T00:00:00.000Z,2026-04-14T00:00:00.000Z,2026.04-alpha,kangra\n");
        } else {
          response.end("snapshot_date,published_at,methodology_version,district_id\n2026-04-10T00:00:00.000Z,2026-04-15T04:44:05.159Z,2026.04-alpha,kangra\n");
        }
        return;
      }
      response.statusCode = 404;
      response.end("not found");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    const result = await verifyPublicRelease(`http://127.0.0.1:${address.port}`, { csvParityRetryDelayMs: 0 });
    expect(result.csvMetadataParity).toBe(true);
    expect(csvFetchCount).toBe(2);
  });

  it("fails when the retried districts.csv is parity-consistent but no longer cache-protected", async () => {
    let csvFetchCount = 0;
    const server = createServer((_request, response) => {
      const path = _request.url ?? "/";
      if (path === "/health") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ ok: true, region: "centralindia", stateCode: "HP" }));
        return;
      }
      if (path === "/v1/stats/himachal") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          stats: { pendingCases: 1, disposalRate: 1, medianCaseAgeDays: 1, flaggedDistricts: 1 },
        }));
        return;
      }
      if (path === "/v1/districts") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }],
        }));
        return;
      }
      if (path === "/v1/trends") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          trends: [{ snapshotDate: "2026-04-10T00:00:00.000Z", pendingCases: 1, disposalRate: 1 }],
        }));
        return;
      }
      if (path === "/operator/publications") {
        response.statusCode = 401;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ error: "Operator token required." }));
        return;
      }
      if (path === "/data") {
        response.setHeader("content-type", "text/html");
        response.setHeader("cache-control", "no-store, max-age=0, must-revalidate");
        response.end("<html><body>data</body></html>");
        return;
      }
      if (path === "/data/districts.csv") {
        csvFetchCount++;
        response.setHeader("content-type", "text/csv");
        if (csvFetchCount === 1) {
          // Cache-protected but parity-stale (propagation window) → triggers the retry.
          response.setHeader("cache-control", "no-store, max-age=0, must-revalidate");
          response.end("snapshot_date,published_at,methodology_version,district_id\n2026-04-09T00:00:00.000Z,2026-04-14T00:00:00.000Z,2026.04-alpha,kangra\n");
        } else {
          // Parity now consistent, but the response is cacheable — the release must
          // still fail because the CSV we ultimately accept is not cache-protected.
          response.setHeader("cache-control", "public, max-age=600");
          response.end("snapshot_date,published_at,methodology_version,district_id\n2026-04-10T00:00:00.000Z,2026-04-15T04:44:05.159Z,2026.04-alpha,kangra\n");
        }
        return;
      }
      response.statusCode = 404;
      response.end("not found");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    await expect(
      verifyPublicRelease(`http://127.0.0.1:${address.port}`, { csvParityRetryDelayMs: 0 }),
    ).rejects.toThrow("district CSV is missing a no-store Cache-Control header.");
    expect(csvFetchCount).toBe(2);
  });

  it("fails after the csv parity retry if the second districts.csv fetch is still mismatched", async () => {
    const server = createServer((_request, response) => {
      const path = _request.url ?? "/";
      if (path === "/health") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ ok: true, region: "centralindia", stateCode: "HP" }));
        return;
      }
      if (path === "/v1/stats/himachal") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          stats: { pendingCases: 1, disposalRate: 1, medianCaseAgeDays: 1, flaggedDistricts: 1 },
        }));
        return;
      }
      if (path === "/v1/districts") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          districts: [{ districtId: "kangra", districtName: "Kangra", rank: 1 }],
        }));
        return;
      }
      if (path === "/v1/trends") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          snapshot: { stateCode: "HP", stateName: "Himachal Pradesh", sourceName: "NJDG", sourceSnapshotAt: "2026-04-10T00:00:00.000Z", publishedAt: "2026-04-15T04:44:05.159Z", methodologyVersion: "2026.04-alpha", qualityState: "complete", freshnessDays: 5, sourceAttribution: "NJDG" },
          trends: [{ snapshotDate: "2026-04-10T00:00:00.000Z", pendingCases: 1, disposalRate: 1 }],
        }));
        return;
      }
      if (path === "/operator/publications") {
        response.statusCode = 401;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ error: "Operator token required." }));
        return;
      }
      if (path === "/data") {
        response.setHeader("content-type", "text/html");
        response.setHeader("cache-control", "no-store, max-age=0, must-revalidate");
        response.end("<html><body>data</body></html>");
        return;
      }
      if (path === "/data/districts.csv") {
        response.setHeader("content-type", "text/csv");
        response.setHeader("cache-control", "no-store, max-age=0, must-revalidate");
        // Both requests return stale metadata — parity should fail on both attempts.
        response.end("snapshot_date,published_at,methodology_version,district_id\n2026-04-09T00:00:00.000Z,2026-04-14T00:00:00.000Z,2026.04-alpha,kangra\n");
        return;
      }
      response.statusCode = 404;
      response.end("not found");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    await expect(
      verifyPublicRelease(`http://127.0.0.1:${address.port}`, { csvParityRetryDelayMs: 0 }),
    ).rejects.toThrow("District CSV publication metadata does not match the public API snapshot.");
  });
});

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}
