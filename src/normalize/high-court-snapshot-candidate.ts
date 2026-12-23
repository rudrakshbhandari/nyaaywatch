import type { HighCourtPublishedSnapshot } from "../domain/high-court-snapshot-schema.js";
import { HighCourtSnapshotCandidateSchema, type HighCourtSnapshotCandidate } from "../domain/high-court-snapshot-candidate-schema.js";
import type { ExtractedHighCourtSnapshot, HighCourtMetricBreakdown } from "../extract/high-court-njdg-html.js";
import { freshnessDays } from "../lib/time.js";

const HIGH_COURT_METHODOLOGY_VERSION = "2026.04-high-court-draft";

export function buildHighCourtSnapshotCandidate(
  extracted: ExtractedHighCourtSnapshot,
  previousSnapshots: HighCourtPublishedSnapshot[],
): HighCourtSnapshotCandidate {
  const referenceDateAt = extracted.sourceSnapshotAt ?? extracted.capturedAt;
  const referenceDateKind = extracted.sourceSnapshotAt ? "source_snapshot_at" : "captured_at";

  // When NJDG is recomputing a monthly accumulator it does not publish the value
  // (extraction yields null). Carry the most recent published reading forward so a
  // transient source gap does not block the daily run when the reading belongs to
  // the same IST reporting month. Record its original publication; never infer a
  // new month's value from a previous month or an untraced legacy reading.
  const institutedLastMonth = resolveMonthlyMetric(
    extracted.institutedLastMonth,
    previousSnapshots,
    referenceDateAt,
    (stats) => ({
      civilCases: stats.institutedLastMonthCivilCases,
      criminalCases: stats.institutedLastMonthCriminalCases,
      totalCases: stats.institutedLastMonthTotalCases,
    }),
    "institutedLastMonth",
    "instituted in last month",
    extracted.courtCode,
  );
  const disposedLastMonth = resolveMonthlyMetric(
    extracted.disposedLastMonth,
    previousSnapshots,
    referenceDateAt,
    (stats) => ({
      civilCases: stats.disposedLastMonthCivilCases,
      criminalCases: stats.disposedLastMonthCriminalCases,
      totalCases: stats.disposedLastMonthTotalCases,
    }),
    "disposedLastMonth",
    "disposal in last month",
    extracted.courtCode,
  );

  const historical = buildHistoricalTrendPoints(previousSnapshots);
  return HighCourtSnapshotCandidateSchema.parse({
    snapshot: {
      courtTier: "high_court",
      courtCode: extracted.courtCode,
      courtSlug: extracted.courtSlug,
      courtName: extracted.courtName,
      coveredGeographies: extracted.coveredGeographies,
      sourceName: extracted.sourceName,
      sourceSnapshotAt: extracted.sourceSnapshotAt,
      referenceDateAt,
      referenceDateKind,
      methodologyVersion: HIGH_COURT_METHODOLOGY_VERSION,
      qualityState: "complete",
      sourceAttribution: extracted.sourceAttribution,
      monthlyMetricProvenance: {
        institutedLastMonth: institutedLastMonth.carriedFrom,
        disposedLastMonth: disposedLastMonth.carriedFrom,
      },
    },
    stats: {
      pendingCivilCases: extracted.pendingCases.civilCases,
      pendingCriminalCases: extracted.pendingCases.criminalCases,
      pendingTotalCases: extracted.pendingCases.totalCases,
      institutedLastMonthCivilCases: institutedLastMonth.value.civilCases,
      institutedLastMonthCriminalCases: institutedLastMonth.value.criminalCases,
      institutedLastMonthTotalCases: institutedLastMonth.value.totalCases,
      disposedLastMonthCivilCases: disposedLastMonth.value.civilCases,
      disposedLastMonthCriminalCases: disposedLastMonth.value.criminalCases,
      disposedLastMonthTotalCases: disposedLastMonth.value.totalCases,
    },
    ageBuckets: {
      lessThanOneYear: extracted.ageBucketTotals.lessThanOneYear,
      oneToThreeYears: extracted.ageBucketTotals.oneToThreeYears,
      threeToFiveYears: extracted.ageBucketTotals.threeToFiveYears,
      fiveToTenYears: extracted.ageBucketTotals.fiveToTenYears,
      aboveTenYears: extracted.ageBucketTotals.aboveTenYears,
    },
    historicalPendingTotals: historical.slice(-4).map((point) => point.pendingTotalCases),
    trends: buildTrendPoints(historical, {
      referenceDateAt,
      referenceDateKind,
      pendingTotalCases: extracted.pendingCases.totalCases,
      institutedLastMonthTotalCases: institutedLastMonth.value.totalCases,
      disposedLastMonthTotalCases: disposedLastMonth.value.totalCases,
    }),
  });
}

type MonthlyMetricProvenance = NonNullable<HighCourtPublishedSnapshot["snapshot"]["monthlyMetricProvenance"]>;

