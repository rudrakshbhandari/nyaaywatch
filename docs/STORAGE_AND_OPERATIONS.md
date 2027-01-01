# Storage and operator flow

## Current production storage

- PostgreSQL stores runs, artifact metadata, published snapshots, and publication
  history.
- Azure Blob Storage stores production raw captures and normalized candidates.
- The public site and API read only published snapshots.
- Local development and CI use PostgreSQL and Azurite Blob Storage to exercise
  the production storage adapter without cloud credentials.

## Operator lifecycle

1. **Fetch:** capture official source data, store it with checksums, and create
   a run in PostgreSQL.
2. **Inspect:** verify the run completed and review its candidate and evidence.
3. **Publish:** require complete artifacts, valid data, and a passing quality
   gate before materializing the public snapshot. The run must still be
   completed and must not have been superseded by a committed publication
   from another run created at the same time or later in the same court scope.
4. **Replay:** reprocess stored source evidence through the same deterministic
   extraction and normalization steps.
5. **Rollback:** append a publication event that restores a prior snapshot.

A run keeps its original completion time when published. The daily fetch
monitor uses that time to measure capture cadence. Use the publication event
for the time the snapshot became public.

A superseded candidate stays ineligible for direct publication even if the
newer publication is later rolled back. If the historical source evidence
needs to be corrected or reprocessed, explicitly replay the stored raw capture
into a new run, understanding that replay publishes its newly derived snapshot.
If the intent is instead to restore an already published snapshot, use the
rollback operation with the desired publication ID. Review the evidence before
either operation; do not attempt to bypass the supersession check.

The public API and website continue to resolve the latest publication event.
Operator endpoints require `x-operator-token`; preview runtimes keep operator
routes disabled by default.

### Source validation during fetch and replay

High Court extraction requires the state_code selector in the stored HTML to
select the configured court. The additional state_code1 selector must agree
when present. A request URL alone cannot establish court identity. Invalid
calendar dates in High Court and lower-court footers fail extraction, and
lower-court candidates with duplicate district IDs fail validation. Inspect
the raw evidence for a failed run and fetch corrected data before publishing.

### Lower-court district coverage hold

The publish-pending sweep compares each lower-court candidate's districts with
the current published snapshot for the same scope. If previously published
district IDs are missing, it holds the otherwise quality-complete run with
review reason `districts_missing` (including the missing IDs), regardless of
whether statewide totals pass the change gate.

A coverage hold is not a failed capture. Inspect the candidate and stored
source evidence, check all missing districts against the official dashboard,
and fetch a corrected complete candidate if the omission is unexpected. If
the coverage change is intentional and verified, a maintainer may explicitly
publish the reviewed run through the manual operator path, provided the
remaining publication requirements (including the supersession check) pass.

### Supreme Court replay evidence

A Supreme Court replay requires both a raw capture and a candidate on the
source run. A missing candidate stops replay before a new run is created.
The copy must match the stored raw checksum. When replay corrects a reading
with the same reference date and date kind, the new snapshot uses the
corrected values in trends and finalized months. Earlier published snapshots
remain unchanged.

### Replay committed but cache purge failed

An operator replay response in any court tier may include the optional
`cachePurgeWarning` string. The returned run, publication and snapshot were
committed successfully; cached public pages or API responses may still show
the former publication. Use the returned publication/run IDs to verify the
committed result via the operator publication history before taking recovery
action. Do not replay again just to retry the purge.

An authorized cache operator should repair the provider configuration or service
failure and purge the affected scope's public URLs. For Supreme Court and High
Court release-route purges, use the existing `release:purge-public-routes`
command with `--supreme-court` or `--high-court=<court-slug>`, respectively,
with production Cloudflare configuration. For lower courts and any additional
affected routes not covered by that command, use the provider's targeted URL
purge following the route list built by
`src/services/public-cache-invalidation.ts`. Verify that public snapshot
metadata and counts match the committed publication afterward.

### Subscriber digests

Confirmation links expire 168 hours after issue. Migration 004 uses the
subscription creation time for existing tokens. A repeat request reuses an
unexpired pending link without extending it. Expired pending and unsubscribed
addresses receive a new token. Confirmed unsubscribe links remain valid.
Missing mail configuration or a failed send returns HTTP 503. An invalid,
expired or used confirmation returns HTTP 400 without claiming success.
Digests use the snapshot publication date. RSS descriptions use each
publication event's date, including rollbacks.

When newsletter delivery is configured, each newly committed lower-court
publication (manual operator API or scheduled sweep) attempts delivery using
its exact committed snapshot. The operator/sweep waits for this attempt before
closing its database connection. Replay and rollback never send this digest.
A delivery failure is logged without changing committed publication state;
there is no durable delivery retry or outbox in this flow. Do not rerun a
committed publication merely to resend mail.

## Operator commands

Use the remote operator lane for production actions:

```bash
npm run operator:remote -- --base-url=https://nyaaywatch.in publications
npm run operator:remote -- --base-url=https://nyaaywatch.in --state=UP fetch "Internal Uttar Pradesh fetch"
```

For local work, copy `.env.example` to `.env`, run `npm run docker:up`,
`npm install`, and `npm run dev:bootstrap`, then start the app with
`npm run dev`. Azurite emulates the Azure Blob endpoint used by production.

## Release evidence

Follow `docs/ALPHA_RELEASE_CHECKLIST.md` and `docs/RELEASE_POLICY.md`. Run the
prepublish checks, publish only a quality-complete candidate, verify public
routes afterward, save the release evidence, and record the publication in
`docs/internal/RELEASE_HISTORY.md`. Use `docs/internal/DEPLOYMENT_STATUS.md` for
the configured production provider and live-state verification pointers.
