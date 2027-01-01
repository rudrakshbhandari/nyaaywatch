import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { describe, expect, it, vi } from "vitest";

import { createVerificationContext, listen } from "./fixtures/verification.js";
import { buildPunjabTestSnapshot, createTestApp, insertPublishedSnapshot, seedTestSnapshot } from "./helpers.js";
import { buildPostpublishSummary, buildPrepublishSummary, recordReleaseHistory } from "../src/dev/release-ops.js";

describe("release ops helpers", () => {
  it("builds a prepublish summary with the current rollback target", async () => {
    const context = await createVerificationContext();
    const initial = await seedTestSnapshot(context.service);
    const captured = await context.service.captureRun("Second run for prepublish review.");
    const app = createTestApp(context.config, context.service);
    const baseUrl = await listen(createServer(app));

    const summary = await buildPrepublishSummary(
      context.service,
      baseUrl,
      captured.run.id,
    );

    expect(summary.targetRun.id).toBe(captured.run.id);
    expect(summary.targetRun.status).toBe("completed");
    expect(summary.targetRun.candidateReady).toBe(true);
    expect(summary.rollbackTarget?.publication.id).toBe(initial.publication.id);
  });

  it.each(["publishedFromRunId", "publishedAt"] as const)("rejects consistent public responses for a different %s before writing evidence", async (field) => {
    const context = await createVerificationContext();
    const published = await seedTestSnapshot(context.service);
    const history = await context.service.listPublicationHistory();
    const active = history[0]!;
    if (field === "publishedFromRunId") {
      active.run.id = "run_different";
      active.snapshot.publishedFromRunId = active.run.id;
    } else {
      active.snapshot.publishedAt = "2025-01-01T00:00:00.000Z";
    }
    vi.spyOn(context.service, "listPublicationHistory").mockResolvedValueOnce(history);

    const baseUrl = await listen(createServer(createTestApp(context.config, context.service)));
    const outputDir = await mkdtemp(join(tmpdir(), "nyaaywatch-release-mismatch-"));
    await expect(buildPostpublishSummary(
      context.service, baseUrl, published.publication.id, join(outputDir, "evidence.md"),
    )).rejects.toThrow("Public snapshot does not match active publication");
    expect(await readdir(outputDir)).toEqual([]);
  });

  it("writes a postpublish evidence file for the active publication", async () => {
    const context = await createVerificationContext();
    await seedTestSnapshot(context.service);
    const captured = await context.service.captureRun("Second run for publish.");
    const published = await context.service.publishRun(captured.run.id, "Publish second run.");
    const app = createTestApp(context.config, context.service);
    const baseUrl = await listen(createServer(app));

    const outputDir = await mkdtemp(join(tmpdir(), "nyaaywatch-release-evidence-"));
    const outputPath = join(outputDir, `${published.publication.id}.md`);
    const summary = await buildPostpublishSummary(
      context.service,
      baseUrl,
      published.publication.id,
      outputPath,
    );
    const fileContents = await readFile(outputPath, "utf8");

    expect(summary.publication.publication.id).toBe(published.publication.id);
    expect(summary.evidencePath).toBe(outputPath);
    expect(summary.evidenceJsonPath).toBe(join(outputDir, `${published.publication.id}.json`));
    expect(fileContents).toContain("# Release Evidence");
    expect(fileContents).toContain(`Public URL: \`${baseUrl}/states/himachal\``);
    expect(fileContents).toContain(published.publication.id);

    const nested = join(outputDir, "v1.2", "evidence");
    const pair = await buildPostpublishSummary(context.service, summary.baseUrl, published.publication.id, nested);
    expect(pair.evidenceJsonPath).toBe(`${nested}.json`);
    const json = await readFile(pair.evidenceJsonPath, "utf8");
    expect(JSON.parse(json).publication.publication.id).toBe(published.publication.id);
    await expect(buildPostpublishSummary(
      context.service, summary.baseUrl, published.publication.id, pair.evidenceJsonPath,
    )).rejects.toThrow("Markdown output path");
    expect(await readFile(pair.evidenceJsonPath, "utf8")).toBe(json);
  });

  it("records a tracked release-history entry for the active publication", async () => {
    const context = await createVerificationContext();
    await seedTestSnapshot(context.service);
    const captured = await context.service.captureRun("Second run for tracked history.");
    const published = await context.service.publishRun(captured.run.id, "Publish tracked history run.");
    const app = createTestApp(context.config, context.service);
    const baseUrl = await listen(createServer(app));

    const outputDir = await mkdtemp(join(tmpdir(), "nyaaywatch-release-record-"));
    const historyPath = join(outputDir, "RELEASE_HISTORY.md");
    const result = await recordReleaseHistory(context.service, {
      baseUrl,
      publicationId: published.publication.id,
      reviewer: "codex",
      note: "Tracked publish",
      historyPath,
      outputPath: join(outputDir, `${published.publication.id}.md`),
    });
    const historyContents = await readFile(historyPath, "utf8");
    const jsonContents = await readFile(result.evidenceJsonPath, "utf8");

    expect(result.historyPath).toBe(historyPath);
    expect(historyContents).toContain(published.publication.id);
    expect(historyContents).toContain("Tracked publish");
    expect(historyContents).toContain(`Public URL: \`${baseUrl}/states/himachal\``);
    expect(jsonContents).toContain("\"publication\"");
  });

  it("records the state-scoped public URL for Punjab release history", async () => {
    const context = await createVerificationContext();
    await seedTestSnapshot(context.service);
    const payload = buildPunjabTestSnapshot();
    await insertPublishedSnapshot(context.pool, {
      publicationId: "publication_pb_release_record",
      snapshotId: "snapshot_pb_release_record",
      runId: payload.snapshot.publishedFromRunId!,
      stateCode: "PB",
      payload,
    });
    const app = createTestApp(context.config, context.service, context.publicServices);
    const baseUrl = await listen(createServer(app));

    const outputDir = await mkdtemp(join(tmpdir(), "nyaaywatch-release-record-pb-"));
    const historyPath = join(outputDir, "RELEASE_HISTORY.md");
    const result = await recordReleaseHistory(context.publicServices.PB!, {
      baseUrl,
      publicationId: "publication_pb_release_record",
      reviewer: "codex",
      historyPath,
      outputPath: join(outputDir, "publication_pb_release_record.md"),
    });
    const historyContents = await readFile(historyPath, "utf8");

    expect(result.currentPublicRelease.target.stateCode).toBe("PB");
    expect(historyContents).toContain(`Public URL: \`${baseUrl}/states/punjab\``);
  });
});
