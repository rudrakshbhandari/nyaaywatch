import { createServer, type Server } from "node:http";

import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";

import { verifyPublicRelease } from "../src/dev/release-verification.js";
import { buildAndhraPradeshTestSnapshot } from "./andhra-pradesh-test-snapshot.js";
import { buildArunachalPradeshTestSnapshot } from "./arunachal-pradesh-test-snapshot.js";
import { buildTelanganaTestSnapshot } from "./telangana-test-snapshot.js";
import {
  buildAssamTestSnapshot,
  buildHaryanaTestSnapshot,
  buildKarnatakaTestSnapshot,
  buildKeralaTestSnapshot,
  buildMeghalayaTestSnapshot,
  buildNagalandTestSnapshot,
  buildTamilNaduTestSnapshot,
  buildTripuraTestSnapshot,
  createTestApp,
  createTestContext,
  insertPublishedSnapshot,
  seedTestSnapshot,
} from "./helpers.js";

const states = [
  {
    name: "Andhra Pradesh",
    slug: "andhra-pradesh",
    stateCode: "AP",
    district: "Ananthapur",
    districtId: "ananthapur",
    pendingCases: 929470,
    buildSnapshot: buildAndhraPradeshTestSnapshot,
  },
  {
    name: "Arunachal Pradesh",
    slug: "arunachal-pradesh",
    stateCode: "AR",
    district: "Lohit",
    districtId: "lohit",
    pendingCases: 15539,
    buildSnapshot: buildArunachalPradeshTestSnapshot,
  },
  {
    name: "Assam",
    slug: "assam",
    stateCode: "AS",
    district: "Tinsukia",
    districtId: "tinsukia",
    pendingCases: 581244,
    buildSnapshot: buildAssamTestSnapshot,
  },
  {
    name: "Haryana",
    slug: "haryana",
    stateCode: "HR",
    district: "Faridabad",
    districtId: "faridabad",
    pendingCases: 1509969,
    buildSnapshot: buildHaryanaTestSnapshot,
  },
  {
    name: "Karnataka",
    slug: "karnataka",
    stateCode: "KA",
    district: "Belagavi",
    districtId: "belagavi",
    pendingCases: 2230354,
    buildSnapshot: buildKarnatakaTestSnapshot,
  },
  {
    name: "Kerala",
    slug: "kerala",
    stateCode: "KL",
    district: "Ernakulam",
    districtId: "ernakulam",
    pendingCases: 1801417,
    buildSnapshot: buildKeralaTestSnapshot,
  },
  {
    name: "Meghalaya",
    slug: "meghalaya",
    stateCode: "ML",
    district: "East Khasi Hills",
    districtId: "east-khasi-hills",
    pendingCases: 18450,
    buildSnapshot: buildMeghalayaTestSnapshot,
  },
  {
    name: "Nagaland",
    slug: "nagaland",
    stateCode: "NL",
    district: "Dimapur",
    districtId: "dimapur",
    pendingCases: 3984,
    buildSnapshot: buildNagalandTestSnapshot,
  },
  {
    name: "Tamil Nadu",
    slug: "tamil-nadu",
    stateCode: "TN",
    district: "Chennai",
    districtId: "chennai",
    pendingCases: 1746162,
    buildSnapshot: buildTamilNaduTestSnapshot,
  },
  {
    name: "Telangana",
    slug: "telangana",
    stateCode: "TS",
    district: "Adilabad",
    districtId: "adilabad",
    pendingCases: 984793,
    buildSnapshot: buildTelanganaTestSnapshot,
  },
  {
    name: "Tripura",
    slug: "tripura",
    stateCode: "TR",
    district: "West Tripura",
    districtId: "west-tripura",
    pendingCases: 63981,
    buildSnapshot: buildTripuraTestSnapshot,
  },
] as const;

