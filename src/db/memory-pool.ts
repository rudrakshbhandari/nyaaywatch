import { DataType, newDb } from "pg-mem";
import type { Pool } from "pg";

import { runMigrations } from "./migrate.js";

export async function createMemoryPool() {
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
  return pool;
}
