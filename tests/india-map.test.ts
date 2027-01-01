import { expect, it } from "vitest";
import { rankIndiaMapEntriesByPressure, renderIndiaMap } from "../src/api/home/india-map.js";
import { buildNationalHomeViewModel } from "../src/api/home/national-view-model.js";
import { getStateProfile } from "../src/geographies.js";
import { buildPunjabTestSnapshot } from "./helpers.js";

const snapshot = buildPunjabTestSnapshot();
const punjab = {
  profile: getStateProfile("PB"),
  stats: { ...snapshot.stats, filedLastMonthCases: 10, clearedLastMonthCases: 0, disposalRate: 0 },
  districtCount: snapshot.districts.length,
};
const haryana = { ...punjab, profile: getStateProfile("HR") };

it("keeps unranked states linked without treating missing filings as zero clearance", () => {
  const missing = { ...punjab, stats: { ...punjab.stats, filedLastMonthCases: 0 } };
  expect(rankIndiaMapEntriesByPressure([missing, haryana]).map(({ entry }) => entry)).toEqual([haryana]);
  const html = renderIndiaMap([missing]);
  expect(html).toContain("Punjab — unranked");
  expect(html).toContain('href="/states/punjab"');
  const model = buildNationalHomeViewModel({
    supremeCourtSnapshot: null,
    highCourtEntries: [],
    stateMapEntries: [missing],
  });
  expect(model.lowerCourts.publicStateCount).toBe(1);
  expect(model.lowerCourts.flaggedDistricts).toBe(missing.stats.flaggedDistricts);
  expect(model.lowerCourts.topStateHref).toBeNull();
  expect(model.lowerCourts.topStateName).toBe("N/A");
});

it("shades tied geographies alike and labels the scale as bands", () => {
  const html = renderIndiaMap([punjab, haryana]);
  const fills = Array.from(html.matchAll(/fill="(#[a-f0-9]+)"[^>]*data-pressure=/g), (m) => m[1]);
  expect(fills).toHaveLength(2);
  expect(fills[0]).toEqual(fills[1]);
  expect(html).toContain("Pressure band:");
  expect(html).not.toContain("quintile");
});
