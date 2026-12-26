import type { PublishedSnapshot } from "../../domain/snapshot-schema.js";
import { escapeHtml } from "../../lib/html.js";
import { describeLowerCourtReferenceDate } from "../home/view-model.js";
import { sourceReportsMissingMonthlyActivity } from "../pages/metric-insights.js";

export function renderWaitingRoom(snapshot: PublishedSnapshot): string {
  const { stats, snapshot: meta } = snapshot;
  const activity = sourceReportsMissingMonthlyActivity(stats)
    ? "NJDG reports 0 filed and 0 cleared cases for last month. The monthly pace is unavailable."
    : `Cases last month · <strong>${stats.filedLastMonthCases.toLocaleString("en-IN")} filed</strong> and <strong>${stats.clearedLastMonthCases.toLocaleString("en-IN")} cleared</strong>.`;

  return `
<div id="wr" class="wr" hidden aria-live="polite" role="dialog" aria-modal="true" aria-label="The Waiting Room">
  <div class="wr__inner">
    <p class="wr__eyebrow">THE WAITING ROOM</p>
    <p class="wr__line" id="wr-l1">District courts in ${escapeHtml(meta.stateName)}</p>
    <p class="wr__line" id="wr-l2">Pending cases · <strong>${stats.pendingCases.toLocaleString("en-IN")}</strong><br>NJDG · ${escapeHtml(describeLowerCourtReferenceDate(meta))}</p>
    <p class="wr__line" id="wr-l3">${activity}</p>
    <button class="wr__skip" id="wr-skip" aria-label="Skip intro">Skip →</button>
  </div>
</div>
${WAITING_ROOM_STYLE_AND_SCRIPT}
`;
}

const WAITING_ROOM_STYLE_AND_SCRIPT = `
<style>
.wr[hidden] { display: none; }
.wr {
  position: fixed; inset: 0; z-index: 9999;
  background: var(--paper);
  display: flex; align-items: center; justify-content: flex-start;
  padding: 0 10vw;
  opacity: 1;
  transition: opacity 0.6s ease;
}
.wr.wr--hidden { opacity: 0; pointer-events: none; }
.wr__inner { max-width: 640px; }
.wr__eyebrow {
  margin: 0 0 36px;
  font-family: "IBM Plex Mono", ui-monospace, monospace;
  font-size: 11px; font-weight: 600;
  text-transform: uppercase; letter-spacing: 0.18em;
  color: var(--ink-muted);
}
.wr__line {
  margin: 0 0 20px;
  font-size: clamp(22px, 3.6vw, 38px);
  line-height: 1.2;
  letter-spacing: -0.025em;
  font-weight: 500;
  color: var(--ink);
  opacity: 0;
  visibility: hidden;
  transform: translateY(8px);
  transition: opacity 0.5s ease, transform 0.5s ease, visibility 0s 0.5s;
}
.wr__line--visible {
  opacity: 1;
  visibility: visible;
  transform: translateY(0);
  transition: opacity 0.5s ease, transform 0.5s ease, visibility 0s;
}
.wr__line strong { font-weight: 900; }
.wr__skip {
  margin-top: 40px;
  background: none; border: 1px solid var(--rule);
  padding: 8px 18px;
  font-family: "IBM Plex Mono", ui-monospace, monospace;
  font-size: 12px; font-weight: 600;
  letter-spacing: 0.12em; text-transform: uppercase;
  color: var(--ink-muted); cursor: pointer;
  opacity: 0; visibility: hidden;
  transition: opacity 0.4s ease 1s, background 120ms, visibility 0s 1s;
}
.wr__skip:hover { background: var(--rule); color: var(--ink); }
.wr__skip--visible { opacity: 1; visibility: visible; transition: opacity 0.4s ease, background 120ms, visibility 0s; }
@media (prefers-reduced-motion: reduce) {
  .wr__line, .wr__skip {
    opacity: 1 !important; visibility: visible !important;
    transform: none !important; transition: none !important;
  }
  .wr { transition: none !important; }
}
</style>
<script>
(function() {
  var COOKIE = "nw_seen_intro";
  function hasCookie() {
    return document.cookie.split(";").some(function(c) { return c.trim().startsWith(COOKIE + "="); });
  }
  function setCookie() {
    document.cookie = COOKIE + "=1; path=/; max-age=31536000; SameSite=Lax";
  }
  var wr = document.getElementById("wr");
  if (!wr || hasCookie() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var skipBtn = document.getElementById("wr-skip");

  function dismiss() {
    wr.classList.add("wr--hidden");
    setTimeout(function() { wr.hidden = true; document.body.style.overflow = ""; }, 650);
    setCookie();
  }

  skipBtn && skipBtn.addEventListener("click", dismiss);

  wr.hidden = false;
  document.body.style.overflow = "hidden";

  var lines = [
    { el: document.getElementById("wr-l1"), delay: 200 },
    { el: document.getElementById("wr-l2"), delay: 1600 },
    { el: document.getElementById("wr-l3"), delay: 3000 },
  ];
  lines.forEach(function(item) {
    if (!item.el) return;
    setTimeout(function() { item.el.classList.add("wr__line--visible"); }, item.delay);
  });
  setTimeout(function() { if (skipBtn) skipBtn.classList.add("wr__skip--visible"); }, 2000);

  setTimeout(dismiss, 8000);
})();
</script>
`;
