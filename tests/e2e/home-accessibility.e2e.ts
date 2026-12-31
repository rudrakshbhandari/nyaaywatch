import { expect, test } from "@playwright/test";

for (const mode of ["disabled scripts", "reduced motion", "missing observer"] as const) {
  test.describe(mode, () => {
    test.use({
      javaScriptEnabled: mode !== "disabled scripts",
      reducedMotion: mode === "reduced motion" ? "reduce" : "no-preference",
    });

    test("keeps the state overview and all four numbers visible", async ({ page, context, baseURL }) => {
      if (mode === "missing observer") {
        await context.addCookies([{ name: "nw_seen_intro", value: "1", url: baseURL! }]);
        await page.addInitScript(() => Reflect.deleteProperty(window, "IntersectionObserver"));
      }
      const response = await page.goto("/states/himachal");
      expect(response?.status()).toBe(200);
      await expect(page.locator("#wr")).toBeHidden();
      const cells = page.locator(".numbers__cell");
      await expect(cells).toHaveCount(4);
      for (const cell of await cells.all()) {
        await expect(cell).toBeVisible();
        await expect(cell).toHaveCSS("opacity", "1");
      }
    });
  });
}

test("printing during the intro shows all four numbers before scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 300 });
  await page.goto("/states/himachal", { waitUntil: "domcontentloaded" });
  const intro = page.locator("#wr");
  await expect(intro).toBeVisible();
  const cells = page.locator(".numbers__cell");
  await expect(cells.first()).toHaveCSS("opacity", "0");
  await page.emulateMedia({ media: "print" });
  await expect(intro).toBeHidden();
  await expect(page.locator("main")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("overflow", "visible");
  await expect(cells).toHaveCount(4);
  for (const cell of await cells.all()) {
    await expect(cell).toHaveCSS("opacity", "1");
  }
  await page.emulateMedia({ media: "screen" });
  await expect(intro).toBeVisible();
});