describe.each(states)("$name public rollout preflight", (state) => {
  const { name, slug, stateCode, district, districtId, pendingCases, buildSnapshot } = state;
  const statePath = `/states/${slug}`;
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

  async function createPublicApp() {
    const context = await createTestContext();
    pools.push(context.pool);
    await seedTestSnapshot(context.service);
    const id = stateCode.toLowerCase();
    await insertPublishedSnapshot(context.pool, {
      runId: `run_${id}_public`,
      snapshotId: `snapshot_${id}_public`,
      publicationId: `publication_${id}_public`,
      stateCode,
      payload: buildSnapshot(),
    });

    return createTestApp(context.config, context.service, context.publicServices);
  }

  it(`serves explicit ${name} public routes once ${name} has a published snapshot`, async () => {
    const app = await createPublicApp();

    const homepage = await request(app).get("/");
    expect(homepage.status).toBe(200);
    expect(homepage.text).toContain(name);

    const overview = await request(app).get(statePath);
    expect(overview.status).toBe(200);
    expect(overview.text).toContain(`How long is the wait for justice in ${name}?`);

    const districts = await request(app).get(`${statePath}/districts?view=flagged`);
    expect(districts.status).toBe(200);
    expect(districts.text).toContain(district);
    expect(districts.text).toContain(`${statePath}/data/districts.csv`);

    const districtPage = await request(app).get(`${statePath}/districts/${districtId}`);
    expect(districtPage.status).toBe(200);
    expect(districtPage.text).toContain(`${statePath}/data/districts/${districtId}.csv`);

    const apiPage = await request(app).get(`${statePath}/api`);
    expect(apiPage.status).toBe(200);
    expect(apiPage.text).toContain(`/v1${statePath}/districts`);
  });

  it(`keeps ${name} API contracts stable on the public state-scoped URLs`, async () => {
    const app = await createPublicApp();

    const statsResponse = await request(app).get(`/v1${statePath}/stats`);
    expect(statsResponse.status).toBe(200);
    expect(statsResponse.body.snapshot.stateCode).toBe(stateCode);
    expect(statsResponse.body.snapshot.stateName).toBe(name);
    expect(statsResponse.body.stats.pendingCases).toBe(pendingCases);

    const districtsResponse = await request(app).get(`/v1${statePath}/districts`);
    expect(districtsResponse.status).toBe(200);
    expect(districtsResponse.body.snapshot.stateCode).toBe(stateCode);
    expect(districtsResponse.body.districts).toHaveLength(3);
    expect(districtsResponse.body.districts[0]?.districtId).toBe(districtId);

    const trendsResponse = await request(app).get(`/v1${statePath}/trends`);
    expect(trendsResponse.status).toBe(200);
    expect(trendsResponse.body.snapshot.stateCode).toBe(stateCode);
    expect(trendsResponse.body.trends[0]?.pendingCases).toBe(pendingCases);
  });

  it(`keeps ${name} public copy inside the same trust posture`, async () => {
    const app = await createPublicApp();

    const routes = [
      { path: statePath, requiredText: `How long is the wait for justice in ${name}?` },
      { path: `${statePath}/districts`, requiredText: "Browse district data." },
      {
        path: `${statePath}/districts/${districtId}`,
        requiredText: "District flags describe these figures.",
      },
      {
        path: `${statePath}/data`,
        requiredText: "Raw NJDG page captures and internal operator files are not available for download",
      },
      { path: `${statePath}/methodology`, requiredText: "The site publishes dated aggregates after review." },
      { path: `${statePath}/api`, requiredText: "currently shown on the site" },
    ] as const;

    for (const route of routes) {
      const response = await request(app).get(route.path);
      expect(response.status, route.path).toBe(200);
      expect(response.text, route.path).toContain(route.requiredText);
      if (route.path === statePath) {
        expect(response.text, `${route.path} source provenance is present`).toContain("Source: National Judicial Data Grid public district dashboard");
        expect(response.text, `${route.path} publication date is present`).toContain("Numbers published ");
        expect(response.text, `${route.path} methodology version is present`).toContain("Method ");
      }
      expect(response.text, `${route.path} should not mention live dashboards`).not.toMatch(/\blive (?:feed|status|data|dashboard|monitoring)\b/i);
      expect(response.text, `${route.path} should not mention predictive claims`).not.toMatch(/\bpredictive\b/i);
      expect(response.text, `${route.path} should not mention verdicts`).not.toMatch(/\bverdicts?\b/i);
    }
  });

  it(`passes release verification for ${name} once the state-scoped public routes exist`, async () => {
    const app = await createPublicApp();
    const server = createServer(app);
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected an ephemeral TCP port.");
    }

    const result = await verifyPublicRelease(`http://127.0.0.1:${address.port}`, { stateSlug: slug });

    expect(result.target.stateCode).toBe(stateCode);
    expect(result.target.stateSlug).toBe(slug);
    expect(result.snapshot.methodologyVersion).toBe("2026.04-alpha");
    expect(result.districtCount).toBe(3);
    expect(result.trendCount).toBeGreaterThan(0);
    expect(result.csvMetadataParity).toBe(true);
    expect(result.publicDataCacheProtected).toBe(true);
  });
});
