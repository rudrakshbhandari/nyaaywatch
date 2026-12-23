import { runOperatorInvocation, type OperatorInvocation } from "../dev/operator-ops.js";
import { createAlarmNotifier, type AlarmNotifier } from "./alarm-notifier.js";
import { evaluateAutoPublish, type AutoPublishDecision } from "./auto-publish-gate.js";

export type AutoPublishAction = "published" | "skipped_review" | "publish_failed" | "gate_inputs_missing";

export interface AutoPublishOutcome {
  action: AutoPublishAction;
  decision?: AutoPublishDecision;
  publishRunId?: string;
  error?: string;
  warning?: string;
  warningDeliveryError?: string;
}

export interface AutoPublishRequest {
  scopeLabel: string;
  selector: Pick<OperatorInvocation, "stateCode" | "highCourtCode" | "supremeCourt">;
  fetchResult: unknown;
  pendingField: "pendingTotalCases" | "pendingCases";
  note?: string;
  /**
   * Override the gate's `previousPending` baseline. The candidate's `trends`
   * array is built when the run is captured, so it reflects the publication
   * history at fetch time — not the publication history at publish time. When
   * a sweep publishes multiple runs in sequence, the second and later runs
   * need to be evaluated against the immediately-prior just-published run, not
   * against whatever was already published when this run was originally
   * captured. Pass that value here to short-circuit the candidate's trends.
   */
  previousPendingOverride?: number;
  previousDistrictIds?: string[];
}

export interface AutoPublishRunnerDeps {
  runOperator?: typeof runOperatorInvocation;
  notifier?: AlarmNotifier;
  rawEnv?: NodeJS.ProcessEnv;
  /** Collect review alerts for a caller-owned digest; publish failures still notify immediately. */
  onReview?: (review: AutoPublishReview) => void | Promise<void>;
}

export interface AutoPublishReview {
  runId: string;
  decision: AutoPublishDecision;
}

