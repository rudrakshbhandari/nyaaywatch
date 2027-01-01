import { expect, it } from "vitest";
import { createVerificationContext } from "./fixtures/verification.js";
import { insertHistoricalPublishedSnapshot } from "./helpers.js";

it("breaks archive date ties by snapshot ID and ignores publications from another tier", async () => {
  const { pool, service } = await createVerificationContext();
  for (const id of [3, 2, 1]) {
    await insertHistoricalPublishedSnapshot(pool, {
      runId: `run_${id}`,
      snapshotId: `snapshot_${id}`,
      publicationId: `publication_${id}`,
      sourceSnapshotAt: "2026-03-31T00:00:00.000Z",
      publishedAt: "2026-04-01T09:00:00.000Z",
      pendingCases: id,
    });
  }
  await pool.query("UPDATE publication_history SET scope_type = 'high_court' WHERE id = 'publication_2'");

  const page = await service.listSnapshotArchive();
  expect(page.total).toBe(2);
  expect(page.snapshots.map((entry) => entry.stats.pendingCases)).toEqual([1, 3]);
});
