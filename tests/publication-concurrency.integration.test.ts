import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { loadConfig } from "../src/config/env.js";
import { runMigrations } from "../src/db/migrate.js";
import { createFixtureSourceClient } from "../src/dev/fixtures.js";
import { getStateProfile } from "../src/geographies.js";
import { PublishedSnapshotService } from "../src/services/published-snapshot-service.js";
import { InMemoryArtifactStore } from "../src/storage/artifact-store.js";
import { PgWarehouseStore } from "../src/storage/postgres.js";

// Only run against an explicitly supplied, isolated test database.
const databaseUrl = process.env.PUBLICATION_CONCURRENCY_TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;
describePostgres("publication serialization on PostgreSQL", () => {
  let pool: Pool;
  let service: PublishedSnapshotService;

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl });
    await runMigrations(pool);
    const config = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl!,
      AZURE_STORAGE_CONNECTION_STRING: "UseDevelopmentStorage=true",
      AZURE_STORAGE_CONTAINER: "artifacts",
      DEPLOY_ENV: "dev",
      OPERATOR_API_TOKEN: "test-only",
      STATE_CODE: "HP",
      CANONICAL_HOST: "nyaaywatch.in",
    });
    service = new PublishedSnapshotService(config, getStateProfile("HP"),
      PgWarehouseStore.fromPool(pool), new InMemoryArtifactStore(), createFixtureSourceClient("HP"));
  });
  afterAll(async () => { await pool?.end(); });

  it("rejects a stale completed candidate and serializes duplicate attempts and rollback", async () => {
    const old = await service.captureRun();
    const fresh = await service.captureRun();
    const current = await service.publishRun(fresh.run.id);
    await expect(service.publishRun(old.run.id)).rejects.toThrow("superseded");
    expect((await service.getPublishedSnapshot())?.id).toBe(current.snapshot.id);

    const next = await service.captureRun();
    const attempts = await Promise.allSettled([
      service.publishRun(next.run.id), service.publishRun(next.run.id),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
    const nextPublication = (await service.listPublications())[0]!;
    expect(nextPublication.previousPublicationId).toBe(current.publication.id);
    expect(await service.listPublications()).toHaveLength(2);

    const another = await service.captureRun();
    await Promise.all([
      service.publishRun(another.run.id),
      service.rollbackPublication(current.publication.id),
    ]);
    const history = await service.listPublications();
    expect(history).toHaveLength(4);
    expect(history[0]?.previousPublicationId).toBe(history[1]?.id);
    expect(history[1]?.previousPublicationId).toBe(nextPublication.id);
  });
});
