import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, type URL } from "node:url";

import { Pool } from "pg";

import { loadConfig } from "../config/env.js";

export function resolveMigrationsDirectory(moduleUrl: string | URL = import.meta.url): string {
  const moduleDirectory = dirname(fileURLToPath(moduleUrl));
  const candidateDirectories = [
    join(moduleDirectory, "migrations"),
    resolve(moduleDirectory, "..", "..", "..", "src", "db", "migrations"),
  ];

  for (const candidateDirectory of candidateDirectories) {
    if (existsSync(candidateDirectory)) {
      return candidateDirectory;
    }
  }

  throw new Error(
    `Unable to locate SQL migrations directory. Checked: ${candidateDirectories.join(", ")}`,
  );
}

const migrationsDirectory = resolveMigrationsDirectory();

export async function runMigrations(pool: Pick<Pool, "connect">): Promise<string[]> {
  const migrationFiles = (await readdir(migrationsDirectory))
    .filter((fileName) => fileName.endsWith(".sql"))
    .sort();

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      // One transaction-scoped lock serializes schema initialization and ledger
      // reads across app instances, including the very first startup.
      await client.query("SELECT pg_advisory_xact_lock(1479331329)");
      await client.query(
        `CREATE TABLE IF NOT EXISTS schema_migrations (
          id TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
      );

      const appliedResult = await client.query<{ id: string }>("SELECT id FROM schema_migrations");
      const applied = new Set(appliedResult.rows.map((row) => row.id));
      const executed: string[] = [];

      for (const fileName of migrationFiles) {
        if (applied.has(fileName)) {
          continue;
        }

        const sql = await readFile(join(migrationsDirectory, fileName), "utf8");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [fileName]);
        executed.push(fileName);
      }
      await client.query("COMMIT");
      return executed;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = new Pool({ connectionString: config.DATABASE_URL });
  try {
    const executed = await runMigrations(pool);
    if (executed.length === 0) {
      console.log("No new migrations.");
    } else {
      console.log(`Applied migrations: ${executed.join(", ")}`);
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
