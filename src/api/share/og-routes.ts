/**
 * Express routes that serve OG card images as PNG.
 *
 * Routes:
 *   GET /og/state/:stateSlug.png       — state/district homepage card
 *   GET /og/district/:districtId.png   — Himachal Pradesh district card
 *   GET /og/state/:stateSlug/district/:districtId.png — state-scoped district card
 *   GET /og/national.png               — national homepage card
 *   GET /og/high-court/:courtSlug.png  — high court overview card
 *   GET /og/supreme-court.png          — supreme court overview card
 *
 * All images are served with Cache-Control: public, max-age=3600 and the
 * satori/resvg render pipeline is called at most once per (type, id, snapshot)
 * combination within a single process lifetime.
 */

import { Router } from "express";
import type { SupportedStateCode } from "../../geographies.js";
import type { SupportedHighCourtCode } from "../../high-courts.js";
import { getPublicStateProfileBySlug } from "../../geographies.js";
import { getPublicHighCourtProfileBySlug } from "../../high-courts.js";
import { logError } from "../../lib/logger.js";
import type { PublishedSnapshotService } from "../../services/published-snapshot-service.js";
import type { PublishedHighCourtSnapshotService } from "../../services/published-high-court-snapshot-service.js";
import type { PublishedSupremeCourtSnapshotService } from "../../services/published-supreme-court-snapshot-service.js";
import { buildViewModel, formatDate, formatLakh } from "../home/view-model.js";
import { describePileChange, formatClearanceRateDisplay } from "../home/national-view-model.js";
import {
  renderStateOgCard,
  renderDistrictOgCard,
  renderNationalOgCard,
  renderHighCourtOgCard,
  renderSquareDistrictCard,
  renderSquareStateCard,
  type StateOgCardData,
  type DistrictOgCardData,
  type NationalOgCardData,
  type HighCourtOgCardData,
} from "./og-card.js";

type PublicServiceMap = Partial<Record<SupportedStateCode, PublishedSnapshotService>>;
type HighCourtServiceMap = Partial<Record<SupportedHighCourtCode, PublishedHighCourtSnapshotService>>;

const DEFAULT_STATE_CODE: SupportedStateCode = "HP";

function logOgRouteError(route: string, err: unknown) {
  logError("og_image_render_failed", {
    route,
    error: err instanceof Error ? err.message : String(err),
  });
}

