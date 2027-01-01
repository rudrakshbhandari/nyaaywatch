import { describe, expect, it } from "vitest";

import { SupremeCourtSnapshotCandidateSchema } from "../src/domain/supreme-court-snapshot-candidate-schema.js";
import {
  SupremeCourtPublishedSnapshotSchema,
  type SupremeCourtPublishedSnapshot,
} from "../src/domain/supreme-court-snapshot-schema.js";
import { buildSupremeCourtCaptureBundle } from "./fixtures/supreme-court.js";
import { extractSupremeCourtCaptureBundle, type ExtractedSupremeCourtSnapshot } from "../src/extract/supreme-court-njdg-html.js";
import { buildSupremeCourtSnapshotCandidate } from "../src/normalize/supreme-court-snapshot-candidate.js";

type PublishedSnapshotInput = {
  referenceDateAt: string;
  institutedLastMonthTotalCases: number;
  disposedLastMonthTotalCases: number;
};

function makePublishedSnapshot(input: PublishedSnapshotInput): SupremeCourtPublishedSnapshot {
  return {
    snapshot: {
      courtTier: "supreme_court",
      courtCode: "SCI",
      courtSlug: "supreme-court",
      courtName: "Supreme Court of India",
      sourceName: "Supreme Court NJDG dashboard",
      sourceSnapshotAt: null,
      referenceDateAt: input.referenceDateAt,
      referenceDateKind: "captured_at",
      publishedAt: input.referenceDateAt,
      methodologyVersion: "2026.04-supreme-court-draft",
      qualityState: "complete",
      freshnessDays: 0,
      sourceAttribution: "Supreme Court of India National Judicial Data Grid",
    },
    stats: {
      pendingCivilRegisteredCases: 0,
      pendingCivilUnregisteredCases: 0,
      pendingCivilTotalCases: 0,
      pendingCriminalRegisteredCases: 0,
      pendingCriminalUnregisteredCases: 0,
      pendingCriminalTotalCases: 0,
      pendingRegisteredCases: 0,
      pendingUnregisteredCases: 0,
      pendingTotalCases: 0,
      institutedLastMonthCivilCases: 0,
      institutedLastMonthCriminalCases: 0,
      institutedLastMonthTotalCases: input.institutedLastMonthTotalCases,
      disposedLastMonthCivilCases: 0,
      disposedLastMonthCriminalCases: 0,
      disposedLastMonthTotalCases: input.disposedLastMonthTotalCases,
      institutedCurrentYearCivilCases: 0,
      institutedCurrentYearCriminalCases: 0,
      institutedCurrentYearTotalCases: 0,
      disposedCurrentYearCivilCases: 0,
      disposedCurrentYearCriminalCases: 0,
      disposedCurrentYearTotalCases: 0,
    },
    trends: [
      {
        referenceDateAt: input.referenceDateAt,
        referenceDateKind: "captured_at",
        pendingTotalCases: 0,
        institutedLastMonthTotalCases: input.institutedLastMonthTotalCases,
        disposedLastMonthTotalCases: input.disposedLastMonthTotalCases,
      },
    ],
    monthlyFinalized: [],
  };
}

function makeExtracted(input: {
  capturedAt: string;
  institutedTotal: number;
  disposedTotal: number;
}): ExtractedSupremeCourtSnapshot {
  return {
    capturedAt: input.capturedAt,
    courtCode: "SCI",
    courtSlug: "supreme-court",
    courtName: "Supreme Court of India",
    sourceName: "Supreme Court NJDG dashboard",
    sourceAttribution: "Supreme Court of India National Judicial Data Grid",
    sourceSnapshotAt: null,
    pendingCivil: { registeredCases: 0, unregisteredCases: 0, totalCases: 0 },
    pendingCriminal: { registeredCases: 0, unregisteredCases: 0, totalCases: 0 },
    pendingRegisteredCases: 0,
    pendingUnregisteredCases: 0,
    pendingTotalCases: 0,
    institutedLastMonth: { civilCases: 0, criminalCases: 0, totalCases: input.institutedTotal },
    disposedLastMonth: { civilCases: 0, criminalCases: 0, totalCases: input.disposedTotal },
    institutedCurrentYear: { civilCases: 0, criminalCases: 0, totalCases: 0 },
    disposedCurrentYear: { civilCases: 0, criminalCases: 0, totalCases: 0 },
  };
}

