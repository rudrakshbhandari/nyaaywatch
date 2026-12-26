import { describe, expect, it } from "vitest";

import { renderMoversPage } from "../src/api/pages/movers.js";
import { buildPublicPageContext } from "../src/api/public-state.js";
import { getStateProfile } from "../src/geographies.js";
import { createTestContext, insertHistoricalPublishedSnapshot } from "./helpers.js";

const context = buildPublicPageContext(getStateProfile("HP"), []);

describe("district movers", () => {
  it("compares the active reading to the preceding date after rollback without rewriting history", async () => {
    const { service, pool } = await createTestContext();
    try {
      for (const [id, date] of [["first", "01"], ["second", "02"], ["correction", "02"], ["third", "03"]]) {
        await insertHistoricalPublishedSnapshot(pool, {
          runId: `run_${id}`, snapshotId: `snapshot_${id}`, publicationId: `publication_${id}`,
          sourceSnapshotAt: `2026-04-${date}T00:00:00.000Z`,
          publishedAt: `2026-04-${date}T${id === "correction" ? "10" : "09"}:00:00.000Z`,
        });
      }
      await service.rollbackPublication("publication_second");
      const movers = await service.listMovers();
      expect(movers?.currentSnapshot.publishedAt).toBe("2026-04-02T09:00:00.000Z");
      expect(movers?.previousSnapshot.referenceDateAt).toBe("2026-04-01T00:00:00.000Z");
      expect(await service.listSnapshotHistory()).toHaveLength(4);

      await service.rollbackPublication("publication_first");
      expect(await service.listMovers()).toBeNull();
    } finally {
      await pool.end();
    }
  });

  it("separates increases, decreases and unchanged districts and restores the previous rank", async () => {
    const { service, pool } = await createTestContext();
    try {
      await insertHistoricalPublishedSnapshot(pool, {
        runId: "run_before", snapshotId: "snapshot_before", publicationId: "publication_before",
        sourceSnapshotAt: "2026-04-01T00:00:00.000Z", publishedAt: "2026-04-01T09:00:00.000Z",
        districtOverrides: { kangra: { rank: 5, backlogCases: 100 }, mandi: { backlogCases: 100 } },
      });
      await insertHistoricalPublishedSnapshot(pool, {
        runId: "run_after", snapshotId: "snapshot_after", publicationId: "publication_after",
        sourceSnapshotAt: "2026-04-02T00:00:00.000Z", publishedAt: "2026-04-02T09:00:00.000Z",
        districtOverrides: { kangra: { rank: 1, backlogCases: 95 }, mandi: { backlogCases: 107 } },
      });
      const movers = await service.listMovers();
      expect(movers).not.toBeNull();
      const page = renderMoversPage(movers!, context);
      expect(page).toContain(context.routes.compare("mandi", "kangra").replaceAll("&", "&amp;"));
      expect(page).toContain("#5 → #1");
      expect(page).toContain("▲ 7 worse");
      expect(page).toContain("▼ 5 better");
      expect(page).not.toContain("▲ 5 worse");
      expect(page).not.toContain("▲ 0 worse");

      const decreases = renderMoversPage({
        ...movers!, movers: movers!.movers.filter((district) => district.backlogDelta < 0),
      }, context);
      expect(decreases).toContain("No districts showed an increase");
      expect(decreases).toContain("▼ 5 better");
      expect(decreases).not.toContain("▲ 5 worse");
      expect(decreases).toContain("CSV link for Kangra.");
      expect(decreases).not.toContain("Open comparison");
      const bothDown = renderMoversPage({
        ...movers!, movers: movers!.movers.map((m) => ({ ...m, backlogDelta: -Math.abs(m.backlogDelta) })),
      }, context);
      expect(bothDown).toContain(context.routes.compare("mandi", "kangra").replaceAll("&", "&amp;"));

      const unchanged = renderMoversPage({
        ...movers!, movers: movers!.movers.filter((district) => district.backlogDelta === 0),
      }, context);
      expect(unchanged).toContain("No districts showed a decrease");
      expect(unchanged).not.toContain("Top mover pack");
    } finally {
      await pool.end();
    }
  });
});
