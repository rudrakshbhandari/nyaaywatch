import { describe, expect, it } from "vitest";

import { buildPublicStateRoutes } from "../src/api/public-state.js";
import { getStateProfileByCode } from "../src/geographies.js";

describe("public routes used by outreach and release verification", () => {
  it("keeps Himachal's state home and legacy shortcuts", () => {
    const hp = getStateProfileByCode("HP")!;
    expect(buildPublicStateRoutes(hp)).toMatchObject({
      home: "/states/himachal",
      api: "/states/himachal/api",
      statsApi: "/v1/stats/himachal",
      districtsApi: "/v1/districts",
      trendsApi: "/v1/trends",
      data: "/data",
      districtsCsv: "/data/districts.csv",
    });
    expect(buildPublicStateRoutes(hp, "national").api).toBe("/api");
  });

  it("keeps Punjab routes scoped to the state", () => {
    expect(buildPublicStateRoutes(getStateProfileByCode("PB")!)).toMatchObject({
      home: "/states/punjab",
      api: "/states/punjab/api",
      statsApi: "/v1/states/punjab/stats",
      districtsApi: "/v1/states/punjab/districts",
      trendsApi: "/v1/states/punjab/trends",
      data: "/states/punjab/data",
      districtsCsv: "/states/punjab/data/districts.csv",
    });
  });
});
