import { createAlarmNotifier, type AlarmNotifier } from "./alarm-notifier.js";
import { evaluateAutoPublish, type AutoPublishDecision } from "./auto-publish-gate.js";

export type AutoPublishAction = "skipped_review" | "gate_inputs_missing";

export interface AutoPublishOutcome {
  action: AutoPublishAction;
  decision?: AutoPublishDecision;
}

export interface AutoPublishRequest {
  scopeLabel: string;
  fetchResult: unknown;
  pendingField: "pendingTotalCases" | "pendingCases";
}

export interface AutoPublishRunnerDeps {
  notifier?: AlarmNotifier;
  rawEnv?: NodeJS.ProcessEnv;
  /** Collect review alerts for a caller-owned digest. */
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
  const notifier = deps.notifier ?? createAlarmNotifier(rawEnv);

  const inputs = extractGateInputs(request.fetchResult, request.pendingField);
  if (!inputs.runId || !inputs.qualityState) {
    return { action: "gate_inputs_missing" };
  }

  const decision = evaluateAutoPublish({
    qualityState: inputs.qualityState,
    currentPending: inputs.currentPending,
    previousPending: inputs.previousPending,
    previousPendingCandidates: inputs.previousPendingCandidates,
  });

  if (deps.onReview) {
    await deps.onReview({ runId: inputs.runId, decision });
  } else {
    const subject = `NyaayWatch review required: ${request.scopeLabel}`;
    const message = formatReviewMessage(request.scopeLabel, inputs.runId, decision);
    await notifier.publish(subject, message);
  }
  return { action: "skipped_review", decision };
}

interface ExtractedGateInputs {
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
  const previousTrendValues = trends
    .slice(0, -1)
    .map((trend) => trend?.[pendingField])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const previousPending = previousTrendValues.at(-1);

  return {
    runId,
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

function formatReviewMessage(scopeLabel: string, runId: string, decision: AutoPublishDecision): string {
  return [
    `Scope: ${scopeLabel}`,
    formatReviewDetails(runId, decision),
    "",
    "Inspect this run via the operator CLI and publish or discard manually once reviewed.",
  ].join("\n");
}