describe("Supreme Court candidate monthly totals", () => {
  it("returns an empty array when we have fewer than two captures", () => {
    const extracted = makeExtracted({
      capturedAt: "2026-04-19T00:00:00.000Z",
      institutedTotal: 6638,
      disposedTotal: 4735,
    });
    expect(buildSupremeCourtSnapshotCandidate(extracted, []).monthlyFinalized).toEqual([]);
  });

  it("returns an empty array while all captures stay within the same month (accumulator rising, no reset)", () => {
    const previous = [
      makePublishedSnapshot({
        referenceDateAt: "2026-04-05T00:00:00.000Z",
        institutedLastMonthTotalCases: 1500,
        disposedLastMonthTotalCases: 1200,
      }),
      makePublishedSnapshot({
        referenceDateAt: "2026-04-12T00:00:00.000Z",
        institutedLastMonthTotalCases: 3400,
        disposedLastMonthTotalCases: 2800,
      }),
    ];
    const extracted = makeExtracted({
      capturedAt: "2026-04-19T00:00:00.000Z",
      institutedTotal: 5000,
      disposedTotal: 4200,
    });
    expect(buildSupremeCourtSnapshotCandidate(extracted, previous).monthlyFinalized).toEqual([]);
  });

  it("emits one finalized entry when the accumulator resets between two captures", () => {
    const previous = [
      makePublishedSnapshot({
        referenceDateAt: "2026-04-28T00:00:00.000Z",
        institutedLastMonthTotalCases: 6638,
        disposedLastMonthTotalCases: 4735,
      }),
    ];
    // May 1 capture: accumulator has reset to low values for May
    const extracted = makeExtracted({
      capturedAt: "2026-05-01T06:00:00.000Z",
      institutedTotal: 120,
      disposedTotal: 95,
    });
    expect(buildSupremeCourtSnapshotCandidate(extracted, previous).monthlyFinalized).toEqual([
      {
        yearMonth: "2026-04",
        institutedTotalCases: 6638,
        disposedTotalCases: 4735,
        derivedFromReferenceDateAt: "2026-04-28T00:00:00.000Z",
      },
    ]);
  });

  it("does not finalize a same-month drop across the UTC month boundary", () => {
    // 2026-04-30T23:00Z = 2026-05-01T04:30 IST, so this capture sits in May IST.
    // It must NOT be labelled April 2026.
    const previous = [
      makePublishedSnapshot({
        referenceDateAt: "2026-04-29T12:00:00.000Z",
        institutedLastMonthTotalCases: 6000,
        disposedLastMonthTotalCases: 4500,
      }),
      makePublishedSnapshot({
        referenceDateAt: "2026-04-30T23:00:00.000Z",
        institutedLastMonthTotalCases: 6638,
        disposedLastMonthTotalCases: 4735,
      }),
    ];
    const extracted = makeExtracted({
      capturedAt: "2026-05-02T06:00:00.000Z",
      institutedTotal: 300,
      disposedTotal: 250,
    });
    const result = buildSupremeCourtSnapshotCandidate(extracted, previous).monthlyFinalized;
    // Both readings around the drop are in May IST: this is not evidence of a
    // month boundary, and must not prematurely finalize May.
    expect(result).toEqual([]);
  });

  it("waits for the actual IST month boundary after a mid-month drop", () => {
    const previous = [
      makePublishedSnapshot({
        referenceDateAt: "2026-05-10T00:00:00.000Z",
        institutedLastMonthTotalCases: 3000,
        disposedLastMonthTotalCases: 2600,
      }),
      makePublishedSnapshot({
        referenceDateAt: "2026-05-11T00:00:00.000Z",
        institutedLastMonthTotalCases: 2900,
        disposedLastMonthTotalCases: 2500,
      }),
      makePublishedSnapshot({
        referenceDateAt: "2026-05-31T18:29:00.000Z",
        institutedLastMonthTotalCases: 7100,
        disposedLastMonthTotalCases: 6800,
      }),
    ];
    const extracted = makeExtracted({
      capturedAt: "2026-05-31T18:30:00.000Z",
      institutedTotal: 20,
      disposedTotal: 10,
    });
    expect(buildSupremeCourtSnapshotCandidate(extracted, previous).monthlyFinalized).toEqual([
      {
        yearMonth: "2026-05",
        institutedTotalCases: 7100,
        disposedTotalCases: 6800,
        derivedFromReferenceDateAt: "2026-05-31T18:29:00.000Z",
      },
    ]);
  });

  it("emits one entry per detected reset when the history spans multiple month boundaries", () => {
    const previous = [
      // February closing values
      makePublishedSnapshot({
        referenceDateAt: "2026-02-26T00:00:00.000Z",
        institutedLastMonthTotalCases: 5100,
        disposedLastMonthTotalCases: 3900,
      }),
      // March, in-progress
      makePublishedSnapshot({
        referenceDateAt: "2026-03-10T00:00:00.000Z",
        institutedLastMonthTotalCases: 2200,
        disposedLastMonthTotalCases: 1700,
      }),
      // March closing values
      makePublishedSnapshot({
        referenceDateAt: "2026-03-28T00:00:00.000Z",
        institutedLastMonthTotalCases: 5800,
        disposedLastMonthTotalCases: 4200,
      }),
      // April in-progress
      makePublishedSnapshot({
        referenceDateAt: "2026-04-05T00:00:00.000Z",
        institutedLastMonthTotalCases: 900,
        disposedLastMonthTotalCases: 700,
      }),
    ];
    // April closing → next capture in May triggers the third reset
    const extracted = makeExtracted({
      capturedAt: "2026-05-01T06:00:00.000Z",
      institutedTotal: 150,
      disposedTotal: 120,
    });
    const april = makePublishedSnapshot({
      referenceDateAt: "2026-04-30T12:00:00.000Z",
      institutedLastMonthTotalCases: 6638,
      disposedLastMonthTotalCases: 4735,
    });

    const result = buildSupremeCourtSnapshotCandidate(extracted, [...previous, april]).monthlyFinalized;
    expect(result).toEqual([
      {
        yearMonth: "2026-02",
        institutedTotalCases: 5100,
        disposedTotalCases: 3900,
        derivedFromReferenceDateAt: "2026-02-26T00:00:00.000Z",
      },
      {
        yearMonth: "2026-03",
        institutedTotalCases: 5800,
        disposedTotalCases: 4200,
        derivedFromReferenceDateAt: "2026-03-28T00:00:00.000Z",
      },
      {
        yearMonth: "2026-04",
        institutedTotalCases: 6638,
        disposedTotalCases: 4735,
        derivedFromReferenceDateAt: "2026-04-30T12:00:00.000Z",
      },
    ]);
  });

  it("uses the latest publication for a duplicated capture before a reset", () => {
    const referenceDateAt = "2026-04-28T00:00:00.000Z";
    const stale = makePublishedSnapshot({
      referenceDateAt, institutedLastMonthTotalCases: 100, disposedLastMonthTotalCases: 90,
    });
    const corrected = makePublishedSnapshot({
      referenceDateAt, institutedLastMonthTotalCases: 6638, disposedLastMonthTotalCases: 4735,
    });
    corrected.snapshot.publishedAt = "2026-04-29T00:00:00.000Z";
    const extracted = makeExtracted({
      capturedAt: "2026-05-01T06:00:00.000Z", institutedTotal: 120, disposedTotal: 95,
    });
    const candidate = buildSupremeCourtSnapshotCandidate(extracted, [stale, corrected]);
    expect(candidate.trends).toHaveLength(2);
    expect(candidate.trends[0]?.institutedLastMonthTotalCases).toBe(6638);
    expect(candidate.monthlyFinalized).toEqual([{
      yearMonth: "2026-04", institutedTotalCases: 6638, disposedTotalCases: 4735,
      derivedFromReferenceDateAt: referenceDateAt,
    }]);
  });

  it.each([true, false])("uses replay values in capture order and finalized months (previously published: %s)", (published) => {
    const capturedAt = "2026-04-28T00:00:00.000Z";
    const stale = makePublishedSnapshot({
      referenceDateAt: capturedAt, institutedLastMonthTotalCases: 6000, disposedLastMonthTotalCases: 4000,
    });
    const next = makePublishedSnapshot({
      referenceDateAt: "2026-05-01T06:00:00.000Z", institutedLastMonthTotalCases: 120, disposedLastMonthTotalCases: 95,
    });
    const replay = extractSupremeCourtCaptureBundle(buildSupremeCourtCaptureBundle(capturedAt));
    const candidate = buildSupremeCourtSnapshotCandidate(replay, published ? [stale, next] : [next]);
    expect(candidate.stats.pendingTotalCases).toBe(92245);
    expect(candidate.trends).toEqual([{
      referenceDateKind: "captured_at", referenceDateAt: capturedAt,
      pendingTotalCases: candidate.stats.pendingTotalCases,
      institutedLastMonthTotalCases: 6638, disposedLastMonthTotalCases: 4735,
    }, next.trends[0]]);
    expect(candidate.monthlyFinalized).toEqual([{
      yearMonth: "2026-04", institutedTotalCases: 6638, disposedTotalCases: 4735,
      derivedFromReferenceDateAt: capturedAt,
    }]);
  });
});

