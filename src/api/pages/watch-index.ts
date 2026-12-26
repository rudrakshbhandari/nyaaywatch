import type { PublishedSnapshot } from "../../domain/snapshot-schema.js";
import type { NjdgStateProfile } from "../../geographies.js";
import { escapeHtml } from "../../lib/html.js";
import { renderPageShell } from "../design/shell.js";
import { renderStatTile } from "../design/ui.js";
import { SITE_ORIGIN } from "../share/site-origin.js";
import { formatDate } from "../home/view-model.js";
import { rankOldCaseGeographies } from "./old-case-watchroom.js";
import { rankRepeatDistricts } from "./persistent-pressure-watchroom.js";
import { hasComparableTopFive, rankConcentrationGeographies } from "./backlog-concentration-watchroom.js";
import { WATCHROOM_PAGE_CSS } from "./watchroom-shared.js";

export interface WatchIndexEntry {
  profile: NjdgStateProfile;
  snapshot: PublishedSnapshot;
}

export function renderWatchIndexPage(entries: WatchIndexEntry[]): string {
  const oldCaseSignals = rankOldCaseGeographies(entries);
  const persistentDistricts = rankRepeatDistricts(entries);
  const concentrationSignals = rankConcentrationGeographies(entries);
  const topOldCaseSignal = oldCaseSignals[0] ?? null;
  const topPersistentSignal = persistentDistricts[0] ?? null;
  const topConcentrationSignal = concentrationSignals.find(({ entry }) => hasComparableTopFive(entry.snapshot)) ?? null;
  const geographiesWithPersistentSignals = new Set(persistentDistricts.map(({ entry }) => entry.profile.stateCode)).size;
  const latestReferenceDate = entries
    .map((entry) => entry.snapshot.snapshot.referenceDateAt)
    .sort()
    .at(-1);
  const sourceDateLabel = latestReferenceDate ? formatDate(latestReferenceDate) : null;

  const body = `
    <section class="watchroom-hero">
      <p class="watchroom-hero__eyebrow">ISSUE WATCHROOMS</p>
      <h1>Watchrooms</h1>
      <p class="watchroom-hero__lede">Explore long waits, repeated flags, and concentrated backlogs in lower courts.</p>
      <p class="watchroom-hero__body">Each page covers one pattern in the published lower-court data and links to the source dates and measures behind it.</p>
      <p class="watchroom-hero__meta">${entries.length.toLocaleString("en-IN")} lower-court geographies checked · Source: National Judicial Data Grid public district dashboards</p>
    </section>

    <section class="watchroom-toplines" aria-label="Watchroom toplines">
      ${renderStatTile({
        label: "Issue pages live",
        value: "3",
        note: "Old-case burden, persistent pressure, and backlog concentration",
        tone: "accent",
      })}
      ${renderStatTile({
        label: "With age buckets",
        value: oldCaseSignals.length.toLocaleString("en-IN"),
        unit: `/ ${entries.length.toLocaleString("en-IN")}`,
      })}
      ${renderStatTile({
        label: "With concentration",
        value: concentrationSignals.length.toLocaleString("en-IN"),
        unit: `/ ${entries.length.toLocaleString("en-IN")}`,
      })}
    </section>

    <section class="watchroom-section">
      <header class="watchroom-section__head">
        <p class="watchroom-section__eyebrow">OPEN WATCHROOMS</p>
        <h2>Choose a topic.</h2>
        <p>These pages cover lower-court data only. They do not rank lower courts against High Courts or the Supreme Court.</p>
      </header>
      <div class="watchroom-card-grid">
        <article class="watchroom-decision-card">
          <div>
            <p class="watchroom-decision-card__question">Where are old cases concentrated?</p>
            <h3>Old-case burden</h3>
            <p>Find where pending cases are already older than three, five, and ten years.</p>
          </div>
          <div class="watchroom-decision-card__meta">
            <p><span>Top signal</span>${escapeHtml(describeOldCaseSignal(topOldCaseSignal))}</p>
            <p><span>Use when</span>You want to compare long waits with the number of pending cases.</p>
          </div>
          <a class="watchroom-decision-card__cta" href="/watch/old-case-burden">Open watchroom</a>
        </article>
        <article class="watchroom-decision-card">
          <div>
            <p class="watchroom-decision-card__question">Which districts keep getting flagged?</p>
            <h3>Persistent pressure</h3>
            <p>Find districts that have been flagged repeatedly across recent public readings.</p>
          </div>
          <div class="watchroom-decision-card__meta">
            <p><span>Top signal</span>${escapeHtml(describePersistentSignal(topPersistentSignal))}</p>
            <p><span>Use when</span>You want to see how often districts were flagged in recent readings.</p>
          </div>
          <a class="watchroom-decision-card__cta" href="/watch/persistent-pressure">Open watchroom</a>
        </article>
        <article class="watchroom-decision-card">
          <div>
            <p class="watchroom-decision-card__question">Is backlog concentrated in a few districts?</p>
            <h3>Backlog concentration</h3>
            <p>Find whether pending cases are held by a few large districts or spread across the geography.</p>
          </div>
          <div class="watchroom-decision-card__meta">
            <p><span>Top signal</span>${escapeHtml(describeConcentrationSignal(topConcentrationSignal))}</p>
            <p><span>Use when</span>You want to see whether pending cases cluster in a few districts.</p>
          </div>
          <a class="watchroom-decision-card__cta" href="/watch/backlog-concentration">Open watchroom</a>
        </article>
      </div>
    </section>

    <section class="watchroom-section">
      <header class="watchroom-section__head">
        <p class="watchroom-section__eyebrow">QUICK COUNTS</p>
        <h2>Available data by measure.</h2>
        <p>Geographies without the fields needed for a measure are left out of that table.</p>
      </header>
      <div class="watchroom-card-grid">
        <article>
          <h3>Repeat signals</h3>
          <p>${geographiesWithPersistentSignals.toLocaleString("en-IN")} geographies include ${persistentDistricts.length.toLocaleString("en-IN")} districts flagged at least twice in up to six recent readings.</p>
        </article>
        <article>
          <h3>Age buckets</h3>
          <p>${oldCaseSignals.length.toLocaleString("en-IN")} geographies expose old-case age buckets for the old-case burden watchroom.</p>
        </article>
        <article>
          <h3>District concentration</h3>
          <p>${concentrationSignals.length.toLocaleString("en-IN")} geographies expose district pending-case counts for the concentration watchroom.</p>
        </article>
      </div>
    </section>

    <section class="watchroom-section watchroom-caveat">
      <header class="watchroom-section__head">
        <p class="watchroom-section__eyebrow">HOW TO READ</p>
        <h2>Check the dates and case counts.</h2>
      </header>
      <div class="watchroom-caveat__grid">
        <article>
          <h3>Check the source date.</h3>
          <p>Each geography may have data from a different date.</p>
        </article>
        <article>
          <h3>Compare case counts.</h3>
          <p>Districts vary in size, so read the count with the percentage.</p>
        </article>
        <article>
          <h3>Read the caveats.</h3>
          <p>Open the evidence pack or district page for the method and source details.</p>
        </article>
      </div>
    </section>
  `;

  return renderPageShell({
    title: "Watchrooms — NyaayWatch",
    body,
    activeNav: "watch",
    navLinks: [
      { id: "districts", href: "/districts", label: "Districts" },
      { id: "watch", href: "/watch", label: "Watch" },
      { id: "data", href: "/data", label: "Data" },
      { id: "methodology", href: "/methodology", label: "Method" },
      { id: "api", href: "/api", label: "API" },
      { id: "learn", href: "/learn", label: "Learn" },
    ],
    ticker: `WATCHROOMS · LOWER COURTS · ${entries.length.toLocaleString("en-IN")} GEOGRAPHIES CHECKED`,
    footer: {
      sourceDateLabel,
      methodologyVersion: entries[0]?.snapshot.snapshot.methodologyVersion ?? null,
      sourceAttribution: "National Judicial Data Grid public district dashboards",
    },
    pageCss: WATCHROOM_PAGE_CSS,
    og: {
      title: "Watchrooms — NyaayWatch",
      description: "Lower-court data pages on long waits, repeated flags, and backlog concentration.",
      url: `${SITE_ORIGIN}/watch`,
    },
  });
}

function describeOldCaseSignal(signal: ReturnType<typeof rankOldCaseGeographies>[number] | null): string {
  if (!signal) {
    return "No age-bucket signal is available right now.";
  }
  return `${signal.entry.profile.stateName}: ${formatPercent(signal.burden.threePlusYearsShare)} of pending cases are older than 3 years.`;
}

function describePersistentSignal(signal: { entry: WatchIndexEntry; district: PublishedSnapshot["districts"][number] } | null): string {
  if (!signal) {
    return "No repeat district signal is available right now.";
  }
  const { flaggedInLastSix, lastSixWindow } = signal.district.watchlistPersistence;
  return `${signal.district.districtName}, ${signal.entry.profile.stateName}: flagged in ${flaggedInLastSix} of ${lastSixWindow} recent readings.`;
}

function describeConcentrationSignal(signal: ReturnType<typeof rankConcentrationGeographies>[number] | null): string {
  if (!signal) {
    return "No comparable concentration signal is available right now.";
  }
  return `${signal.entry.profile.stateName}: top 5 districts hold ${formatPercent(signal.concentration.topFiveDistrictsShare)} of pending cases.`;
}

function formatPercent(value: number): string {
  return `${(Math.round(value * 10) / 10).toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}
