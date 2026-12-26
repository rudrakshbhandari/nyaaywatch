import { PublicCacheInvalidationService } from "../src/services/public-cache-invalidation.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../src/config/env.js";
import type { SupremeCourtCaptureBundle } from "../src/domain/supreme-court-capture-schema.js";
import type { SupremeCourtSourceClient } from "../src/ingest/supreme-court-source-client.js";
import { getSupremeCourtProfile } from "../src/supreme-court.js";
import { PublishedSupremeCourtSnapshotService } from "../src/services/published-supreme-court-snapshot-service.js";
import { InMemoryArtifactStore } from "../src/storage/artifact-store.js";
import { PgWarehouseStore } from "../src/storage/postgres.js";
import { runMigrations } from "../src/db/migrate.js";
import { DataType, newDb } from "pg-mem";
import type { Pool } from "pg";
import { buildSupremeCourtCaptureBundle } from "./fixtures/supreme-court.js";

describe("PublishedSupremeCourtSnapshotService", () => {
  const pools: Array<{ end: () => Promise<void> }> = [];

  afterEach(async () => {
    while (pools.length > 0) {
      await pools.pop()?.end();
    }
  });

  it("keeps a committed replay published when the cache purge fails", async () => {
    const context = await createSupremeCourtTestContext();
    pools.push(context.pool);
    const captured = await context.service.captureRun();
    await context.service.publishRun(captured.run.id);
    const purge = vi.spyOn(PublicCacheInvalidationService.prototype, "invalidateSupremeCourtRoutes")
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

  it("captures and publishes a Supreme Court snapshot candidate through the internal lifecycle", async () => {
    const context = await createSupremeCourtTestContext();
    pools.push(context.pool);

    const capture = await context.service.captureRun("Test Supreme Court capture.");
    expect(capture.run.scopeType).toBe("supreme_court");
    expect(capture.run.scopeCode).toBe("SCI");
    expect(capture.run.stateCode).toBe("SCI");
    expect(capture.candidate?.snapshot.courtTier).toBe("supreme_court");
    expect(capture.candidate?.snapshot.referenceDateKind).toBe("captured_at");

    const published = await context.service.publishRun(capture.run.id, "Test Supreme Court publish.");
    expect(published.run.status).toBe("published");
    expect((published.snapshot.payload as any).snapshot.courtCode).toBe("SCI");

    const replayed = await context.service.replayRun(published.run.id, "Test Supreme Court replay.");
    expect(replayed.run.status).toBe("replayed");
    expect(replayed.run.replayOfRunId).toBe(published.run.id);
    expect((replayed.snapshot.payload as any).snapshot.replayedFromRunId).toBe(published.run.id);

    const history = await context.service.listPublicationHistory();
    expect(history).toHaveLength(2);
    expect(history[0]?.run.replayOfRunId).toBe(published.run.id);
    expect(history[0]?.stats.pendingTotalCases).toBe(92245);

    const firstArchivePage = await context.service.listSnapshotArchive(0, 1);
    const secondArchivePage = await context.service.listSnapshotArchive(1, 1);
    expect(firstArchivePage.total).toBe(2);
    expect(firstArchivePage.snapshots.map((entry) => entry.snapshot.publishedFromRunId)).toEqual([published.run.id]);
    expect(secondArchivePage.snapshots.map((entry) => entry.snapshot.publishedFromRunId)).toEqual([replayed.run.id]);
  });
});

async function createSupremeCourtTestContext() {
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

  const config = loadConfig({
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

  return {
    pool,
    service: new PublishedSupremeCourtSnapshotService(
      config,
      getSupremeCourtProfile(),
      PgWarehouseStore.fromPool(pool),
      new InMemoryArtifactStore(),
      new StaticSupremeCourtSourceClient(buildSupremeCourtCaptureBundle()),
    ),
  };
}

class StaticSupremeCourtSourceClient implements SupremeCourtSourceClient {
  constructor(private readonly bundle: SupremeCourtCaptureBundle) {}

  async captureLatest(): Promise<SupremeCourtCaptureBundle> {
    return this.bundle;
  }
}