export async function runAutoPublish(
  request: AutoPublishRequest,
  deps: AutoPublishRunnerDeps = {},
): Promise<AutoPublishOutcome> {
  const rawEnv = deps.rawEnv ?? process.env;
  const runOperator = deps.runOperator ?? runOperatorInvocation;
  const notifier = deps.notifier ?? createAlarmNotifier(rawEnv);

  const inputs = extractGateInputs(request.fetchResult, request.pendingField);
  if (!inputs.runId || !inputs.qualityState) {
    return { action: "gate_inputs_missing" };
  }

  const previousPending =
    request.previousPendingOverride !== undefined && Number.isFinite(request.previousPendingOverride)
      ? request.previousPendingOverride
      : inputs.previousPending;

  const decision = evaluateAutoPublish({
    qualityState: inputs.qualityState,
    missingDistrictIds: request.previousDistrictIds?.filter((id) => !inputs.districtIds?.includes(id)),
    currentPending: inputs.currentPending,
    previousPending,
    previousPendingCandidates: request.previousPendingOverride === undefined
      ? inputs.previousPendingCandidates
      : undefined,
  });

  if (!decision.publish) {
    if (deps.onReview) {
      await deps.onReview({ runId: inputs.runId, decision });
    } else {
      const subject = `NyaayWatch review required: ${request.scopeLabel}`;
      const message = formatReviewMessage(request, inputs.runId, decision);
      await notifier.publish(subject, message);
    }
    return { action: "skipped_review", decision };
  }

  try {
    await runOperator(
      {
        ...request.selector,
        command: "publish",
        targetId: inputs.runId,
        note: request.note,
      },
      rawEnv,
    );
    return { action: "published", decision, publishRunId: inputs.runId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (await hasPublishedRun(runOperator, request.selector, inputs.runId, rawEnv)) {
      const warning = `Publication committed, but post-publish cache invalidation failed: ${message}`;
      try {
        await notifier.publish(
          `NyaayWatch publish cache invalidation warning: ${request.scopeLabel}`,
          `Run: ${inputs.runId}\n${warning}`,
        );
      } catch (notificationError) {
        const warningDeliveryError = `Cache invalidation warning delivery failed: ${
          notificationError instanceof Error ? notificationError.message : String(notificationError)
        }`;
        console.error(
          `[auto-publish] Could not deliver cache invalidation warning for ${inputs.runId}: ${warningDeliveryError}`,
        );
        return { action: "published", decision, publishRunId: inputs.runId, warning, warningDeliveryError };
      }
      return { action: "published", decision, publishRunId: inputs.runId, warning };
    }

    await notifier.publish(
      `NyaayWatch auto-publish failed: ${request.scopeLabel}`,
      `Run: ${inputs.runId}\nReason: ${message}`,
    );
    return { action: "publish_failed", decision, publishRunId: inputs.runId, error: message };
  }
}

async function hasPublishedRun(
  runOperator: typeof runOperatorInvocation,
  selector: AutoPublishRequest["selector"],
  runId: string,
  rawEnv: NodeJS.ProcessEnv,
): Promise<boolean> {
  try {
    const result = await runOperator({ ...selector, command: "publications" }, rawEnv);
    const entries: unknown[] = Array.isArray(result)
      ? result
      : result && typeof result === "object" && Array.isArray((result as Record<string, unknown>).publications)
        ? (result as Record<string, unknown>).publications as unknown[]
        : [];
    const latest = entries[0];
    if (!latest || typeof latest !== "object") {
      return false;
    }
    const run = (latest as Record<string, unknown>).run;
    return Boolean(run && typeof run === "object" && (run as Record<string, unknown>).id === runId);
  } catch {
    return false;
  }
}

interface ExtractedGateInputs {
  districtIds?: string[];
  runId?: string;
  qualityState?: string;
  currentPending?: number;
  previousPending?: number;
  previousPendingCandidates?: number[];
}

function extractGateInputs(result: unknown, pendingField: "pendingTotalCases" | "pendingCases"): ExtractedGateInputs {
  if (!result || typeof result !== "object") {
    return {};
  }
  const obj = result as Record<string, unknown>;

  const run = obj.run as Record<string, unknown> | undefined;
  const runId = typeof run?.id === "string" ? run.id : undefined;

  const candidate = obj.candidate as Record<string, unknown> | null | undefined;
  if (!candidate) {
    return { runId };
  }

  const snapshot = candidate.snapshot as Record<string, unknown> | undefined;
  const qualityState = typeof snapshot?.qualityState === "string" ? snapshot.qualityState : undefined;

  const stats = candidate.stats as Record<string, unknown> | undefined;
  const currentPendingRaw = stats?.[pendingField];
  const currentPending = typeof currentPendingRaw === "number" ? currentPendingRaw : undefined;

  const trends = Array.isArray(candidate.trends) ? (candidate.trends as Array<Record<string, unknown>>) : [];
  // New High Court artifacts carry their own baseline separate from chart data.
  // Older artifacts can have the prior publication (not the candidate) at the
  // current date. Remove only a point that actually represents the candidate.
  const historicalTrends = snapshot?.courtTier === "high_court"
    ? trends.filter((trend) =>
        trend.referenceDateAt !== snapshot.referenceDateAt ||
        trend.referenceDateKind !== snapshot.referenceDateKind ||
        trend[pendingField] !== currentPending,
      )
    : trends.slice(0, -1);
  const historicalValues = Array.isArray(candidate.historicalPendingTotals)
    ? candidate.historicalPendingTotals
    : historicalTrends.map((trend) => trend?.[pendingField]);
  const previousTrendValues = historicalValues
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const previousPending = previousTrendValues.at(-1);

  const districts = Array.isArray(candidate.districts) ? candidate.districts : [];
  const districtIds = districts.flatMap((district: Record<string, unknown>) =>
    typeof district?.districtId === "string" ? [district.districtId] : [],
  );

  return {
    runId,
    districtIds,
    qualityState,
    currentPending,
    previousPending,
    previousPendingCandidates: previousTrendValues,
  };
}

export function formatReviewDetails(runId: string, decision: AutoPublishDecision): string {
  const lines = [
    `Run: ${runId}`,
    `Reason: ${decision.reason ?? "unknown"}`,
    `Quality state: ${decision.qualityState}`,
  ];
  if (decision.missingDistrictIds?.length) {
    lines.push(`Previously published districts missing: ${decision.missingDistrictIds.join(", ")}`);
  }
  if (decision.currentPending !== undefined) {
    lines.push(`Current pending: ${decision.currentPending}`);
  }
  if (decision.previousPending !== undefined) {
    lines.push(`Historical baseline pending: ${decision.previousPending}`);
  }
  if (decision.deltaFraction !== undefined) {
    lines.push(`Delta fraction: ${(decision.deltaFraction * 100).toFixed(1)}% (threshold ${(decision.deltaThreshold * 100).toFixed(0)}%)`);
  }
  return lines.join("\n");
}

function formatReviewMessage(request: AutoPublishRequest, runId: string, decision: AutoPublishDecision): string {
  return [
    `Scope: ${request.scopeLabel}`,
    formatReviewDetails(runId, decision),
    "",
    "Inspect this run via the operator CLI and publish or discard manually once reviewed.",
  ].join("\n");
}
