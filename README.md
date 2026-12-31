# NyaayWatch

<p align="center">
  <img src="brand/logo/nyaaywatch-nw-square-mark@8x.png" alt="NyaayWatch NW mark" width="96" />
</p>

<p align="center">
  <strong>Public court data for India, with the evidence attached.</strong>
</p>

<p align="center">
  <a href="https://nyaaywatch.in">Open NyaayWatch</a> ·
  <a href="https://nyaaywatch.in/learn">Learn how it works</a> ·
  <a href="https://nyaaywatch.in/#accountability">Read the methodology</a> ·
  <a href="https://nyaaywatch.in/api">Use the API</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img alt="Node 22 plus" src="https://img.shields.io/badge/node-22%2B-0c0a08" />
  <img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-0c0a08" />
  <img alt="Public alpha" src="https://img.shields.io/badge/status-public%20alpha-0c0a08" />
  <img alt="Reviewed snapshots" src="https://img.shields.io/badge/data-reviewed%20snapshots-0c0a08" />
</p>

NyaayWatch turns public National Judicial Data Grid (NJDG) data into reviewed, versioned snapshots of pending cases, filings, clearances, case age, and court-level pressure signals. It covers the Supreme Court, all 25 High Courts, and all 36 lower-court state and Union Territory selector geographies.

The project is built for people who need to inspect, explain, or cite court data: citizens, reporters, researchers, civic groups, and developers. Every number on the public site is tied to stored evidence and an explicit methodology boundary.

## Start here