function resolveMonthlyMetric(
  current: HighCourtMetricBreakdown | null,
  previousSnapshotsByPublicationRecency: HighCourtPublishedSnapshot[],
  referenceDateAt: string,
  pickFromStats: (stats: HighCourtPublishedSnapshot["stats"]) => HighCourtMetricBreakdown,
  metricKey: keyof MonthlyMetricProvenance,
  metricLabel: string,
  courtCode: string,
): { value: HighCourtMetricBreakdown; carriedFrom: MonthlyMetricProvenance[keyof MonthlyMetricProvenance] } {
  if (current) {
    return { value: current, carriedFrom: null };
  }

  // Select the latest same-month reading on or before this reference date.
  // Within the same reference date, publication-event order preserves rollbacks
  // and corrections; newer-dated captures cannot leak into an older replay.
  const eligible = previousSnapshotsByPublicationRecency.filter(
    (snapshot) =>
      snapshot.snapshot.courtCode === courtCode &&
      snapshot.snapshot.referenceDateAt <= referenceDateAt &&
      istYearMonth(snapshot.snapshot.referenceDateAt) === istYearMonth(referenceDateAt),
  );
  const latestEligibleReferenceDate = eligible.reduce(
    (latest, snapshot) => (snapshot.snapshot.referenceDateAt > latest ? snapshot.snapshot.referenceDateAt : latest),
    "",
  );
  const activePrior = eligible.find(
    (snapshot) => snapshot.snapshot.referenceDateAt === latestEligibleReferenceDate,
  );
  const priorMetadata = activePrior?.snapshot;
  const priorProvenance = priorMetadata?.monthlyMetricProvenance?.[metricKey];
  // Legacy snapshots did not distinguish fresh from carried values. Do not
  // assume their date proves that the metric itself came from that month.
  const carriedFrom = priorProvenance === null && priorMetadata?.publishedFromRunId
    ? {
        referenceDateAt: priorMetadata.referenceDateAt,
        publishedAt: priorMetadata.publishedAt,
        publishedFromRunId: priorMetadata.publishedFromRunId,
      }
    : priorProvenance;
  if (
    !activePrior ||
    !carriedFrom ||
    carriedFrom.referenceDateAt > referenceDateAt ||
    istYearMonth(carriedFrom.referenceDateAt) !== istYearMonth(referenceDateAt)
  ) {
    throw new Error(
      `Cannot carry forward ${metricLabel} for ${courtCode}: source has not published the value yet and no same-month reading with verified provenance is available on or before ${referenceDateAt}.`,
    );
  }

  return { value: pickFromStats(activePrior.stats), carriedFrom };
}

function istYearMonth(iso: string): string {
  return new Date(new Date(iso).getTime() + (5 * 60 + 30) * 60 * 1000).toISOString().slice(0, 7);
}

export function materializeHighCourtPublishedSnapshot(
  candidate: HighCourtSnapshotCandidate,
  publishedAt: string,
  runId: string,
  replayedFromRunId?: string,
): HighCourtPublishedSnapshot {
  const { historicalPendingTotals: _historical, ...publicCandidate } = candidate;
  return {
    ...publicCandidate,
    // Also repair the chart for older stored candidates when manually published.
    trends: buildTrendPoints(publicCandidate.trends, {
      referenceDateAt: candidate.snapshot.referenceDateAt,
      referenceDateKind: candidate.snapshot.referenceDateKind,
      pendingTotalCases: candidate.stats.pendingTotalCases,
      institutedLastMonthTotalCases: candidate.stats.institutedLastMonthTotalCases,
      disposedLastMonthTotalCases: candidate.stats.disposedLastMonthTotalCases,
    }),
    snapshot: {
      ...candidate.snapshot,
      publishedAt,
      freshnessDays: freshnessDays(candidate.snapshot.referenceDateAt, new Date(publishedAt)),
      publishedFromRunId: runId,
      replayedFromRunId,
    },
  };
}

interface HighCourtTrendPointInput {
  referenceDateAt: string;
  referenceDateKind: "source_snapshot_at" | "captured_at";
  pendingTotalCases: number;
  institutedLastMonthTotalCases: number;
  disposedLastMonthTotalCases: number;
}

function buildHistoricalTrendPoints(previousSnapshots: HighCourtPublishedSnapshot[]) {
  const seen = new Set<string>();
  // previousSnapshots arrives in publication-recency order (active publication first).
  // Dedupe per reference date keeping that first/active entry, so a rolled-back same-date
  // correction does not override the active value in the trend series (the carried-forward
  // tile uses the same active value). Sort chronologically for presentation afterwards.
  const points: HighCourtTrendPointInput[] = [];
  for (const snapshot of previousSnapshots) {
    const dedupeKey = `${snapshot.snapshot.referenceDateKind}:${snapshot.snapshot.referenceDateAt}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    points.push({
      referenceDateAt: snapshot.snapshot.referenceDateAt,
      referenceDateKind: snapshot.snapshot.referenceDateKind,
      pendingTotalCases: snapshot.stats.pendingTotalCases,
      institutedLastMonthTotalCases: snapshot.stats.institutedLastMonthTotalCases,
      disposedLastMonthTotalCases: snapshot.stats.disposedLastMonthTotalCases,
    });
  }

  return points.sort((left, right) => left.referenceDateAt.localeCompare(right.referenceDateAt));
}

function buildTrendPoints(historical: HighCourtTrendPointInput[], current: HighCourtTrendPointInput) {
  // The chart represents this candidate, even if it corrects an existing reference
  // date. The prior value is retained separately for the auto-publication gate.
  const points = historical.filter((point) =>
    point.referenceDateAt !== current.referenceDateAt || point.referenceDateKind !== current.referenceDateKind,
  );
  points.push(current);
  points.sort((left, right) => left.referenceDateAt.localeCompare(right.referenceDateAt));
  return points.slice(-5);
}
