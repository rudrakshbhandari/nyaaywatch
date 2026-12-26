import { describe, expect, it } from "vitest";
import { renderWatchIndexPage } from "../src/api/pages/watch-index.js";
import { renderPersistentPressureWatchroomPage } from "../src/api/pages/persistent-pressure-watchroom.js";
import { renderOldCaseWatchroomPage } from "../src/api/pages/old-case-watchroom.js";
import { renderBacklogConcentrationWatchroomPage } from "../src/api/pages/backlog-concentration-watchroom.js";
import { getStateProfile } from "../src/geographies.js";
import { buildHaryanaTestSnapshot, buildPunjabTestSnapshot } from "./helpers.js";

describe("watchroom rankings", () => {
  it("excludes a single flag, even with a perfect one-reading rate", () => {
    const snapshot = buildPunjabTestSnapshot();
    snapshot.districts[0].watchlistPersistence = {
      flaggedInLastSix: 1, lastSixWindow: 1, flaggedInLastThree: 1, lastThreeWindow: 1,
    };
    const entries = [{ profile: getStateProfile("PB"), snapshot }];
    expect(renderWatchIndexPage(entries)).toContain("No repeat district signal");
    const room = renderPersistentPressureWatchroomPage(entries);
    expect(room).toContain("No repeated district pressure signals");
    expect(room).toContain("No lower-court geographies have repeated district pressure signals");
  });

  it("counts all repeat signals, limits only the table and breaks ties by district name on both pages", () => {
    const snapshot = buildPunjabTestSnapshot();
    snapshot.districts = Array.from({ length: 16 }, (_, index) => ({
      ...snapshot.districts[0],
      districtId: `district-${index}`,
      districtName: index === 15 ? "Alpha" : `District ${index}`,
      watchlistPersistence: { flaggedInLastSix: 2, lastSixWindow: 6, flaggedInLastThree: 1, lastThreeWindow: 3 },
    }));
    const entries = [{ profile: getStateProfile("PB"), snapshot }];
    const index = renderWatchIndexPage(entries);
    expect(index).toContain("16 districts flagged at least twice");
    expect(index).toContain("Alpha, Punjab: flagged in 2 of 6");
    const room = renderPersistentPressureWatchroomPage(entries);
    expect(room).toMatch(/Districts with repeat signals<\/div>\s*<div class="stat-tile__value">16<\/div>/);
    expect(room).toContain("Includes Alpha&#39;s district data");
    const table = room.split('id="district-table"')[1].split("</tbody>")[0];
    expect(table.match(/Evidence JSON/g)).toHaveLength(15);
  });

  it("breaks equal shares using older case counts and top-ten concentration instead of total pending", () => {
    const entries = [
      { profile: getStateProfile("PB"), snapshot: buildPunjabTestSnapshot() },
      { profile: getStateProfile("HR"), snapshot: buildHaryanaTestSnapshot() },
    ];
    for (const { snapshot, profile } of entries) {
      const punjab = profile.stateCode === "PB";
      snapshot.stats.pendingCases = punjab ? 100001 : 100000;
      snapshot.stats.oldCaseBurden = {
        state: "ok",
        value: { ...snapshot.districts[0].oldCaseBurden, threePlusYearsShare: 20, threePlusYearsCases: punjab ? 20000 : 20001 },
      };
      snapshot.stats.backlogConcentration = {
        state: "ok", value: { topFiveDistrictsShare: 60, topTenDistrictsShare: punjab ? 85 : 90 },
      };
      snapshot.districts = Array.from({ length: 12 }, (_, i) => ({
        ...snapshot.districts[0], districtId: `district-${i}`, backlogCases: 10000,
      }));
    }
    const index = renderWatchIndexPage(entries);
    expect(index).toContain("Haryana: 20.0% of pending cases");
    expect(index).toContain("Haryana: top 5 districts hold 60.0%");
    expect(renderOldCaseWatchroomPage(entries)).toContain("Includes Haryana age-bucket data");
    expect(renderBacklogConcentrationWatchroomPage(entries)).toContain("Includes Haryana data");
  });
});
