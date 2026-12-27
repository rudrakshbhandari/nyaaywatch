import type { z } from "zod";
import { PublishedSnapshotSchema, type DistrictSnapshotSchema } from "../../src/domain/snapshot-schema.js";
import type { SupportedStateCode } from "../../src/geographies.js";

const EMPTY_TEST_AGE_BUCKETS = {
  lessThanOneYear: 0,
  oneToThreeYears: 0,
  threeToFiveYears: 0,
  fiveToTenYears: 0,
  aboveTenYears: 0,
};

const MISSING_SOURCE_TEST_METRIC = {
  state: "missing",
  reason: "source-not-published",
} as const;

export const SYNTHETIC_STATE_PRESSURE_STATS = {
  filedLastMonthCases: 0,
  clearedLastMonthCases: 0,
  ageBuckets: EMPTY_TEST_AGE_BUCKETS,
  oldCaseBurden: MISSING_SOURCE_TEST_METRIC,
  backlogMovementShare: MISSING_SOURCE_TEST_METRIC,
  breakEvenClearancesNeeded: MISSING_SOURCE_TEST_METRIC,
  catchUpClearancesPerMonth: MISSING_SOURCE_TEST_METRIC,
  backlogConcentration: {
    state: "missing",
    reason: "incomplete-breakdown",
  } as const,
};

export function buildStateSnapshot(input: {
  stateCode: SupportedStateCode;
  stateName: string;
  sourceSnapshotAt: string;
  publishedAt: string;
  publishedFromRunId: string;
  pendingCases: number;
  disposalRate: number;
  medianCaseAgeDays: number;
  districts: z.input<typeof DistrictSnapshotSchema>[];
}) {
  const { stateCode, stateName, sourceSnapshotAt, publishedAt, publishedFromRunId, pendingCases, disposalRate, medianCaseAgeDays, districts } = input;
  return PublishedSnapshotSchema.parse({
    snapshot: {
      stateCode,
      stateName,
      sourceName: `NJDG ${stateName} district dashboard`,
      sourceSnapshotAt,
      publishedAt,
      methodologyVersion: "2026.04-alpha",
      qualityState: "complete",
      freshnessDays: 0,
      sourceAttribution: `National Judicial Data Grid public district dashboard for ${stateName}`,
      publishedFromRunId,
    },
    stats: {
      pendingCases,
      disposalRate,
      medianCaseAgeDays,
      flaggedDistricts: districts.length,
      ...SYNTHETIC_STATE_PRESSURE_STATS,
    },
    districts,
    trends: [{ snapshotDate: sourceSnapshotAt, pendingCases, disposalRate }],
  });
}
