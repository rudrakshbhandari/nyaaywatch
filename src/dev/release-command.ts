import { Pool } from "pg";

import { loadConfig } from "../config/env.js";
import { getStateProfile, getStateProfileByCodeOrSlug } from "../geographies.js";
import { NjdgStateSourceClient } from "../ingest/himachal-source-client.js";
import { PublishedSnapshotService } from "../services/published-snapshot-service.js";
import { createArtifactStore } from "../storage/artifact-store.js";
import { PgWarehouseStore } from "../storage/postgres.js";
import { readFlag } from "./cli-flags.js";

export async function runReleaseCommand(
  stateCode: string | undefined,
  buildSummary: (service: PublishedSnapshotService) => Promise<unknown>,
) {
  const config = loadConfig({
    ...process.env,
    ...(stateCode ? { STATE_CODE: stateCode } : {}),
  });
  const profile = getStateProfile(config.STATE_CODE);
  const pool = new Pool({ connectionString: config.DATABASE_URL });

  try {
    const service = new PublishedSnapshotService(
      config,
      profile,
      PgWarehouseStore.fromPool(pool),
      createArtifactStore(config),
      new NjdgStateSourceClient(profile),
    );
    const summary = await buildSummary(service);
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await pool.end();
  }
}

export function resolveStateCode(args: string[]) {
  const selected = readFlag(args, "--state-slug") ?? readFlag(args, "--state") ?? process.env.STATE_SLUG;
  if (!selected) {
    return undefined;
  }

  const profile = getStateProfileByCodeOrSlug(selected);
  if (!profile) {
    throw new Error(`Unsupported state selector: ${selected}`);
  }

  return profile.stateCode;
}
