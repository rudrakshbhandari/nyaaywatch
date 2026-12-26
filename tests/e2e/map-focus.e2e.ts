import { expect, test } from "@playwright/test";

import { renderIndiaMap } from "../../src/api/home/india-map.js";
import { getStateProfile } from "../../src/geographies.js";
import { buildPunjabTestSnapshot } from "../helpers.js";

test("keyboard focus outlines unranked geographies without changing their stripes", async ({ page }) => {
  const snapshot = buildPunjabTestSnapshot();
  const map = renderIndiaMap([{
    profile: getStateProfile("PB"),
    stats: { ...snapshot.stats, filedLastMonthCases: 0, clearedLastMonthCases: 0 },
    districtCount: snapshot.districts.length,
  }]);
  await page.setContent(`<style>:root { --ink: black; }</style>${map}`);
  const link = page.getByRole("link", { name: /Punjab — unranked/ });
  const shape = link.locator("path");
  const original = await shape.evaluate((path) => getComputedStyle(path).stroke);
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await expect(shape).not.toHaveCSS("stroke", original);
  await expect(shape).toHaveAttribute("fill", "url(#india-map-nodata)");
});