| If you want to... | Start with... |
| --- | --- |
| Explore the public data | [Open the live site](https://nyaaywatch.in) |
| Understand the numbers | [Methodology](https://nyaaywatch.in/#accountability) and [Learn](https://nyaaywatch.in/learn) |
| Build on the data | [API reference](https://nyaaywatch.in/api) and [choose a lower-court geography](https://nyaaywatch.in/#lower-court-pages) |
| Cite or share a result | [Choose an evidence page](https://nyaaywatch.in/#lower-court-pages) and the [press and embed kit](https://nyaaywatch.in/press) |
| Run the project locally | [Quickstart](#quickstart) |
| Improve the project | [Contributing guide](CONTRIBUTING.md) |

## What you can do

- Browse the Supreme Court, High Courts, states, Union Territories, and districts.
- See how pending cases, filings, and clearances changed between published snapshots.
- Compare districts within the same lower-court geography instead of collapsing unlike court tiers into one ranking.
- Inspect flagged pressure signals and the reasons behind them.
- Download evidence packs, use the JSON API, subscribe to snapshot updates, or embed a district or state view.
- Page through the historical archive of published normalized snapshots for each court or lower-court geography.

NyaayWatch is a public alpha publishing reviewed snapshots. Coverage means that a court or geography has a configured public snapshot surface. It does not mean case-level search, a live feed, or a claim that every court tier can be compared directly.

## Current coverage

| Court layer | Public surface | Coverage |
| --- | --- | --- |
| Supreme Court | [`/supreme-court`](https://nyaaywatch.in/supreme-court) and `/v1/supreme-court/...` | Court-wide aggregate snapshots and history; no district breakdown |
| High Courts | [`/high-courts`](https://nyaaywatch.in/high-courts) and `/v1/high-courts/:slug/...` | All 25 High Court NJDG selectors, each with its own aggregate history |
| Lower courts | [`/states/:slug`](https://nyaaywatch.in/states/punjab) and `/v1/states/:slug/...` | All 36 state and Union Territory NJDG selectors, with district data and history |

The home page is the national entry point, followed by explicit state, Union Territory, High Court, and Supreme Court routes.

Legacy compatibility note: `/districts`, `/data`, and `/methodology` are unscoped Himachal Pradesh lower-court shortcuts. Use the homepage geography selector and `/states/:stateSlug/...` routes for a specific geography. `/api` is the national API reference; state-specific API pages use `/states/:stateSlug/api`.

## Roadmap

The current approved scope is to operate and maintain this snapshot-based coverage; no new court-geography rollout is queued.

- **Current:** keep the existing aggregate snapshots, public coverage, and evidence-backed publishing reliable.
- **Planned for roadmap review:** public accountability timelines and representative profiles with change alerts are recorded as future directions. Their source pilots, implementation scope, and delivery timing still need separate decisions.
- **Longer term:** add order or judgment details, or document text, only where source terms, quality, and reproducibility support them. Published snapshots remain the public citation baseline.

These are planning directions, not implementation commitments. See the issues for [accountability timelines](https://github.com/rudrakshbhandari/nyaaywatch/issues/407) and [representative profiles](https://github.com/rudrakshbhandari/nyaaywatch/issues/408), the [long-term data strategy](docs/LONG_TERM_DATA_STRATEGY.md), the [maintainer roadmap](TODOS.md), and [the expansion gates](docs/MULTI_STATE_EXPANSION_GATES.md). Completed rollout plans are removed from the active docs tree; Git history retains them when audit context is needed.

## The trust model

NyaayWatch treats the publication boundary as part of the product.

1. Capture public NJDG pages and responses as raw evidence.
2. Extract typed records and normalize them into snapshot candidates.
3. Run schema, quality, and change checks.
4. Publish only a reviewed snapshot read model.
5. Serve the same published model to the website, API, downloads, feeds, and embeds.

```mermaid
flowchart LR
  source[Official NJDG dashboards] --> capture[Stored capture]
  capture --> extract[Typed extraction]
  extract --> normalize[Deterministic normalization]
  normalize --> gate[Quality and change gates]
  gate --> publish[Reviewed publication]
  publish --> public[Pages, API, downloads, feeds, embeds]
  gate -->|blocked| review[Human review]
  review --> publish
```

The rules are deliberately plain:

- Data is snapshot-based, not live.
- Every public metric has reproducible provenance from stored evidence.
- `sourceSnapshotAt` is used when the source provides a date; otherwise the API labels the page capture date.
- Anomalies are signals to inspect, not verdicts about a court or judge.
- The project makes no predictive, AI-forward, or legal-analysis claims.
- Raw upstream artifacts are kept out of the public API and downloads.

## Use the API

The public API returns the figures currently shown on the site.

```bash
STATE_SLUG=your-state-slug
COURT_SLUG=your-court-slug
curl "https://nyaaywatch.in/v1/states/$STATE_SLUG/stats" | jq
curl "https://nyaaywatch.in/v1/states/$STATE_SLUG/districts" | jq '.districts[0]'
curl "https://nyaaywatch.in/v1/states/$STATE_SLUG/trends" | jq
curl "https://nyaaywatch.in/v1/states/$STATE_SLUG/archive?limit=20&offset=0" | jq
curl "https://nyaaywatch.in/v1/high-courts/$COURT_SLUG/trends" | jq
curl https://nyaaywatch.in/v1/supreme-court/stats | jq
```

Choose **Get email updates** on a state or Union Territory page to subscribe or request a fresh confirmation link. Confirmation links last seven days. A failed or unavailable email service returns HTTP 503. Invalid, expired or used confirmation links return HTTP 400. See [subscription operations](docs/STORAGE_AND_OPERATIONS.md#subscriber-digests) for token renewal and migration details.

The site's **Data** page links to the archive for that scope. `/data` is the Himachal Pradesh lower-court shortcut; use `/states/:stateSlug/data` for another state or Union Territory, `/high-courts/:courtSlug/data` for a High Court, or `/supreme-court/data` for the Supreme Court.

Useful public routes include:

```text
GET /v1/states/:stateSlug/{stats,districts,trends,archive}
GET /v1/high-courts/:courtSlug/{stats,trends,archive}
GET /v1/supreme-court/{stats,trends,archive}
GET /states/:stateSlug/data/evidence/state.json
GET /states/:stateSlug/data/evidence/districts/:districtId.json
```

District share images use `/og/state/:stateSlug/district/:districtId.png`. The old `/og/district/:districtId.png` path is a Himachal Pradesh shortcut. Append `-square` before `.png` on state or district images for a 1080 × 1080 card. The national share card identifies the court tier behind its figures. A missing filing denominator is shown as unavailable.

Archive endpoints return full normalized records for published snapshots. Republishing the same source reading can add another record. Results are paginated (`limit` 1–100, default 20; `offset` default 0). Follow `pagination.nextOffset` until it is `null` to fetch every page. Raw captures and unpublished data are not included.

This example prints every snapshot for a lower-court geography as one JSON record per line:

```bash
STATE_SLUG=himachal
ARCHIVE_URL="https://nyaaywatch.in/v1/states/$STATE_SLUG/archive"
offset=0
while :; do
  page=$(curl -fsS "$ARCHIVE_URL?limit=100&offset=$offset")
  jq -c '.snapshots[]' <<< "$page"
  next_offset=$(jq -r '.pagination.nextOffset // empty' <<< "$page")
  [ -n "$next_offset" ] || break
  offset=$next_offset
done
```

Use the same loop with `/v1/high-courts/$COURT_SLUG/archive` or `/v1/supreme-court/archive` for those court tiers. Supreme Court records are court-wide aggregates; NyaayWatch has no Supreme Court district data.

```mermaid
flowchart TD
  scheduled["Scheduled internal fetches"] --> reviewed["Quality-complete runs"]
  operator["Operator fetch or replay"] --> reviewed
  reviewed --> gate{"Publish gate passes?"}
  gate -->|yes| publish["Publish reviewed read model"]
  gate -->|no| alert["Provider-configured alert and human review"]
  publish --> current["Current public snapshot"]
  current --> rollback["Rollback stays one operator action"]
  rollback --> current
```

- One Azure-hosted containerized app, fronted by Cloudflare.
- PostgreSQL is the canonical store for runs, artifacts, subscriptions, and publication state.
- Azure Blob Storage stores production and local raw scrape evidence,
  normalized snapshot candidates, and release evidence. Local development uses
  Azurite, the Azure Storage emulator.
- Publish requires an operator action or a passing auto-publish gate. The change gate compares each complete run with an agreed median of its recent prior trend points, so one bad historical publication does not poison later comparisons while a sustained jump or conflicted short history still goes to review.
- Auto-publish validates fresh internal runs against quality and delta guardrails,
  publishes when safe, and sends the provider-configured alarm when blocked.
- For lower-court candidates, the sweep also compares district IDs with the latest active publication for that scope. Missing previously published districts trigger a `districts_missing` review hold even when statewide totals pass. Investigate the source coverage; use manual publication only after explicitly reviewing an intentional coverage change.
- A daily publish-pending sweep walks quality-complete runs per scope from the past 3 days and runs each through the same gate. It sends one review digest per scope with held run IDs and gate values, excluding runs superseded by a later successful publication. Unresolved runs in that window appear in each daily reminder; publish failures still alert immediately.
- A newly committed lower-court publication attempts its configured subscriber digest from the exact published snapshot, whether published through the operator API or scheduled sweep. Replay and rollback do not send digests. Delivery failures are logged separately from publication state.
- Published snapshot read models drive every public surface; rollback is one operator call.
- Azure is the production target. Deployment configuration lives under
  `infra/azure/production/`. Pull request previews use a separate,
  fixture-backed Container Apps environment under `infra/azure/previews/`.

## Repository Map

| Path | Responsibility |
| --- | --- |
| `src/api/` | Express app, public routes, operator routes, HTML rendering, RSS, embeds, and OG card registration |
| `src/api/design/`, `src/api/home/`, `src/api/pages/`, `src/api/share/` | Shared page shell, national homepage models, route renderers, and generated share images |
| `src/domain/` | Zod schemas and typed contracts for captured, candidate, and published snapshots |
| `src/ingest/`, `src/extract/`, `src/normalize/` | Pipeline stages from upstream NJDG capture to deterministic snapshot candidates |
| `src/services/` | Published snapshot orchestration, newsletter delivery, and cache invalidation |
| `src/storage/` | PostgreSQL plus Azure Blob storage |
| `src/db/` | SQL migrations and migration tooling |
| `src/dev/` | Operator CLIs, release helpers, schedule entrypoints, readiness checks, and local bootstrap scripts |
| `src/ops/` | Auto-publish gate, publish-pending runner, and alarm notification |
| `src/config/`, `src/lib/`, `src/preview/` | Environment parsing, shared utilities, and preview runtime helpers |
| `infra/azure/` | Azure production and isolated PR preview Terraform and deployment configuration |
| `.github/workflows/` | CI, Azure deployment and preview, watchdog, outreach, and scheduled-operations workflows |
| `fixtures/`, `tests/` | Captured NJDG fixtures and regression coverage |
| `brand/`, `assets/` | Brand system, logo assets, and bundled fonts |
| `docs/` | Design, methodology, release, operations, source reviews, and coverage audit docs |

See the [API reference](https://nyaaywatch.in/api) for the current contract and the homepage's lower-court selector for downloadable evidence by geography.

## Quickstart

You need Node `>=22`, npm, and Docker with Compose.

```bash
git clone https://github.com/rudrakshbhandari/nyaaywatch.git
cd nyaaywatch
cp .env.example .env
npm install
npm run docker:up
npm run dev:bootstrap
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

The local stack starts PostgreSQL and Azurite Blob Storage. `dev:bootstrap` loads the development fixtures and creates a local published snapshot, so the public routes are useful immediately.

Both `scripts/dev-up.sh` and `npm run docker:up` wait for the PostgreSQL and Azurite health checks inside Compose. No host PostgreSQL client is required.

If ports `5432` or `10000` are already in use, set `POSTGRES_PORT` and `AZURITE_BLOB_PORT` in `.env`.

Stop the local services without deleting the PostgreSQL or Azurite data volumes:

```bash
npm run docker:down
```

To deliberately reset all local persisted data, run `docker compose down -v` instead. This permanently deletes the local Compose volumes.

## Test the project

```bash
npm run typecheck
npm test
npm run test:e2e
```

For the persistent PostgreSQL and Azurite integration suite:

```bash
RUN_PERSISTENT_STACK_TESTS=1 npm run test:persistent
```

If Playwright browsers are not installed yet, run `npx playwright install` once. The test suite covers schemas and migrations, NJDG extraction, normalization, publication and rollback, API contracts, public copy, accessibility, browser flows, and operational checks.

## Contributing

NyaayWatch is open source for its pipeline code, schemas, API contracts, methodology, and transformation logic. Raw source artifacts can have separate redistribution constraints, so check the data-exposure policy before adding fixtures or downloads.

For a useful first contribution:

1. Read [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md).
2. Pick a focused issue or describe the change clearly in a pull request.
3. Keep public claims source-backed and court-tier aware.
4. Add or update tests for behavior changes.
5. Run the relevant checks before opening the pull request.

Use one branch per task and Conventional Commit messages such as `docs(readme): clarify local setup` or `fix(normalize): preserve source date provenance`.

<details>
<summary>Maintainer operations</summary>

The fetch, inspect, publish, replay, and rollback lifecycle is available locally through the operator CLI:

```bash
npm run operator:fetch -- "Manual lower-court fetch"
npm run operator:inspect -- <run-id>
npm run operator:publish -- <run-id> "Publish completed snapshot"
npm run operator:replay -- <run-id>
npm run operator:rollback -- <publication-id>
```

A completed run superseded by a newer committed publication in the same court scope cannot be published directly, even after rollback. Use an explicit replay to reprocess its stored evidence into a new run, or rollback to restore an already published snapshot. See [Storage and operator flow](docs/STORAGE_AND_OPERATIONS.md).

A successful operator replay (lower court, High Court, or Supreme Court) may include `cachePurgeWarning` in its result when the publication committed but the cache purge failed. This is not a failed replay. Verify the published run and recover the affected public-route cache separately; do not replay again just to retry the purge. See [Storage and operator flow](docs/STORAGE_AND_OPERATIONS.md).

The production watchdog checks each scheduled job's trigger, configured job and container names, command and recent execution. Replay runs do not reset the daily fetch clock. Unreadable fetch timestamps trigger a lag alert. If a failed check leaves a missing or unreadable summary, the watchdog still reports the failure.

Scheduled internal fetches run as Azure Container Apps Jobs; repository verification and watchdogs run through GitHub Actions. Read [Storage and operator flow](docs/STORAGE_AND_OPERATIONS.md), [Development workflow](docs/DEVELOPMENT_WORKFLOW.md), and [Release policy](docs/RELEASE_POLICY.md) before using those paths. Production operation requires separate credentials and access; it is not part of the local quickstart.

</details>

## Read the docs

```bash
npm run operator:remote -- --base-url=https://nyaaywatch.in publications
npm run operator:remote -- --base-url=https://nyaaywatch.in --state=UP fetch "Internal Uttar Pradesh fetch"
npm run operator:remote -- --base-url=https://nyaaywatch.in --high-court=gujarat fetch "Internal Gujarat HC fetch"
npm run operator:remote -- --base-url=https://nyaaywatch.in --supreme-court fetch "Internal SC fetch"
npm run ops:njdg-missing-zero-outreach -- --base-url=https://nyaaywatch.in
```

Lower-court operator fetch, run-list and publication-list requests default to the configured state only when no selector is supplied. Every supplied `state`, `stateSlug` or `stateCode` must identify the same supported geography. Invalid or conflicting selections return HTTP 400. The remote CLI checks every `--state` and `--state-slug` value, including repeated flags, before sending a request. Blank or conflicting values fail. It uses `STATE_SLUG` only when neither flag is supplied. Both operator CLIs accept `--supreme-court=false` to disable that selector.

Use `npm run operator:remote` for production operator actions. AWS is retired;
the previous implementation remains recoverable from Git history.

- [NyaayWatch design](docs/NYAAYWATCH_DESIGN.md): product definition, public information architecture, and constraints
- [India court coverage audit](docs/INDIA_COURT_COVERAGE_AUDIT.md): current court and geography coverage boundary
- [Long-term data strategy](docs/LONG_TERM_DATA_STRATEGY.md): current source boundary and future data and metric directions
- [Copy voice](docs/COPY_VOICE.md): public language rules
- [Engineering test plan](docs/ENG_REVIEW_TEST_PLAN.md): critical flows and required test types
- [Storage and operator flow](docs/STORAGE_AND_OPERATIONS.md): evidence, publication, replay, and rollback
- [Public data exposure policy](docs/PUBLIC_DATA_EXPOSURE_POLICY.md): what can be redistributed
- [Development workflow](docs/DEVELOPMENT_WORKFLOW.md): branches, worktrees, and local commands
- [Design system](DESIGN.md): visual and accessibility rules
- [Brand system](brand/BRAND.md): logos, type, color, and press assets
- [Maintainer roadmap](TODOS.md): approved open work and current scope

## Data sources

NyaayWatch starts from official aggregate dashboards and documents its source boundary in the repository and on the public methodology pages:
Use `npm run ops:njdg-missing-zero-outreach -- --base-url=https://nyaaywatch.in` to scan public lower-court snapshots for rows where NJDG reports pending cases but `0` filed and `0` cleared cases for last month. The command routes unresolved rows to the official NJDG CPC contact for each affected state or Union Territory. Add `--send` only when `NJDG_OUTREACH_SENDER` is an authenticated `@nyaaywatch.in` or `@outreach.nyaaywatch.in` sender and Azure Blob Storage is configured; the send path BCCs the verified sender, sets `Reply-To` from `NJDG_OUTREACH_REPLY_TO` when configured, and archives the outbound payload in Azure Blob Storage.

Extra monitoring addresses exclude official CPC mailboxes, including BCC. If the final archive write fails after Azure accepts a message, the command exits unsuccessfully and reports `archiveError` alongside the message ID and archive key. Repair that record without resending the accepted batch.

- [Supreme Court NJDG](https://scdg.sci.gov.in/scnjdg/)
- [High Court NJDG](https://njdg.ecourts.gov.in/hcnjdg_v2/)
- [District and subordinate court NJDG](https://njdg.ecourts.gov.in/njdg_v3/)
- [Department of Justice NJDG overview](https://doj.gov.in/the-national-judicial-data-grid-njdg/)

## Non-goals

NyaayWatch does not provide case-level search, PDF parsing, judge rankings, predictive forecasting, AI legal analysis, or real-time court claims. It also does not treat unlike court tiers as directly comparable.

## License

NyaayWatch is released under the [Apache License 2.0](LICENSE).
