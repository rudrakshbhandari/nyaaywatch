# Public Alpha Release Policy

Operating policy for keeping the India-first public alpha trustworthy.

This policy sets cadence, publisher rules, and blocking criteria. Use `docs/ALPHA_RELEASE_CHECKLIST.md` as the release go/no-go runbook and `docs/internal/DEPLOYMENT_STATUS.md` for provider selection and live-state verification pointers. Azure deployment configuration is in `infra/azure/production/`.

This document answers four practical questions:

1. How often should NyaayWatch fetch and publish?
2. Who is allowed to publish?
3. What blocks a release?
4. What is the minimum log and alarm review routine?

## Default Alpha Cadence

Use a calm, predictable cadence for alpha:

- Lower-court internal raw fetches: **every day at 8:00 AM Asia/Kolkata across all internally proven lower-court state and Union Territory profiles**
- Supreme Court internal raw fetches: **every day at 8:10 AM Asia/Kolkata**
- High Court internal raw fetches: **every day at 8:20 AM Asia/Kolkata across reviewed High Court profiles only**
- Public snapshot publishes: **twice per week**
- Recommended publish window: **Tuesday and Friday, 11:00 AM Asia/Kolkata**
- NJDG missing-monthly-zero outreach: **Monday, Wednesday, and Friday at 04:30 UTC / 10:00 AM Asia/Kolkata while unresolved source-zero rows remain**
- Allowed exception: a same-day hotfix for broken public copy, methodology wording, or platform issues that do not weaken the trust boundary

Why this cadence:

- it separates collection freshness from public-claim changes
- it catches upstream breakage every day without making the site feel live
- it lets NyaayWatch keep source-attribution pressure on unresolved NJDG zero rows without hiding the issue or treating it as our own computed zero
- it leaves room for operator inspection before public publish
- it is frequent enough for a public alpha but slow enough to keep every release deliberate

Do not publish just because a newer run exists. Publish only after the release checklist is green for the affected court family and route scope.

Treat the daily fetches as internal evidence collection only:

- they may create completed candidate runs across all internally proven lower-court geographies, the Supreme Court tier, and reviewed High Court profiles
- they must not change the public snapshot without an explicit operator publish
- a failed daily fetch is an operational signal, not a reason to auto-publish or auto-rollback

Treat a lower-court row with pending cases but `0` filed and `0` cleared cases for last month as a source-availability condition. Public surfaces should say NJDG reports those zero monthly movement inputs, show derived clearance and gap metrics as `N/A` where the denominator would be missing, and avoid implying the court actually cleared zero at a measured pace. The automated outreach workflow may email the official CPC contacts for affected NJDG state or Union Territory rows repeatedly at the Monday/Wednesday/Friday cadence until the scan no longer finds such public rows.

## Environment Rule

`https://nyaaywatch.in` is production and is backed by the reality-named `nyaaywatch-production` stack. `https://staging.nyaaywatch.in` is dedicated staging and is backed by `nyaaywatch-staging`.

Privileged GitHub Actions jobs must use the `production` GitHub Environment. Configure that environment to accept deployments only from the protected `main` branch, and keep its operator, Azure, and communication credentials only as environment secrets or variables, without repository- or organisation-level copies under the same names. Manual dispatches must target `main`; workflows must checkout the event SHA explicitly and install locked dependencies with lifecycle scripts disabled before any credential-bearing step.

The environment split is:

- local development for implementation and fixture-backed checks
- PR previews for public UI, copy, and responsive review only
- an isolated environment suitable for release rehearsal when the scope requires one
- production public alpha at `https://nyaaywatch.in` as `nyaaywatch-production`

Do not treat production as a sandbox for destructive rehearsal. Production operator actions should use the authenticated `npm run operator:remote` lane, be release-scoped, be recorded, and be backed by an explicit rollback target.

## Publish Authority

For alpha, keep the allowlist short.

Allowed publishers must have all of the following:

- GitHub write access to the repo
- Azure production access and GitHub deployment permissions
- the operator token for the target environment
- responsibility for completing `docs/ALPHA_RELEASE_CHECKLIST.md`

Recommended alpha policy:

- **one primary publisher**: founder or release owner
- **one backup publisher**: explicitly delegated maintainer
- **no broader operator access** until the public alpha has at least a few weeks of stable operating history

If a release changes methodology, public wording, or the publish/rollback flow itself, require a second human reviewer before publish even if one operator executes the final action.

## Blocked Release Criteria

Treat a release as blocked if any one of these is true:

- `/health` is failing through the public hostname
- the production Container App health route is failing
- a new run is `partial`, `failed`, or missing required artifacts
- dedicated staging exists and the operator cannot complete `fetch -> inspect -> publish -> replay -> rollback` there before production release work
- production-lane operator validation is not release-scoped, recorded, or backed by a clear rollback target
- the homepage, court-tier pages, district pages, CSVs, evidence packs, and APIs do not agree on the active publication for the checked scope
- freshness, methodology version, source attribution, or quality state are missing from trust-critical surfaces
- the public copy implies real-time monitoring, prediction, or verdicts
- an application error or provider alert is firing and the cause is not understood
- the log review routine below has not been completed for the release window
- there is no clear rollback target in publication history

## Log And Alarm Review Routine

### Before publish

1. Open the production dashboard for the current public-alpha stack and confirm:
   - the Container App is healthy and serving the expected revision
   - structured app errors are `0` or understood
