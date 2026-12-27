import { randomUUID } from "node:crypto";

import { createApp } from "../api/app.js";
import { loadConfig, type AppConfig } from "../config/env.js";
import { createMemoryPool } from "../db/memory-pool.js";
import { createFixtureSourceClient } from "../dev/fixtures.js";
import { buildPreviewSupremeCourtCaptureBundle } from "../dev/supreme-court-fixture.js";
import { getStateProfile, listStateProfiles, type SupportedStateCode } from "../geographies.js";
import { listHighCourtProfiles, type SupportedHighCourtCode } from "../high-courts.js";
import { createHighCourtSourceClient } from "../ingest/high-court-source-client.js";
import { PublishedHighCourtSnapshotService } from "../services/published-high-court-snapshot-service.js";
import { PublishedSupremeCourtSnapshotService } from "../services/published-supreme-court-snapshot-service.js";
import { PublishedSnapshotService } from "../services/published-snapshot-service.js";
import { InMemoryArtifactStore } from "../storage/artifact-store.js";
import { PgWarehouseStore } from "../storage/postgres.js";
import { getSupremeCourtProfile } from "../supreme-court.js";

export interface AppRuntime {
  app: ReturnType<typeof createApp>;
  config: AppConfig;
  close(): Promise<void>;
}

export async function createPreviewRuntime(rawEnv: NodeJS.ProcessEnv = process.env): Promise<AppRuntime> {
  const pool = await createMemoryPool();
  const config = loadConfig({
    ...rawEnv,
    NODE_ENV: rawEnv.NODE_ENV ?? "production",
    DATABASE_URL: rawEnv.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/nyaaywatch-preview",
    AZURE_STORAGE_CONNECTION_STRING: rawEnv.AZURE_STORAGE_CONNECTION_STRING ?? "UseDevelopmentStorage=true",
    AZURE_STORAGE_CONTAINER: rawEnv.AZURE_STORAGE_CONTAINER ?? "artifacts",
    DEPLOY_ENV: rawEnv.DEPLOY_ENV ?? "dev",
    OPERATOR_API_TOKEN: rawEnv.OPERATOR_API_TOKEN ?? `preview-disabled-${randomUUID()}`,
    ENABLE_OPERATOR_ROUTES: rawEnv.ENABLE_OPERATOR_ROUTES ?? "false",
    STATE_CODE: rawEnv.STATE_CODE ?? "HP",
  });
  const profile = getStateProfile(config.STATE_CODE);

  const store = PgWarehouseStore.fromPool(pool);
  const artifactStore = new InMemoryArtifactStore();
  const sourceClient = createFixtureSourceClient(config.STATE_CODE);
  const service = new PublishedSnapshotService(config, profile, store, artifactStore, sourceClient);
  const publicServices = Object.fromEntries(
    listStateProfiles().map((publicProfile) => {
      const publicService =
        publicProfile.stateCode === config.STATE_CODE
          ? service
          : new PublishedSnapshotService(
              { ...config, STATE_CODE: publicProfile.stateCode } satisfies AppConfig,
              publicProfile,
              store,
              artifactStore,
              createFixtureSourceClient(publicProfile.stateCode),
            );
      return [publicProfile.stateCode, publicService];
    }),
  ) as Partial<Record<SupportedStateCode, PublishedSnapshotService>>;
  const highCourtServices = Object.fromEntries(
    listHighCourtProfiles().map((highCourtProfile) => [
      highCourtProfile.courtCode,
      new PublishedHighCourtSnapshotService(
        config,
        highCourtProfile,
        store,
        artifactStore,
        createHighCourtSourceClient(highCourtProfile.courtCode),
      ),
    ]),
  ) as Partial<Record<SupportedHighCourtCode, PublishedHighCourtSnapshotService>>;
  const supremeCourtService = new PublishedSupremeCourtSnapshotService(
    config,
    getSupremeCourtProfile(),
    store,
    artifactStore,
    { captureLatest: async () => buildPreviewSupremeCourtCaptureBundle() },
  );
  const stateCapture = await service.captureRun("Preview fixture capture.");
  await service.publishRun(stateCapture.run.id, "Preview published snapshot.");
  const supremeCourtCapture = await supremeCourtService.captureRun("Preview Supreme Court fixture capture.");
  await supremeCourtService.publishRun(supremeCourtCapture.run.id, "Preview Supreme Court published snapshot.");

  return {
    app: createApp(config, service, publicServices, highCourtServices, supremeCourtService, pool),
    config,
    async close() {
      await pool.end();
    },
  };
}
