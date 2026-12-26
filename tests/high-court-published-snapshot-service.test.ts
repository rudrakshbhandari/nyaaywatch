import { afterEach, describe, expect, it, vi } from "vitest";

import { PublicCacheInvalidationService } from "../src/services/public-cache-invalidation.js";
import { createTestContext } from "./helpers.js";

describe("PublishedHighCourtSnapshotService", () => {
  const pools: Array<{ end: () => Promise<void> }> = [];

  afterEach(async () => {
    while (pools.length > 0) {
      await pools.pop()?.end();
    }
  });

  it("keeps a committed replay published when the cache purge fails", async () => {
    const { pool, highCourtServices } = await createTestContext();
    pools.push(pool);
    const service = highCourtServices.HPHC!;
    const captured = await service.captureRun();
    await service.publishRun(captured.run.id);
    const purge = vi.spyOn(PublicCacheInvalidationService.prototype, "invalidateHighCourtRoutes")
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

  it("captures a High Court run, stores a candidate, and publishes it with the explicit captured_at fallback", async () => {
    const { pool, highCourtServices } = await createTestContext();
    pools.push(pool);
    const service = highCourtServices.HPHC!;

    const captured = await service.captureRun("High Court fixture capture");
    const statsBeforePublish = await service.getStats();

    expect(captured.run.status).toBe("completed");
    expect(captured.run.scopeType).toBe("high_court");
    expect(captured.run.scopeCode).toBe("HPHC");
    expect(captured.run.stateCode).toBe("HPHC");
    expect(captured.run.sourceSnapshotAt).toBe("2026-04-19T00:00:00.000Z");
    expect(captured.candidate?.snapshot.sourceSnapshotAt).toBeNull();
    expect(captured.candidate?.snapshot.referenceDateKind).toBe("captured_at");
    expect(captured.candidate?.snapshot.coveredGeographies[0]?.geographyCode).toBe("HP");
    expect(captured.artifacts.map((artifact) => artifact.artifactType)).toEqual([
      "raw-high-court-html-bundle",
      "high-court-snapshot-candidate-json",
    ]);
    expect(statsBeforePublish).toBeNull();

    const published = await service.publishRun(captured.run.id, "High Court fixture publish");
    const stats = await service.getStats();
    const trends = await service.getTrends();

    expect(published.run.status).toBe("published");
    expect(stats?.snapshot.referenceDateKind).toBe("captured_at");
    expect(stats?.snapshot.sourceSnapshotAt).toBeNull();
    expect(stats?.stats.pendingTotalCases).toBe(105599);
    expect(trends?.trends).toHaveLength(1);
  });

  it("replays a published High Court run from stored evidence and supports rollback", async () => {
    const { pool, highCourtServices } = await createTestContext();
    pools.push(pool);
    const service = highCourtServices.HPHC!;

    const captured = await service.captureRun("Initial High Court capture");
    const seeded = await service.publishRun(captured.run.id, "Initial High Court publish");
    const replayed = await service.replayRun(seeded.run.id, "High Court replay");
    const replayInspection = await service.inspectRun(replayed.run.id);
    const publicationsAfterReplay = await service.listPublications();

    expect(replayed.run.replayOfRunId).toBe(seeded.run.id);
    expect(replayed.run.status).toBe("replayed");
    expect(replayed.run.scopeType).toBe("high_court");
    expect(replayInspection?.artifacts.map((artifact) => artifact.artifactType)).toEqual([
      "raw-high-court-html-bundle",
      "high-court-snapshot-candidate-json",
    ]);
    expect(publicationsAfterReplay).toHaveLength(2);
    expect(publicationsAfterReplay[0]?.publishedSnapshotId).toBe(replayed.snapshot.id);

    const rollback = await service.rollbackPublication(seeded.publication.id, "High Court rollback");
    const publicationsAfterRollback = await service.listPublications();
    const activeSnapshot = await service.getPublishedSnapshot();

    expect(rollback.action).toBe("rollback");
    expect(publicationsAfterRollback).toHaveLength(3);
    expect(activeSnapshot?.id).toBe(seeded.snapshot.id);

    const history = await service.listPublicationHistory();
    expect(history[0]?.publication.id).toBe(rollback.id);
    expect(history[0]?.isActive).toBe(true);
    expect(history[0]?.snapshot.id).toBe(seeded.snapshot.id);
    expect(history[1]?.publication.id).toBe(replayed.publication.id);

    const firstArchivePage = await service.listSnapshotArchive(0, 1);
    const secondArchivePage = await service.listSnapshotArchive(1, 1);
    expect(firstArchivePage.total).toBe(2);
    expect(firstArchivePage.snapshots.map((entry) => entry.snapshot.publishedFromRunId)).toEqual([seeded.run.id]);
    expect(secondArchivePage.snapshots.map((entry) => entry.snapshot.publishedFromRunId)).toEqual([replayed.run.id]);
  });
});
