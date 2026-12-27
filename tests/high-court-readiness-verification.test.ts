import { createServer } from "node:http";

import { describe, expect, it } from "vitest";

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
});