2. Review all console logs from the last 30 minutes across Azure app replicas. For Azure production:
   ```bash
   workspace_id="$(az monitor log-analytics workspace show \
     --resource-group nyaaywatch-production \
     --workspace-name nyaaywatch-production-logs \
     --query customerId \
     --output tsv)"
   query="ContainerAppConsoleLogs_CL
   | where TimeGenerated >= ago(30m)
   | where ContainerAppName_s == 'nyaaywatch-production'
   | project TimeGenerated, ContainerGroupName_g, RevisionName_s, ContainerName_s, Log_s
   | order by TimeGenerated desc"
   az monitor log-analytics query \
     --workspace "$workspace_id" \
     --analytics-query "$query" \
     --timespan PT30M \
     --output table
   ```
   `ContainerGroupName_g` identifies the replica.
3. If any `level=error` log line appears, either fix it first or explicitly record why it is safe to ignore for this release.
4. Run the public verification script against the target hostname:
   ```bash
   npm run release:verify -- --base-url=https://nyaaywatch.in
   ```
   For a lower-court geography rollout, run the same command with `--state-slug=<state-slug>` as an additional check. For tier-level release checks, run `--supreme-court` for the Supreme Court surface and `--high-court=<court-slug>` for the relevant High Court surface; each verifies the tier-specific stats, trends, data page, cache headers, and operator-auth boundary.
5. For the broad post-launch sweep, run the all-public-targets ops check:
   ```bash
   export OPERATOR_API_TOKEN=...
   npm run ops:verify-public-alpha -- --base-url=https://nyaaywatch.in
   ```
   This must stay green before treating the release window as operationally quiet. It fails if any public lower-court state, public High Court, or the Supreme Court surface has route/parity drift, a stale public snapshot, or a latest successful internal fetch run old enough to suggest the daily internal fetch cadence is slipping.
   Outside the release window, the Azure Container Apps `alpha-ops` job reruns a smaller `--target-set=smoke` check daily at 12:30 PM IST (07:00 UTC), after this schedule change is applied. A failed check sends the provider-configured alert. The daily GitHub watchdog continues to run the full sweep at 05:00 UTC. Keep the full sweep for release windows and the daily watchdog so routine monitoring does not overload the single public origin with every route family at once. The reduced smoke-check cadence means an issue arising just after a run may take up to a day to be detected by that check.
6. Run prepublish verification for the candidate run and note the rollback target:
   ```bash
   npm run release:prepublish -- --run-id=<run-id> --base-url=https://nyaaywatch.in
   ```
   For a lower-court geography rollout, add `--state-slug=<state-slug>` so the release summary verifies the matching public route family.

### During publish

Record the exact:

- run id
- publication id
- note used for publish
- reviewer name

### After publish

For the next 15 minutes:

- watch the dashboard
- confirm the public hostname still passes `/health`
- confirm `GET /v1/supreme-court/stats` reflects the intended active publication when the release touches Supreme Court data or homepage hero data
- confirm `GET /v1/high-courts/<court-slug>/stats` reflects the intended active publication when the release touches a High Court
- confirm `GET /v1/stats/himachal` and the relevant `GET /v1/states/<state-slug>/stats` route reflect the intended active publication when the release touches lower-court data
- if rolling out a High Court or Supreme Court publication, confirm the matching `/v1/high-courts/:courtSlug/stats` or `/v1/supreme-court/stats` route reflects the intended active publication
- rerun `npm run release:verify -- --base-url=https://nyaaywatch.in` and keep the JSON summary with the release notes
- rerun `release:verify` with `--supreme-court`, `--high-court=<court-slug>`, or `--state-slug=<state-slug>` for the tier actually published
- if `CLOUDFLARE_API_TOKEN` is configured for the live runtime in the active Container App configuration, confirm the public data page and CSV verification no longer require manual cache-busting and that `release:verify` passes on the stable URL alone
- run `npm run release:postpublish -- --publication-id=<publication-id> --base-url=https://nyaaywatch.in` and keep the generated markdown evidence file
- run the same postpublish command with `--state-slug=<state-slug>` for any approved state-scoped rollout
- run `npm run release:record -- --publication-id=<publication-id> --base-url=https://nyaaywatch.in --reviewer="<name>"` so `docs/internal/RELEASE_HISTORY.md` stays current
- run the same release-record command with `--state-slug=<state-slug>` for any approved state-scoped rollout

Release verification accepts a positional HTTP(S) URL, `--base-url`, or
`BASE_URL`. Spaced target flags such as `--state-slug punjab` work with each
form. Permanent HTTP errors and invalid JSON fail immediately. Transient
HTTP and network failures still retry.

Postpublish and release recording require the public run metadata, publication
time, reference date and methodology to match the active database snapshot
before writing evidence. If these differ, check the selected scope and cache
before rerunning. Use a Markdown path for `--output`. The sibling JSON file
uses the same basename, and a `.json` output path is rejected.

### Weekly review

At least once each week, even without a publish:

- scan alert history for the active production provider
- review app errors for recurring patterns
- confirm the dashboard still reflects the real stack resources
- run `npm run ops:verify-public-alpha -- --base-url=https://nyaaywatch.in`
- confirm the latest Azure Container Apps monitoring execution succeeded and review any provider-configured failure notification
- if the repo-level ops watchdog is being audited or repaired, verify Azure Container Apps job configuration and recent executions through `.github/workflows/ops-watchdog.yml`
- treat any reported daily-fetch lag as an operator issue even if the public snapshot is not yet old enough to count as stale by the product trust model, because the sweep now checks internal run history rather than published snapshot age

## Practical Release Rule

If there is any doubt, leave the old published snapshot in place.

NyaayWatch is safer when it looks slightly older than when it publishes a snapshot that cannot be defended.
