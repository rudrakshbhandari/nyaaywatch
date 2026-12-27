import type { HighCourtPublicationHistoryEntry } from "../../services/published-high-court-snapshot-service.js";
import type { SupremeCourtPublicationHistoryEntry } from "../../services/published-supreme-court-snapshot-service.js";
import { escapeHtml } from "../../lib/html.js";
import { formatDate } from "../home/view-model.js";
import { dedupeLineageByReferenceDate } from "./lineage-dedup.js";

type CourtEntry = HighCourtPublicationHistoryEntry | SupremeCourtPublicationHistoryEntry;

export function renderCourtHistoryTable(history: CourtEntry[], clearanceLabel: string) {
  const rows = dedupeLineageByReferenceDate(history, {
    referenceDateLabel: (entry) => describeReferenceDate(entry.snapshot),
    publicationTimestamp: (entry) => entry.publication.createdAt,
    referenceDateSortKey: (entry) => entry.snapshot.referenceDateAt,
  })
    .map(
      (entry) => `
        <tr>
          <td>${escapeHtml(describeReferenceDate(entry.snapshot))}</td>
          <td><code>${escapeHtml(entry.snapshot.methodologyVersion)}</code></td>
          <td>${escapeHtml(entry.snapshot.qualityState)}</td>
          <td>${escapeHtml(entry.publication.action)}</td>
          <td class="num">${entry.stats.pendingTotalCases.toLocaleString("en-IN")}</td>
          <td class="num">${entry.stats.disposedLastMonthTotalCases.toLocaleString("en-IN")}</td>
        </tr>
      `,
    )
    .join("");

  return `
    <div class="method__table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Reference date</th>
            <th>Methodology</th>
            <th>Quality</th>
            <th>Action</th>
            <th>Pending</th>
            <th>${escapeHtml(clearanceLabel)}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

export function describeReferenceDate(snapshot: Pick<CourtEntry["snapshot"], "referenceDateAt" | "referenceDateKind">) {
  return snapshot.referenceDateKind === "captured_at"
    ? `Captured ${formatDate(snapshot.referenceDateAt)}`
    : `Source snapshot ${formatDate(snapshot.referenceDateAt)}`;
}

export const METHODOLOGY_PAGE_CSS = `
  .method { margin-bottom: 64px; }
  .method__table-wrap { overflow-x: auto; }
`;
