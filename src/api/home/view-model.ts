import type { PublishedSnapshot, DistrictSnapshot } from "../../domain/snapshot-schema.js";
import { escapeHtml } from "../../lib/html.js";

export interface HomeViewModel {
  snapshot: PublishedSnapshot;
  pendingLakh: string;
  clearanceRate: number;
  clearancePaceAvailable: boolean;
  typicalWaitMonths: number;
  flaggedCount: number;
  topDistrict: DistrictSnapshot;
  topThree: DistrictSnapshot[];
  allDistricts: DistrictSnapshot[];
  trendsOldestFirst: PublishedSnapshot["trends"];
  sourceDateLabel: string;
  methodologyVersion: string;
  sourceAttribution: string;
}

export function buildViewModel(snapshot: PublishedSnapshot): HomeViewModel {
  const trends = [...snapshot.trends].sort((left, right) =>
    left.snapshotDate.localeCompare(right.snapshotDate),
  );
  const districtsByRank = [...snapshot.districts].sort((left, right) => left.rank - right.rank);

  return {
    snapshot,
    pendingLakh: formatLakh(snapshot.stats.pendingCases),
    clearanceRate: snapshot.stats.disposalRate,
    clearancePaceAvailable: snapshot.stats.filedLastMonthCases > 0,
    typicalWaitMonths: Math.round(snapshot.stats.medianCaseAgeDays / 30),
    flaggedCount: snapshot.stats.flaggedDistricts,
    topDistrict: districtsByRank[0] ?? snapshot.districts[0],
    topThree: districtsByRank.slice(0, 3),
    allDistricts: districtsByRank,
    trendsOldestFirst: trends,
    sourceDateLabel: formatDate(snapshot.snapshot.referenceDateAt),
    methodologyVersion: snapshot.snapshot.methodologyVersion,
    sourceAttribution: snapshot.snapshot.sourceAttribution,
  };
}

export function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function describeLowerCourtReferenceDate(
  snapshot: Pick<PublishedSnapshot["snapshot"], "referenceDateAt" | "referenceDateKind">,
): string {
  return snapshot.referenceDateKind === "captured_at"
    ? `Captured ${formatDate(snapshot.referenceDateAt)}`
    : `Source snapshot ${formatDate(snapshot.referenceDateAt)}`;
}

export function formatMonth(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  // Full 4-digit year. A 2-digit year ("Apr 26") is ambiguous in date-heavy
  // UI — readers could parse it as "April 26th" (day of month) rather than
  // "April 2026". At one character more per label it's worth the clarity.
  return parsed.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
}

export function formatLakh(value: number): string {
  if (value >= 10_000_000) {
    return `${(value / 10_000_000).toFixed(value >= 100_000_000 ? 0 : 2)} crore`;
  }
  if (value >= 100_000) {
    return `${(value / 100_000).toFixed(value >= 1_000_000 ? 1 : 2)} lakh`;
  }
  return value.toLocaleString("en-IN");
}

export function formatShortNumber(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}k`;
  }
  return String(value);
}

export function formatDelta(value: number, suffix = ""): string {
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(value).toLocaleString("en-IN")}${suffix}`;
}

export { escapeHtml };
