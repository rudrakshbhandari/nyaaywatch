import { describe, expect, it } from "vitest";

import { renderHome } from "../src/api/home/home.js";
import { renderNationalHome } from "../src/api/home/national-home.js";
import { renderWaitingRoom } from "../src/api/landing/waiting-room.js";
import { buildPublicPageContext } from "../src/api/public-state.js";
import { getStateProfile } from "../src/geographies.js";
import { buildPunjabTestSnapshot } from "./helpers.js";

const punjab = getStateProfile("PB");

describe("lower-court homepage evidence", () => {
  it("uses reported monthly counts, distinguishing zero clearances from missing movement", () => {
    const snapshot = buildPunjabTestSnapshot();
    snapshot.stats.filedLastMonthCases = 720;
    snapshot.stats.clearedLastMonthCases = 0;
    snapshot.stats.disposalRate = 0;
    const intro = renderWaitingRoom(snapshot);
    expect(intro).toContain("720 filed");
    expect(intro).toContain("0 cleared");
    expect(intro).not.toContain("hour");
    expect(intro).not.toContain("unavailable");

    snapshot.stats.filedLastMonthCases = 0;
    expect(renderWaitingRoom(snapshot)).toContain("The monthly pace is unavailable");
  });

  it("counts districts above the threshold without assigning them the first district's median", () => {
    const snapshot = buildPunjabTestSnapshot();
    snapshot.districts[0]!.medianAgeDays = 720;
    snapshot.districts[1]!.medianAgeDays = 1800;
    snapshot.districts[2]!.medianAgeDays = 364;
    const page = renderHome(snapshot, buildPublicPageContext(punjab, [punjab]));
    expect(page).toContain("In 2 districts, the median age of pending cases is at least a year.");
    expect(page).not.toContain("the middle is closer to 24 months");
  });

  it("does not illustrate the combined total with one state's history when Supreme Court data is absent", () => {
    const snapshot = buildPunjabTestSnapshot();
    snapshot.trends.unshift({ ...snapshot.trends[0]!, snapshotDate: "2026-03-16T00:00:00.000Z", pendingCases: 900000 });
    const profiles = [punjab, getStateProfile("HP")];
    const page = renderNationalHome({
      supremeCourtSnapshot: null,
      highCourtEntries: [],
      lowerCourtSnapshot: snapshot,
      lowerCourtContext: buildPublicPageContext(punjab, profiles),
      availableStateProfiles: profiles,
      stateMapEntries: profiles.map((profile, index) => ({
        profile,
        stats: { ...snapshot.stats, pendingCases: index === 0 ? snapshot.stats.pendingCases : 38720 },
        districtCount: 3,
      })),
    });
    const hero = page.match(/<div class="national-hero__stats">([\s\S]*?)<\/section>/)?.[1];
    expect(hero).toContain("Lower-court pending");
    expect(hero).toContain("10.0 lakh");
    expect(hero).not.toContain("stat-tile__spark-row");
  });
});
