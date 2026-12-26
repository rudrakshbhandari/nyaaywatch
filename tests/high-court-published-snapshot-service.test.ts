import { PublicCacheInvalidationService } from "../src/services/public-cache-invalidation.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DataType, newDb } from "pg-mem";
import type { Pool } from "pg";

import type { AppConfig } from "../src/config/env.js";
import { loadConfig } from "../src/config/env.js";
import { runMigrations } from "../src/db/migrate.js";
import { getHighCourtProfile } from "../src/high-courts.js";
import type { HighCourtCaptureBundle } from "../src/domain/high-court-capture-schema.js";
import type { HighCourtSourceClient } from "../src/ingest/high-court-source-client.js";
import { PublishedHighCourtSnapshotService } from "../src/services/published-high-court-snapshot-service.js";
import { InMemoryArtifactStore } from "../src/storage/artifact-store.js";
import { PgWarehouseStore } from "../src/storage/postgres.js";
import { buildHimachalHighCourtCaptureBundle } from "./fixtures/high-court.js";

describe("PublishedHighCourtSnapshotService", () => {
  const pools: Array<{ end: () => Promise<void> }> = [];

  afterEach(async () => {
    while (pools.length > 0) {
      await pools.pop()?.end();
    }
  });

  it("keeps a committed replay published when the cache purge fails", async () => {
    const context = await createHighCourtTestContext();
    pools.push(context.pool);
    const captured = await context.service.captureRun();
    await context.service.publishRun(captured.run.id);
    const purge = vi.spyOn(PublicCacheInvalidationService.prototype, "invalidateHighCourtRoutes")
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

  it("captures a High Court run, stores a candidate, and publishes it with the explicit captured_at fallback", async () => {
    const context = await createHighCourtTestContext();
    pools.push(context.pool);

    const captured = await context.service.captureRun("High Court fixture capture");
    const statsBeforePublish = await context.service.getStats();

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

    const published = await context.service.publishRun(captured.run.id, "High Court fixture publish");
    const stats = await context.service.getStats();
    const trends = await context.service.getTrends();

    expect(published.run.status).toBe("published");
    expect(stats?.snapshot.referenceDateKind).toBe("captured_at");
    expect(stats?.snapshot.sourceSnapshotAt).toBeNull();
    expect(stats?.stats.pendingTotalCases).toBe(105599);
    expect(trends?.trends).toHaveLength(1);
  });

  it("replays a published High Court run from stored evidence and supports rollback", async () => {
    const context = await createHighCourtTestContext();
    pools.push(context.pool);

    const captured = await context.service.captureRun("Initial High Court capture");
    const seeded = await context.service.publishRun(captured.run.id, "Initial High Court publish");
    const replayed = await context.service.replayRun(seeded.run.id, "High Court replay");
    const replayInspection = await context.service.inspectRun(replayed.run.id);
    const publicationsAfterReplay = await context.service.listPublications();

    expect(replayed.run.replayOfRunId).toBe(seeded.run.id);
    expect(replayed.run.status).toBe("replayed");
    expect(replayed.run.scopeType).toBe("high_court");
    expect(replayInspection?.artifacts.map((artifact) => artifact.artifactType)).toEqual([
      "raw-high-court-html-bundle",
      "high-court-snapshot-candidate-json",
    ]);
    expect(publicationsAfterReplay).toHaveLength(2);
    expect(publicationsAfterReplay[0]?.publishedSnapshotId).toBe(replayed.snapshot.id);

    const rollback = await context.service.rollbackPublication(seeded.publication.id, "High Court rollback");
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

    const firstArchivePage = await context.service.listSnapshotArchive(0, 1);
    const secondArchivePage = await context.service.listSnapshotArchive(1, 1);
    expect(firstArchivePage.total).toBe(2);
    expect(firstArchivePage.snapshots.map((entry) => entry.snapshot.publishedFromRunId)).toEqual([seeded.run.id]);
    expect(secondArchivePage.snapshots.map((entry) => entry.snapshot.publishedFromRunId)).toEqual([replayed.run.id]);
  });
});

async function createHighCourtTestContext() {
  const db = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
  // pg-mem has no advisory locks; these isolated databases have one migrator.
  db.public.registerFunction({
    name: "pg_advisory_xact_lock",
    args: [DataType.integer],
    returns: DataType.integer,
    implementation: () => 0,
  });
  db.public.registerFunction({
    name: "version",
    returns: DataType.text,
    implementation: () => "pg-mem",
  });

  db.public.registerFunction({
    name: "pg_advisory_xact_lock",
    args: [DataType.integer, DataType.integer],
    returns: DataType.integer,
    implementation: () => 0,
    impure: true,
  });
  db.public.registerFunction({
    name: "clock_timestamp",
    returns: DataType.timestamptz,
    implementation: () => new Date(),
    impure: true,
  });

  const adapter = db.adapters.createPg();
  const pool = new adapter.Pool() as Pool;
  await runMigrations(pool);

  const config = createTestConfig();
  const store = PgWarehouseStore.fromPool(pool);
  const artifactStore = new InMemoryArtifactStore();
  const service = new PublishedHighCourtSnapshotService(
    config,
    getHighCourtProfile("HPHC"),
    store,
    artifactStore,
    new StaticHighCourtSourceClient(buildHimachalHighCourtCaptureBundle()),
  );

  return { pool, config, service };
}

class StaticHighCourtSourceClient implements HighCourtSourceClient {
  constructor(private readonly bundle: HighCourtCaptureBundle) {}

  async captureLatest(): Promise<HighCourtCaptureBundle> {
    return structuredClone(this.bundle);
  }
}

function createTestConfig(): AppConfig {
  return loadConfig({
    NODE_ENV: "test",
    PORT: "3000",
    DATABASE_URL: "postgres://postgres:postgres@localhost:5432/nyaaywatch",
    AZURE_STORAGE_ACCOUNT_URL: "https://nyaaywatchtest.blob.core.windows.net",
    AZURE_STORAGE_CONTAINER: "artifacts",
    DEPLOY_ENV: "dev",
    OPERATOR_API_TOKEN: "operator-test-token",
    STATE_CODE: "HP",
    CANONICAL_HOST: "nyaaywatch.in",
    LEGACY_HOSTS: "nyaaywatch.com,www.nyaaywatch.com",
  });
}
