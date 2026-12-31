import { createServer } from "node:http";

import { describe, expect, it, onTestFinished, vi } from "vitest";

import { InMemoryArtifactStore } from "../src/storage/artifact-store.js";
import { createVerificationContext, listen } from "./fixtures/verification.js";
import { createTestApp, seedTestHighCourtSnapshot } from "./helpers.js";
import { verifyHighCourtInternalReadiness } from "../src/dev/high-court-readiness-verification.js";

describe("verifyHighCourtInternalReadiness", () => {
  it("verifies the internal Himachal High Court operator namespace and proof-cycle evidence", async () => {
    const context = await createVerificationContext();
    const highCourtService = context.highCourtServices.HPHC;
    if (!highCourtService) {
      throw new Error("Expected Himachal High Court test service.");
    }

    const published = await seedTestHighCourtSnapshot(highCourtService);
    await highCourtService.replayRun(published.run.id, "Replay High Court proof cycle");
    await highCourtService.rollbackPublication(published.publication.id, "Rollback High Court proof cycle");

    const app = createTestApp(context.config, context.service, context.publicServices, context.highCourtServices);
    const baseUrl = await listen(createServer(app));

    const result = await verifyHighCourtInternalReadiness(
      baseUrl,
      context.config.OPERATOR_API_TOKEN,
      { courtSlug: "himachal" },
    );

    expect(result.target.courtCode).toBe("HPHC");
    expect(result.operatorAuthProtected).toBe(true);
    expect(result.snapshot?.referenceDateKind).toBe("captured_at");
    expect(result.internalEvidence.runCount).toBeGreaterThanOrEqual(2);
    expect(result.internalEvidence.publishCount).toBeGreaterThanOrEqual(2);
    expect(result.internalEvidence.rollbackCount).toBeGreaterThanOrEqual(1);
    expect(result.internalEvidence.replayedRunCount).toBeGreaterThanOrEqual(1);
    expect(result.internalEvidence.latestRunScopeType).toBe("high_court");
    expect(result.internalEvidence.latestRunScopeCode).toBe("HPHC");
    expect(result.internalEvidence.latestPublicationScopeType).toBe("high_court");
    expect(result.internalEvidence.latestPublicationScopeCode).toBe("HPHC");
    expect(result.gates.hasPublishedSnapshot).toBe(true);
    expect(result.gates.hasReplayEvidence).toBe(true);
    expect(result.gates.hasRollbackEvidence).toBe(true);
    expect(result.gates.referenceDateContractDefensible).toBe(true);
    expect(result.gates.canonicalScopeAligned).toBe(true);
    expect(result.gates.internalProofBarSatisfied).toBe(true);
  });

  it("does not count a pending or failed replay even with a published snapshot and rollback", async () => {
    const context = await createVerificationContext();
    const service = context.highCourtServices.HPHC!;
    const published = await seedTestHighCourtSnapshot(service);
    await seedTestHighCourtSnapshot(service);
    await service.rollbackPublication(published.publication.id, "Rollback before replay");

    const app = createTestApp(context.config, context.service, context.publicServices, context.highCourtServices);
    const baseUrl = await listen(createServer(app));
    const verify = () => verifyHighCourtInternalReadiness(baseUrl, context.config.OPERATOR_API_TOKEN, { courtSlug: "himachal" });

    const copy = vi.spyOn(InMemoryArtifactStore.prototype, "copyObject").mockImplementationOnce(async () => {
      const pending = await verify();
      expect(pending.internalEvidence.latestRunStatus).toBe("pending");
      expect.soft(pending.gates.hasReplayEvidence).toBe(false);
      expect.soft(pending.gates.internalProofBarSatisfied).toBe(false);
      throw new Error("Simulated copy failure");
    });
    onTestFinished(() => { copy.mockRestore(); });
    await expect(service.replayRun(published.run.id)).rejects.toThrow("Simulated copy failure");

    const failed = await verify();
    expect(failed.internalEvidence.latestRunStatus).toBe("failed");
    expect(failed.gates.hasRollbackEvidence).toBe(true);
    expect(failed.gates.hasReplayEvidence).toBe(false);
    expect(failed.gates.internalProofBarSatisfied).toBe(false);
    expect(failed.internalEvidence.replayedRunCount).toBe(0);
  });
});
