import { setImmediate } from "node:timers/promises";
import { PublicCacheInvalidationService } from "../src/services/public-cache-invalidation.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createScopedTestService, createTestContext, insertHistoricalPublishedSnapshot, seedTestSnapshot } from "./helpers.js";

describe("PublishedSnapshotService", () => {
  const pools: Array<{ end: () => Promise<void> }> = [];

  afterEach(async () => {
    while (pools.length > 0) {
      await pools.pop()?.end();
    }
  });

  it("preserves the original fetch completion time when a run is published later", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    const { run } = await context.service.captureRun();
    expect(run.completedAt).not.toBeNull();
    const completedAt = new Date(Date.now() - 5 * 86_400_000).toISOString();
    await context.pool.query("UPDATE runs SET completed_at = $1 WHERE id = $2", [completedAt, run.id]);

    const published = await context.service.publishRun(run.id);
    expect(published.run.completedAt).toBe(completedAt);
    expect((await context.service.listRuns())[0].completedAt).toBe(completedAt);
    expect(Date.parse(published.publication.createdAt)).toBeGreaterThan(Date.parse(completedAt));
  });

  it("keeps a committed replay published when the cache purge fails", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    const captured = await context.service.captureRun();
    await context.service.publishRun(captured.run.id);
    const purge = vi.spyOn(PublicCacheInvalidationService.prototype, "invalidatePublishedData")
      .mockRejectedValueOnce(new Error("Cache purge unavailable"));
    try {
      const replayed = await context.service.replayRun(captured.run.id);
      expect(replayed.cachePurgeWarning).toBe("Cache purge unavailable");
      expect(replayed.run.status).toBe("replayed");
      expect((await context.service.inspectRun(replayed.run.id))?.run.status).toBe("replayed");
      expect((await context.service.listPublicationHistory())[0]?.publication.id).toBe(replayed.publication.id);
    } finally {
      purge.mockRestore();
    }
  });

  it("captures a real-source fixture run, stores a candidate, and publishes it", async () => {
    const context = await createTestContext();
    pools.push(context.pool);

    const captured = await context.service.captureRun("Fixture capture");
    const statsBeforePublish = await context.service.getStats();

    expect(captured.run.status).toBe("completed");
    expect(captured.run.qualityState).toBe("complete");
    expect(captured.candidate?.stats.pendingCases).toBe(617086);
    expect(captured.candidate?.districts).toHaveLength(12);
    expect(captured.candidate?.districts[0]?.districtId).toBe("kullu");
    expect(captured.artifacts.map((artifact) => artifact.artifactType)).toEqual([
      "raw-njdg-html-bundle",
      "snapshot-candidate-json",
    ]);
    expect(statsBeforePublish).toBeNull();

    const published = await context.service.publishRun(captured.run.id, "Fixture publish");
    const stats = await context.service.getStats();
    const districts = await context.service.listDistricts();

    expect(published.run.status).toBe("published");
    expect(stats?.stats.pendingCases).toBe(617086);
    expect(districts?.districts[0]?.districtName).toBe("Kullu");
    expect(districts?.districts).toHaveLength(12);
  });

  it("delivers only the newly committed capture and awaits its digest attempt", async () => {
    let digestFinished = false;
    const sendDigest = vi.fn(async () => {
      await setImmediate();
      digestFinished = true;
      return 1;
    });
    const context = await createTestContext({ newsletter: { sendDigest } });
    pools.push(context.pool);
    const captured = await context.service.captureRun();
    expect(sendDigest).not.toHaveBeenCalled();
    const published = await context.service.publishRun(captured.run.id);
    expect(digestFinished).toBe(true);
    expect(sendDigest).toHaveBeenCalledExactlyOnceWith(published.snapshot.payload, "https://nyaaywatch.in", "HP", "himachal-pradesh");
    await expect(context.service.publishRun(captured.run.id)).rejects.toThrow("not ready to publish");
    await context.service.replayRun(captured.run.id);
    expect(sendDigest).toHaveBeenCalledOnce();
  });

  it("sends the exact committed capture once even when cache purge fails", async () => {
    const sendDigest = vi.fn().mockResolvedValue(1);
    const context = await createTestContext({ newsletter: { sendDigest } });
    pools.push(context.pool);
    const captured = await context.service.captureRun();
    const purge = vi.spyOn(PublicCacheInvalidationService.prototype, "invalidatePublishedData")
      .mockRejectedValue(new Error("fixture purge failure"));
    try {
      await expect(context.service.publishRun(captured.run.id)).rejects.toThrow("fixture purge failure");
      const committed = await context.service.getPublishedSnapshot();
      expect(committed?.runId).toBe(captured.run.id);
      expect(sendDigest).toHaveBeenCalledExactlyOnceWith(committed?.payload, "https://nyaaywatch.in", "HP", "himachal-pradesh");
      await expect(context.service.publishRun(captured.run.id)).rejects.toThrow("not ready to publish");
      expect(sendDigest).toHaveBeenCalledOnce();
      const replay = await context.service.replayRun(captured.run.id);
      expect(replay.cachePurgeWarning).toBe("fixture purge failure");
      expect(sendDigest).toHaveBeenCalledOnce();
    } finally {
      purge.mockRestore();
    }
  });

  it("does not turn a committed publication into a failure when digest delivery fails", async () => {
    const sendDigest = vi.fn().mockRejectedValue(new Error("fixture email failure"));
    const context = await createTestContext({ newsletter: { sendDigest } });
    pools.push(context.pool);
    const captured = await context.service.captureRun();
    const published = await context.service.publishRun(captured.run.id);
    expect(published.run.status).toBe("published");
    expect(sendDigest).toHaveBeenCalledOnce();
  });

  it("blocks publish until a run is completed", async () => {
    const context = await createTestContext();
    pools.push(context.pool);

    await context.pool.query(
      `INSERT INTO runs (
        id, scope_type, scope_code, state_code, source_label, source_snapshot_at, methodology_version, status, quality_state, note
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        "run_manual",
        "lower_court_state",
        "HP",
        "HP",
        "NJDG Himachal district dashboard",
        "2026-04-10T00:00:00.000Z",
        "2026.04-alpha",
        "pending",
        "partial",
        "Pending test run",
      ],
    );

    await expect(context.service.publishRun("run_manual")).rejects.toThrow("not ready to publish");
  });

  it("replays a published run from stored raw evidence and supports rollback", async () => {
    const context = await createTestContext();
    pools.push(context.pool);

    const seeded = await seedTestSnapshot(context.service);
    const replayed = await context.service.replayRun(seeded.run.id, "Replay test");
    const replayInspection = await context.service.inspectRun(replayed.run.id);
    const publicationsAfterReplay = await context.service.listPublications();

    expect(replayed.run.replayOfRunId).toBe(seeded.run.id);
    expect(replayed.run.status).toBe("replayed");
    expect(replayInspection?.artifacts.map((artifact) => artifact.artifactType)).toEqual([
      "raw-njdg-html-bundle",
      "snapshot-candidate-json",
    ]);
    expect(publicationsAfterReplay).toHaveLength(2);
    expect(publicationsAfterReplay[0]?.publishedSnapshotId).toBe(replayed.snapshot.id);

    const rollback = await context.service.rollbackPublication(seeded.publication.id, "Rollback test");
    const publicationsAfterRollback = await context.service.listPublications();
    const activeSnapshot = await context.service.getPublishedSnapshot();

    expect(rollback.action).toBe("rollback");
    expect(publicationsAfterRollback).toHaveLength(3);
    expect(activeSnapshot?.id).toBe(seeded.snapshot.id);

    const history = await context.service.listPublicationHistory();
    expect(history[0]?.publication.id).toBe(rollback.id);
    expect(history[0]?.isActive).toBe(true);
    expect(history[0]?.snapshot.id).toBe(seeded.snapshot.id);
    expect(history[1]?.publication.id).toBe(replayed.publication.id);

    const archive = await context.service.listSnapshotArchive(0, 1);
    expect(archive.total).toBe(2);
    expect(archive.snapshots).toHaveLength(1);
    expect((await context.service.listSnapshotArchive(1, 1)).snapshots).toHaveLength(1);
  });

  it("derives district history, snapshot history, and CSV exports from published snapshots", async () => {
    const context = await createTestContext();
    pools.push(context.pool);

    await insertHistoricalPublishedSnapshot(context.pool, {
      runId: "run_old",
      snapshotId: "snapshot_old",
      publicationId: "publication_old",
      sourceSnapshotAt: "2026-03-31T00:00:00.000Z",
      publishedAt: "2026-04-01T09:00:00.000Z",
      methodologyVersion: "2026.03-alpha",
      omitReferenceDateAt: true,
      districtOverrides: {
        kangra: {
          rank: 2,
          backlogCases: 22880,
          disposalRate: 87.1,
          medianAgeDays: 460,
          filingVsDisposalGap: 12.7,
        },
      },
    });
    const current = await seedTestSnapshot(context.service);
    await context.pool.query(
      `INSERT INTO runs (
        id, scope_type, scope_code, state_code, source_label, source_snapshot_at, methodology_version, status, quality_state, completed_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
      ["run_unpublished", "lower_court_state", "HP", "HP", "test", "2026-05-01T00:00:00.000Z", "test", "completed", "complete"],
    );
    await context.pool.query(
      `INSERT INTO published_snapshots (
        id, run_id, scope_type, scope_code, state_code, payload_version, payload, checksum_sha256
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      ["snapshot_unpublished", "run_unpublished", "lower_court_state", "HP", "HP", 1, JSON.stringify(current.snapshot.payload), "unpublished-checksum"],
    );

    // A rollback can refer to a snapshot that already has a publish event.
    await context.pool.query(
      `INSERT INTO publication_history (
        id, scope_type, scope_code, state_code, published_snapshot_id, action, previous_publication_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      ["publication_repeat", "lower_court_state", "HP", "HP", current.snapshot.id, "rollback", current.publication.id],
    );
    await seedTestSnapshot(createScopedTestService(context.pool, "PB"));

    const query = vi.spyOn(context.pool, "query");
    const detail = await context.service.getDistrictDetail("kangra");
    expect(query).toHaveBeenCalledTimes(2); // Current snapshot + one batch of historical snapshots.
    query.mockRestore();
    const history = await context.service.listSnapshotHistory();
    const archive = await context.service.listSnapshotArchive(0, 1);
    const archiveSecondPage = await context.service.listSnapshotArchive(1, 1);
    const archivePastEnd = await context.service.listSnapshotArchive(2, 1);
    const statewideCsv = await context.service.renderDistrictCsv();
    const districtCsv = await context.service.renderDistrictHistoryCsv("kangra");

    expect(detail?.history).toHaveLength(2);
    expect(detail?.history[0]?.snapshotDate).toBe("2026-03-31T00:00:00.000Z");
    expect(detail?.history[1]?.snapshotDate).toBe("2026-04-10T00:00:00.000Z");
    expect(history).toHaveLength(2);
    expect(history[0]?.snapshot.methodologyVersion).toBe("2026.03-alpha");
    expect(archive.total).toBe(2);
    expect(archive.snapshots[0]?.snapshot.referenceDateAt).toBe("2026-03-31T00:00:00.000Z");
    expect(archiveSecondPage.snapshots[0]?.snapshot.referenceDateAt).toBe("2026-04-10T00:00:00.000Z");
    expect(archivePastEnd).toMatchObject({ snapshots: [], total: 2 });
    expect(statewideCsv).toContain("snapshot_date,source_snapshot_at,reference_date_kind,published_at,methodology_version");
    expect(statewideCsv).toContain("summary");
    expect(districtCsv).toContain("2026-03-31T00:00:00.000Z");
    expect(districtCsv).toContain("2026-04-10T00:00:00.000Z");
  });

  it("can capture an internal Punjab trial without changing the public Himachal scope", async () => {
    const context = await createTestContext({ stateCode: "PB" });
    pools.push(context.pool);

    const captured = await context.service.captureRun("Punjab internal trial capture");

    expect(captured.run.scopeType).toBe("lower_court_state");
    expect(captured.run.scopeCode).toBe("PB");
    expect(captured.run.stateCode).toBe("PB");
    expect(captured.candidate?.snapshot.stateCode).toBe("PB");
    expect(captured.candidate?.snapshot.stateName).toBe("Punjab");
    expect(captured.candidate?.districts).toHaveLength(22);
    expect(captured.candidate?.districts.some((district) => district.districtName === "Ludhiana")).toBe(true);
    expect(captured.candidate?.districts.some((district) => district.districtName === "Kangra")).toBe(false);
    expect(captured.artifacts.map((artifact) => artifact.artifactType)).toEqual([
      "raw-njdg-html-bundle",
      "snapshot-candidate-json",
    ]);
    expect(captured.artifacts.every((artifact) => artifact.objectKey.includes("/pb/"))).toBe(true);
  });

  it("keeps internal Punjab runs isolated from the Himachal-scoped service", async () => {
    const context = await createTestContext();
    pools.push(context.pool);

    const himachalService = createScopedTestService(context.pool, "HP");
    const punjabService = createScopedTestService(context.pool, "PB");
    const capturedPunjab = await punjabService.captureRun("Punjab isolation capture");
    const publishedPunjab = await punjabService.publishRun(capturedPunjab.run.id, "Punjab internal publish");

    await expect(himachalService.rollbackPublication(publishedPunjab.publication.id)).rejects.toThrow("does not belong to HP");
    await expect(himachalService.publishRun(capturedPunjab.run.id)).rejects.toThrow("was not found");
    expect(await himachalService.inspectRun(capturedPunjab.run.id)).toBeNull();
    expect(await himachalService.getPublishedSnapshot()).toBeNull();
    expect((await punjabService.getPublishedSnapshot())?.stateCode).toBe("PB");
    expect((await punjabService.getPublishedSnapshot())?.scopeType).toBe("lower_court_state");
    expect((await himachalService.listSnapshotArchive()).total).toBe(0);
    expect((await punjabService.listSnapshotArchive()).total).toBe(1);
  });
});
