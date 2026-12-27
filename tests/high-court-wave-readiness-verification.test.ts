import { describe, expect, it, vi } from "vitest";

vi.mock("../src/high-courts.js", () => ({
  listHighCourtProfiles: vi.fn(() => [
    {
      courtSlug: "himachal",
      sourceReviewStatus: "reviewed",
    },
    {
      courtSlug: "uttar-pradesh",
      sourceReviewStatus: "queued",
    },
    {
      courtSlug: "rajasthan",
      sourceReviewStatus: "queued",
    },
  ]),
}));

vi.mock("../src/dev/high-court-readiness-verification.js", () => ({
  verifyHighCourtInternalReadiness: vi.fn(async (_baseUrl: string, _operatorToken: string, { courtSlug }: { courtSlug: string }) => ({
    target: { courtSlug },
    gates: {
      hasPublishedSnapshot: courtSlug !== "rajasthan",
      hasReplayEvidence: courtSlug === "himachal",
      hasRollbackEvidence: courtSlug === "himachal",
      internalProofBarSatisfied: courtSlug === "himachal",
    },
  })),
}));

describe("verifyHighCourtInternalWaveReadiness", () => {
  it("filters by queued courts when requested and aggregates gate totals", async () => {
    const { verifyHighCourtInternalWaveReadiness } = await import("../src/dev/high-court-wave-readiness-verification.js");

    const summary = await verifyHighCourtInternalWaveReadiness("https://nyaaywatch.in/", "operator-token", {
      sourceReviewStatus: "queued",
      now: new Date("2026-04-19T10:00:00.000Z"),
    });

    expect(summary.baseUrl).toBe("https://nyaaywatch.in");
    expect(summary.scope.courtSlugs).toEqual(["uttar-pradesh", "rajasthan"]);
    expect(summary.totals).toEqual({
      configuredCourts: 2,
      readyCourts: 0,
      publishedCourts: 1,
      replayReadyCourts: 0,
      rollbackReadyCourts: 0,
    });
  });

  it("uses explicit court slugs when provided", async () => {
    const { verifyHighCourtInternalWaveReadiness } = await import("../src/dev/high-court-wave-readiness-verification.js");

    const summary = await verifyHighCourtInternalWaveReadiness("https://nyaaywatch.in", "operator-token", {
      courtSlugs: ["himachal", "rajasthan"],
      sourceReviewStatus: "queued",
      now: new Date("2026-04-19T10:00:00.000Z"),
    });

    expect(summary.scope.courtSlugs).toEqual(["himachal", "rajasthan"]);
    expect(summary.totals.readyCourts).toBe(1);
    expect(summary.courts.map((court) => court.target.courtSlug)).toEqual(["himachal", "rajasthan"]);
  });

  it("parses comma-separated court slugs and review-status flags", async () => {
    const { readCourtSlugs, resolveSourceReviewStatus } = await import("../src/dev/high-court-wave-readiness-verification.js");

    expect(readCourtSlugs(" himachal, uttar-pradesh ,rajasthan ")).toEqual(["himachal", "uttar-pradesh", "rajasthan"]);
    expect(resolveSourceReviewStatus("queued")).toBe("queued");
    expect(resolveSourceReviewStatus(undefined)).toBe("all");
    expect(() => resolveSourceReviewStatus("invalid")).toThrow("Unsupported source review status: invalid");
  });
});
