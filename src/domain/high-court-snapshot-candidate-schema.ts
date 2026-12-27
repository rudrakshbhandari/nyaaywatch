import { z } from "zod";

import {
  HighCourtAgeBucketsSchema,
  HighCourtCaseTypeBreakdownSchema,
  HighCourtSnapshotMetadataSchema,
  HighCourtStatsSchema,
  HighCourtTrendPointSchema,
  normalizeHighCourtSnapshotInput,
} from "./high-court-snapshot-schema.js";

export const HighCourtSnapshotCandidateMetadataSchema = HighCourtSnapshotMetadataSchema.omit({
  publishedAt: true,
  freshnessDays: true,
  publishedFromRunId: true,
  replayedFromRunId: true,
});

const HighCourtSnapshotCandidateCanonicalSchema = z.object({
  snapshot: HighCourtSnapshotCandidateMetadataSchema,
  stats: HighCourtStatsSchema,
  ageBuckets: HighCourtAgeBucketsSchema,
  caseTypeBreakdown: z.array(HighCourtCaseTypeBreakdownSchema).min(1).optional(),
  trends: z.array(HighCourtTrendPointSchema).min(1),
  historicalPendingTotals: z.array(z.number().int().nonnegative()).optional(),
});

export const HighCourtSnapshotCandidateSchema = z.preprocess(
  normalizeHighCourtSnapshotInput,
  HighCourtSnapshotCandidateCanonicalSchema,
);

export type HighCourtSnapshotCandidate = z.infer<typeof HighCourtSnapshotCandidateSchema>;