describe("SupremeCourtPublishedSnapshotSchema", () => {
  it("parses snapshots published before monthlyFinalized existed and defaults the field to []", () => {
    const legacy = makePublishedSnapshot({
      referenceDateAt: "2026-04-19T00:00:00.000Z",
      institutedLastMonthTotalCases: 6638,
      disposedLastMonthTotalCases: 4735,
    });
    const { monthlyFinalized: _drop, ...withoutField } = legacy;
    const parsed = SupremeCourtPublishedSnapshotSchema.parse(withoutField);
    expect(parsed.monthlyFinalized).toEqual([]);
  });
});

describe("SupremeCourtSnapshotCandidateSchema", () => {
  it("parses candidate artifacts written before monthlyFinalized existed and defaults the field to []", () => {
    const published = makePublishedSnapshot({
      referenceDateAt: "2026-04-19T00:00:00.000Z",
      institutedLastMonthTotalCases: 6638,
      disposedLastMonthTotalCases: 4735,
    });
    const {
      publishedAt: _publishedAt,
      freshnessDays: _freshnessDays,
      publishedFromRunId: _publishedFromRunId,
      replayedFromRunId: _replayedFromRunId,
      ...snapshot
    } = published.snapshot;
    const legacy = {
      snapshot,
      stats: published.stats,
      trends: published.trends,
    };

    const parsed = SupremeCourtSnapshotCandidateSchema.parse(legacy);
    expect(parsed.monthlyFinalized).toEqual([]);
  });
});
