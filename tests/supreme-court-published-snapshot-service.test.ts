import { afterEach, describe, expect, it, vi } from "vitest";

import { PublicCacheInvalidationService } from "../src/services/public-cache-invalidation.js";
import { createTestContext } from "./helpers.js";

describe("PublishedSupremeCourtSnapshotService", () => {
  const pools: Array<{ end: () => Promise<void> }> = [];

  afterEach(async () => {
    while (pools.length > 0) {
      await pools.pop()?.end();
    }
  });

  it("keeps a committed replay published when the cache purge fails", async () => {
    const { pool, supremeCourtService: service } = await createTestContext();
    pools.push(pool);
    const captured = await service.captureRun();
    await service.publishRun(captured.run.id);
    const purge = vi.spyOn(PublicCacheInvalidationService.prototype, "invalidateSupremeCourtRoutes")
      .mockRejectedValueOnce(new Error("Cache purge unavailable"));
    try {
      const replayed = await service.replayRun(captured.run.id);
      expect(replayed.cachePurgeWarning).toBe("Cache purge unavailable");
      expect(replayed.run.status).toBe("replayed");
      expect((await service.inspectRun(replayed.run.id))?.run.status).toBe("replayed");
      expect((await service.listPublicationHistory())[0]?.publication.id).toBe(replayed.publication.id);
    } finally {
      purge.mockRestore();
    }
  });

  it("captures and publishes a Supreme Court snapshot candidate through the internal lifecycle", async () => {
    const { pool, supremeCourtService: service } = await createTestContext();
    pools.push(pool);

    const capture = await service.captureRun("Test Supreme Court capture.");
    expect(capture.run.scopeType).toBe("supreme_court");
    expect(capture.run.scopeCode).toBe("SCI");
    expect(capture.run.stateCode).toBe("SCI");
    expect(capture.candidate?.snapshot.courtTier).toBe("supreme_court");
    expect(capture.candidate?.snapshot.referenceDateKind).toBe("captured_at");

    const published = await service.publishRun(capture.run.id, "Test Supreme Court publish.");
    expect(published.run.status).toBe("published");
    expect((published.snapshot.payload as any).snapshot.courtCode).toBe("SCI");

    const replayed = await service.replayRun(published.run.id, "Test Supreme Court replay.");
    expect(replayed.run.status).toBe("replayed");
    expect(replayed.run.replayOfRunId).toBe(published.run.id);
    expect((replayed.snapshot.payload as any).snapshot.replayedFromRunId).toBe(published.run.id);

    const history = await service.listPublicationHistory();
    expect(history).toHaveLength(2);
    expect(history[0]?.run.replayOfRunId).toBe(published.run.id);
    expect(history[0]?.stats.pendingTotalCases).toBe(92245);

    const firstArchivePage = await service.listSnapshotArchive(0, 1);
    const secondArchivePage = await service.listSnapshotArchive(1, 1);
    expect(firstArchivePage.total).toBe(2);
    expect(firstArchivePage.snapshots.map((entry) => entry.snapshot.publishedFromRunId)).toEqual([published.run.id]);
    expect(secondArchivePage.snapshots.map((entry) => entry.snapshot.publishedFromRunId)).toEqual([replayed.run.id]);
  });
});