export function registerOgRoutes(
  publicServices: PublicServiceMap,
  highCourtServices: HighCourtServiceMap,
  supremeCourtService?: PublishedSupremeCourtSnapshotService,
): Router {
  const router = Router();

  // Register the square suffix first so the general PNG route cannot absorb it into the ID.
  for (const square of [true, false]) {
    const suffix = square ? "-square.png" : ".png";
    const statePath = "/state/:stateSlug" + suffix;
    router.get<{ stateSlug: string }>(statePath, async (req, res) => {
      try {
        const profile = getPublicStateProfileBySlug(req.params.stateSlug);
        const service = profile && publicServices[profile.stateCode];
        if (!service) { res.status(404).end(); return; }
        const record = await service.getPublishedSnapshot();
        if (!record) { res.status(404).end(); return; }

        const model = buildViewModel(record.payload);
        const data: StateOgCardData = {
          stateName: record.payload.snapshot.stateName,
          headline: `How long is the wait for justice in ${record.payload.snapshot.stateName}?`,
          pendingLakh: model.pendingLakh,
          typicalWaitMonths: model.typicalWaitMonths,
          clearanceRate: model.clearancePaceAvailable ? model.clearanceRate : null,
          flaggedCount: model.flaggedCount,
          sourceDateLabel: model.sourceDateLabel,
        };
        const cacheKey = `${square ? "state-sq" : "state"}:${profile.stateCode}:${record.payload.snapshot.publishedAt}`;
        const render = square ? renderSquareStateCard : renderStateOgCard;
        res.type("png").set("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
        res.send(await render(data, cacheKey));
      } catch (err) {
        logOgRouteError("/og" + statePath, err);
        res.status(500).end();
      }
    });

    const districtPath = "/district/:districtId" + suffix;
    const scopedPath = "/state/:stateSlug" + districtPath;
    router.get<{ stateSlug?: string; districtId: string }>([scopedPath, districtPath], async (req, res) => {
      const { stateSlug, districtId } = req.params;
      try {
        const code = stateSlug === undefined ? DEFAULT_STATE_CODE : getPublicStateProfileBySlug(stateSlug)?.stateCode;
        const service = code && publicServices[code];
        if (!service) { res.status(404).end(); return; }
        const detail = await service.getDistrictDetail(districtId);
        if (!detail) { res.status(404).end(); return; }

        const { district, snapshot } = detail;
        const data: DistrictOgCardData = {
          stateName: snapshot.stateName,
          districtName: district.districtName,
          rank: district.rank,
          totalDistricts: 0,
          summary: district.summary,
          backlogCases: district.backlogCases,
          typicalWaitMonths: Math.round(district.medianAgeDays / 30),
          clearanceRate: district.filedLastMonthCases > 0 ? district.disposalRate : null,
          sourceDateLabel: formatDate(snapshot.referenceDateAt),
        };
        const cacheKey = `${square ? "district-sq" : "district"}:${code}:${districtId}:${snapshot.publishedAt}`;
        const render = square ? renderSquareDistrictCard : renderDistrictOgCard;
        res.type("png").set("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
        res.send(await render(data, cacheKey));
      } catch (err) {
        logOgRouteError("/og" + (stateSlug ? scopedPath : districtPath), err);
        res.status(500).end();
      }
    });
  }

  // ── Default state OG card (HP) ─────────────────────────────────────────────
  router.get("/home.png", async (_req, res) => {
    try {
      const service = publicServices[DEFAULT_STATE_CODE];
      if (!service) { res.status(404).end(); return; }

      const record = await service.getPublishedSnapshot();
      if (!record) { res.status(404).end(); return; }

      const model = buildViewModel(record.payload);
      const data: StateOgCardData = {
        stateName: record.payload.snapshot.stateName,
        headline: `How long is the wait for justice in ${record.payload.snapshot.stateName}?`,
        pendingLakh: model.pendingLakh,
        typicalWaitMonths: model.typicalWaitMonths,
        clearanceRate: model.clearancePaceAvailable ? model.clearanceRate : null,
        flaggedCount: model.flaggedCount,
        sourceDateLabel: model.sourceDateLabel,
      };
      const cacheKey = `home:HP:${record.payload.snapshot.publishedAt}`;
      const png = await renderStateOgCard(data, cacheKey);

      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
      res.send(png);
    } catch (err) {
      logOgRouteError("/og/home.png", err);
      res.status(500).end();
    }
  });

  // ── National OG card ─────────────────────────────────────────────────────
  router.get("/national.png", async (_req, res) => {
    try {
      const supremeCourtRecord = supremeCourtService
        ? await supremeCourtService.getPublishedSnapshot()
        : null;

      if (supremeCourtRecord) {
        const stats = supremeCourtRecord.payload.stats;
        const scSnapshot = supremeCourtRecord.payload.snapshot;
        const data: NationalOgCardData = {
          eyebrow: "SUPREME COURT OF INDIA",
          headline: "How many cases are pending in the Supreme Court?",
          lede: "These figures cover the Supreme Court. Filings and clearances are for the month up to the date shown.",
          accountability: `REFERENCE ${formatDate(scSnapshot.referenceDateAt).toUpperCase()} · METHOD ${scSnapshot.methodologyVersion.toUpperCase()} · ${scSnapshot.sourceAttribution.toUpperCase()}`,
          sourceDateLabel: formatDate(scSnapshot.referenceDateAt),
          stats: [
            {
              value: stats.pendingTotalCases.toLocaleString("en-IN"),
              unit: "",
              label: "PENDING TOTAL",
            },
            {
              value: formatClearanceRateDisplay(
                stats.disposedLastMonthTotalCases,
                stats.institutedLastMonthTotalCases,
              ),
              unit: "",
              label: "CLEARED / 100 FILED",
            },
            {
              value: stats.disposedLastMonthTotalCases.toLocaleString("en-IN"),
              unit: "",
              label: "CLEARED THIS MONTH",
            },
            {
              value: describePileChange(
                stats.institutedLastMonthTotalCases,
                stats.disposedLastMonthTotalCases,
              ).display,
              unit: "",
              label: "BACKLOG CHANGE",
            },
          ],
        };
        const cacheKey = `national:sc:${supremeCourtRecord.payload.snapshot.publishedAt}`;
        const png = await renderNationalOgCard(data, cacheKey);
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
        res.send(png);
        return;
      }

      // Fallback: no Supreme Court snapshot — mirror the lower-court hero.
      const publishedRecords = (
        await Promise.all(
          Object.entries(publicServices).map(async ([stateCode, service]) => {
            if (!service) {
              return null;
            }

            const record = await service.getPublishedSnapshot();
            return record ? { stateCode, record } : null;
          }),
        )
      ).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      if (publishedRecords.length === 0) { res.status(404).end(); return; }

      const totalPendingCases = publishedRecords.reduce(
        (sum, entry) => sum + entry.record.payload.stats.pendingCases,
        0,
      );
      const latestPublishedAt = publishedRecords
        .map((entry) => entry.record.payload.snapshot.publishedAt)
        .sort()
        .at(-1);
      const totalPendingLakh = formatLakh(totalPendingCases);
      const pendingNum = totalPendingLakh.replace(/\s*(lakh|crore).*/i, "").trim();
      const pendingUnit = totalPendingLakh.match(/(lakh|crore)/i)?.[1]?.toLowerCase() ?? "";
      const data: NationalOgCardData = {
        eyebrow: "INDIA'S COURT SYSTEM",
        headline: "Where is delay building in India's court system?",
        lede: "NyaayWatch publishes reviewed court snapshots from public NJDG data — backlog, clearance pace, and pressure across India's lower courts.",
        accountability: `${publishedRecords.length} STATES & UNION TERRITORIES PUBLISHED · LATEST SNAPSHOTS`,
        sourceDateLabel: "latest published snapshots",
        stats: [
          { value: pendingNum, unit: pendingUnit, label: "PENDING CASES" },
          { value: publishedRecords.length.toLocaleString("en-IN"), unit: "", label: "STATES COVERED" },
        ],
      };
      const cacheKey = `national:lc:${publishedRecords.length}:${totalPendingCases}:${latestPublishedAt ?? "none"}`;
      const png = await renderNationalOgCard(data, cacheKey);

      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
      res.send(png);
    } catch (err) {
      logOgRouteError("/og/national.png", err);
      res.status(500).end();
    }
  });

  // ── High court OG card ────────────────────────────────────────────────────
  router.get("/high-court/:courtSlug.png", async (req, res) => {
    try {
      const profile = getPublicHighCourtProfileBySlug(req.params.courtSlug ?? "");
      if (!profile) { res.status(404).end(); return; }

      const service = highCourtServices[profile.courtCode];
      if (!service) { res.status(404).end(); return; }

      const record = await service.getPublishedSnapshot();
      if (!record) { res.status(404).end(); return; }

      const stats = record.payload.stats;
      const pending = stats.pendingTotalCases;
      const disposed = stats.disposedLastMonthTotalCases;
      const instituted = stats.institutedLastMonthTotalCases;
      const clearanceRate = instituted > 0 ? (disposed / instituted) * 100 : null;

      const data: HighCourtOgCardData = {
        courtTier: "HIGH COURT",
        courtName: record.payload.snapshot.courtName,
        headline: `How long is the wait at ${record.payload.snapshot.courtName}?`,
        pendingLakh: formatLakh(pending),
        clearanceRate,
        sourceDateLabel: formatDate(record.payload.snapshot.referenceDateAt),
      };
      const cacheKey = `hc:${profile.courtCode}:${record.payload.snapshot.publishedAt}`;
      const png = await renderHighCourtOgCard(data, cacheKey);

      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
      res.send(png);
    } catch (err) {
      logOgRouteError("/og/high-court/:courtSlug.png", err);
      res.status(500).end();
    }
  });

  // ── Supreme court OG card ─────────────────────────────────────────────────
  router.get("/supreme-court.png", async (_req, res) => {
    try {
      if (!supremeCourtService) { res.status(404).end(); return; }

      const record = await supremeCourtService.getPublishedSnapshot();
      if (!record) { res.status(404).end(); return; }

      const stats = record.payload.stats;
      const pending = stats.pendingTotalCases;
      const disposed = stats.disposedLastMonthTotalCases;
      const instituted = stats.institutedLastMonthTotalCases;
      const clearanceRate = instituted > 0 ? (disposed / instituted) * 100 : null;

      const data: HighCourtOgCardData = {
        courtTier: "SUPREME COURT",
        courtName: "Supreme Court of India",
        headline: "How long is the wait at the Supreme Court of India?",
        pendingLakh: formatLakh(pending),
        clearanceRate,
        sourceDateLabel: formatDate(record.payload.snapshot.referenceDateAt),
      };
      const cacheKey = `sc:${record.payload.snapshot.publishedAt}`;
      const png = await renderHighCourtOgCard(data, cacheKey);

      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
      res.send(png);
    } catch (err) {
      logOgRouteError("/og/supreme-court.png", err);
      res.status(500).end();
    }
  });

  return router;
}
