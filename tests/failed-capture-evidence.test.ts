import { describe, expect, it } from "vitest";
import { createTestContext } from "./helpers.js";
import { createFixtureSourceClient } from "../src/dev/fixtures.js";
import { buildHimachalHighCourtCaptureBundle } from "./fixtures/high-court.js";
import { buildSupremeCourtCaptureBundle } from "./fixtures/supreme-court.js";
import { getStateProfile } from "../src/geographies.js";
import { getHighCourtProfile } from "../src/high-courts.js";
import { getSupremeCourtProfile } from "../src/supreme-court.js";
import { PublishedSnapshotService } from "../src/services/published-snapshot-service.js";
import { PublishedHighCourtSnapshotService } from "../src/services/published-high-court-snapshot-service.js";
import { PublishedSupremeCourtSnapshotService } from "../src/services/published-supreme-court-snapshot-service.js";
import { InMemoryArtifactStore } from "../src/storage/artifact-store.js";
import { PgWarehouseStore } from "../src/storage/postgres.js";

describe("failed capture evidence", () => {
  it("preserves a mismatched High Court response and fails both capture and replay", async () => {
    const { pool, config } = await createTestContext();
    try {
      const bundle = buildHimachalHighCourtCaptureBundle();
      bundle.homePage.html = bundle.homePage.html.replace("2~5", "9~13");
      const service = new PublishedHighCourtSnapshotService(
        config, getHighCourtProfile("HPHC"), PgWarehouseStore.fromPool(pool),
        new InMemoryArtifactStore(), { captureLatest: async () => bundle },
      );
      await expect(service.captureRun()).rejects.toThrow(/does not uniquely select 2~5/);
      const [failed] = await service.listRuns();
      await expect(service.replayRun(failed!.id)).rejects.toThrow(/does not uniquely select 2~5/);
      const runs = await service.listRuns();
      expect(runs.map((run) => run.status)).toEqual(["failed", "failed"]);
      for (const run of runs) {
        const inspection = await service.inspectRun(run.id);
        expect(inspection?.candidate).toBeNull();
        expect(inspection?.artifacts).toHaveLength(1);
      }
      expect(await service.getPublishedSnapshot()).toBeNull();
    } finally {
      await pool.end();
    }
  });

  it.each(["lower", "high", "supreme"])("preserves the exact malformed %s court bundle", async (tier) => {
    const { pool, config } = await createTestContext();
    try {
      const store = PgWarehouseStore.fromPool(pool);
      const artifacts = new InMemoryArtifactStore();
      const html = "<html>Unexpected source markup</html>";
      const lower = await createFixtureSourceClient("HP").captureLatest();
      lower.statePage.html = html;
      const high = buildHimachalHighCourtCaptureBundle();
      high.homePage.html = html;
      const supreme = buildSupremeCourtCaptureBundle();
      supreme.homePage.html = html;
      const { service, bundle } = tier === "lower"
        ? { service: new PublishedSnapshotService(config, getStateProfile("HP"), store, artifacts, { captureLatest: async () => lower }), bundle: lower }
        : tier === "high"
          ? { service: new PublishedHighCourtSnapshotService(config, getHighCourtProfile("HPHC"), store, artifacts, { captureLatest: async () => high }), bundle: high }
          : { service: new PublishedSupremeCourtSnapshotService(config, getSupremeCourtProfile(), store, artifacts, { captureLatest: async () => supreme }), bundle: supreme };

      await expect(service.captureRun()).rejects.toThrow();
      const runs = await service.listRuns();
      expect(runs).toHaveLength(1);
      expect(runs[0]?.status).toBe("failed");
      expect(runs[0]?.sourceSnapshotAt).toBe(bundle.capturedAt);
      const inspection = await service.inspectRun(runs[0]!.id);
      expect(inspection?.candidate).toBeNull();
      expect(inspection?.artifacts).toHaveLength(1);
      const raw = inspection!.artifacts[0]!;
      expect(raw.metadata.capturedAt).toBe(bundle.capturedAt);
      expect(await artifacts.downloadJson(raw.objectKey, { expectedChecksumSha256: raw.checksumSha256 })).toEqual(bundle);
      if (tier === "supreme") {
        await expect(service.replayRun(runs[0]!.id)).rejects.toThrow("does not have a Supreme Court snapshot candidate");
        expect(await service.listRuns()).toEqual(runs);
      }
    } finally {
      await pool.end();
    }
  });
});
