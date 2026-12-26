import request from "supertest";
import { expect, it } from "vitest";
import { formatDate } from "../src/api/home/view-model.js";
import { createTestApp, createTestContext, seedTestHighCourtSnapshot, seedTestSnapshot, seedTestSupremeCourtSnapshot } from "./helpers.js";

it("keeps publication dates separate from capture and source dates across court tiers", async () => {
  const context = await createTestContext();
  try {
    const { config, service, publicServices, highCourtServices, supremeCourtService } = context;
    await seedTestSnapshot(service);
    await seedTestHighCourtSnapshot(highCourtServices.HPHC!);
    await seedTestSupremeCourtSnapshot(supremeCourtService);
    const app = createTestApp(config, service, publicServices, highCourtServices, supremeCourtService);
    for (const [route, owner] of [
      ["/", supremeCourtService],
      ["/supreme-court", supremeCourtService],
      ["/high-courts/himachal", highCourtServices.HPHC!],
      ["/districts", service],
    ] as const) {
      const metadata = (await owner.getPublishedSnapshot())!.payload.snapshot;
      const { text } = await request(app).get(route).expect(200);
      const footer = text.slice(text.indexOf('<footer class="colophon">'));
      expect(footer).toContain(`Numbers published ${formatDate(metadata.publishedAt)}</p>`);
      expect(footer).toContain(formatDate(metadata.referenceDateAt));
      expect(footer).toContain("Public court figures from the National Judicial Data Grid.");
      if (route === "/") expect(text).toContain("Cleared this month");
    }
  } finally {
    await context.pool.end();
  }
});

it("shows separate stats, districts and trends examples with consistent clearance rates", async () => {
  const context = await createTestContext();
  try {
    const { config, service, publicServices, highCourtServices, supremeCourtService } = context;
    const app = createTestApp(config, service, publicServices, highCourtServices, supremeCourtService);
    for (const route of ["/api", "/high-courts/himachal/api", "/supreme-court/api"]) {
      const { text } = await request(app).get(route).expect(200);
      const examples = Array.from(text.matchAll(/<pre class="code-sample">({[\s\S]*?})<\/pre>/g), (match) => JSON.parse(match[1]));
      const keys = route === "/api" ? ["stats", "districts", "trends"] : ["stats", "trends"];
      expect(examples.filter((item) => !item.packType).map(Object.keys)).toEqual(keys.map((key) => ["snapshot", key]));
      if (route === "/supreme-court/api") expect(text).toContain("count cases so far this month");
      if (route !== "/api") continue;
      const [{ stats }, { districts }, { trends }, { metrics }] = examples;
      expect(metrics.clearedPer100Filed).toBe(districts[0].disposalRate);
      for (const row of [stats, ...districts, ...trends]) {
        const rate = (row.clearedLastMonthCases / row.filedLastMonthCases) * 100;
        expect(row.disposalRate).toBe(Number(rate.toFixed(1)));
        if (row.districtId) expect(row.filingVsDisposalGap).toBe(Number((100 - rate).toFixed(1)));
      }
    }
  } finally {
    await context.pool.end();
  }
});
