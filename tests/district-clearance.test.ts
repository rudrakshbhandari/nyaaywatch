import { expect, it } from "vitest";
import { buildStateEvidencePack } from "../src/api/evidence-packs.js";
import { renderDistrictPage } from "../src/api/pages/district-detail.js";
import { renderDistrictsPage } from "../src/api/pages/districts.js";
import { buildPublicPageContext } from "../src/api/public-state.js";
import { getStateProfile } from "../src/geographies.js";
import { buildPunjabTestSnapshot, createTestContext, seedTestSnapshot } from "./helpers.js";

const context = buildPublicPageContext(getStateProfile("PB"), []);
const options = { view: "all", sort: "rank", search: "" } as const;

it("excludes unavailable clearance but includes genuine zero clearance in district and evidence links", () => {
  const snapshot = buildPunjabTestSnapshot();
  const [big, missing, slow] = snapshot.districts;
  snapshot.districts = [
    { ...missing, backlogCases: 30, filedLastMonthCases: 0, clearedLastMonthCases: 0, disposalRate: 0 },
    { ...big, backlogCases: 100, filedLastMonthCases: 10, clearedLastMonthCases: 8, disposalRate: 80 },
    { ...slow, backlogCases: 20, filedLastMonthCases: 10, clearedLastMonthCases: 0, disposalRate: 0 },
  ];
  const html = renderDistrictsPage(snapshot, options, context);
  expect(html.split("Slowest clearance")[1].split("Districts to watch")[0]).toContain(slow.districtName);
  expect(html).toContain("5+ year share in the biggest backlog");
  expect(buildStateEvidencePack(snapshot, context).starterLinks.comparison?.label).toBe(big.districtName + " vs " + slow.districtName);
  snapshot.districts = snapshot.districts.slice(0, 1);
  expect(renderDistrictsPage(snapshot, options, context)).toContain("No district reported any filings");
  expect(buildStateEvidencePack(snapshot, context).starterLinks.comparison).toBeNull();
});

it("does not turn unavailable prior clearance into a zero baseline", async () => {
  const { service, pool } = await createTestContext();
  try {
    await seedTestSnapshot(service);
    const detail = (await service.getDistrictDetail("kangra"))!;
    const current = detail.history[0];
    const previous = { ...current, snapshotDate: "2026-01-01T00:00:00.000Z", filedLastMonthCases: 0, disposalRate: 0 };
    const page = renderDistrictPage(detail.snapshot, detail.district, [previous, current], buildPublicPageContext(getStateProfile("HP"), []));
    expect(page).toContain("Clearance pace was unavailable for the previous reading");
    expect(page).not.toContain("percentage points vs. prior snapshot");
  } finally {
    await pool.end();
  }
});
