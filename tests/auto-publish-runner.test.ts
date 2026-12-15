import { describe, expect, it } from "vitest";

import type { AlarmNotifier } from "../src/ops/alarm-notifier.js";
import { runAutoPublish } from "../src/ops/auto-publish-runner.js";

function makeNotifier(): AlarmNotifier & { calls: Array<{ subject: string; message: string }> } {
  const calls: Array<{ subject: string; message: string }> = [];
  return {
    calls,
    async publish(subject, message) {
      calls.push({ subject, message });
    },
  };
}

const baseFetchResult = (qualityState: string, currentPending: number, previousPending?: number) => ({
  run: { id: "run_abc" },
  candidate: {
    snapshot: { qualityState },
    stats: { pendingTotalCases: currentPending, pendingCases: currentPending },
    trends: previousPending !== undefined
      ? [
          { pendingTotalCases: previousPending, pendingCases: previousPending },
          { pendingTotalCases: currentPending, pendingCases: currentPending },
        ]
      : [{ pendingTotalCases: currentPending, pendingCases: currentPending }],
  },
});

describe("runAutoPublish", () => {
  it("holds a complete candidate for explicit operator review", async () => {
    const notifier = makeNotifier();

    const outcome = await runAutoPublish(
      {
        scopeLabel: "Supreme Court",
        fetchResult: baseFetchResult("complete", 10500, 10000),
        pendingField: "pendingTotalCases",
      },
      { notifier },
    );

    expect(outcome).toMatchObject({
      action: "skipped_review",
      decision: { publish: false, reason: "manual_review_required" },
    });
    expect(notifier.calls).toHaveLength(1);
    expect(notifier.calls[0].subject).toContain("review required");
    expect(notifier.calls[0].message).toContain("manual_review_required");
  });

  it("holds first-time publication candidates for explicit operator review", async () => {
    const notifier = makeNotifier();

    const outcome = await runAutoPublish(
      {
        scopeLabel: "High Court (delhi)",
        fetchResult: baseFetchResult("complete", 10500),
        pendingField: "pendingTotalCases",
      },
      { notifier },
    );

    expect(outcome).toMatchObject({
      action: "skipped_review",
      decision: {
        publish: false,
        reason: "manual_review_required",
        currentPending: 10500,
      },
    });
    expect(notifier.calls).toHaveLength(1);
  });

  it("holds semantic changes even when the pending total is unchanged", async () => {
    const notifier = makeNotifier();
    const fetchResult = {
      run: { id: "run_compromised" },
      candidate: {
        snapshot: { qualityState: "complete" },
        stats: {
          pendingCases: 10000,
          filedLastMonthCases: 9999,
          clearedLastMonthCases: 1,
        },
        districts: [{ districtId: "attacker-choice", districtName: "Attacker Choice" }],
        trends: [{ pendingCases: 10000 }, { pendingCases: 10000 }],
      },
    };

    const outcome = await runAutoPublish(
      {
        scopeLabel: "State (HP)",
        fetchResult,
        pendingField: "pendingCases",
      },
      { notifier },
    );

    expect(outcome).toMatchObject({
      action: "skipped_review",
      decision: { publish: false, reason: "manual_review_required", deltaFraction: 0 },
    });
    expect(notifier.calls[0].message).toContain("Run: run_compromised");
  });

  it("retains the outlier reason for operator diagnostics", async () => {
    const notifier = makeNotifier();

    const outcome = await runAutoPublish(
      {
        scopeLabel: "State (HP)",
        fetchResult: baseFetchResult("complete", 20000, 10000),
        pendingField: "pendingCases",
      },
      { notifier },
    );

    expect(outcome.action).toBe("skipped_review");
    expect(outcome.decision?.reason).toBe("outlier_pending_delta");
    expect(notifier.calls[0].message).toContain("outlier_pending_delta");
  });

  it("retains the incomplete-quality reason for operator diagnostics", async () => {
    const notifier = makeNotifier();

    const outcome = await runAutoPublish(
      {
        scopeLabel: "State (HP)",
        fetchResult: baseFetchResult("partial", 10000, 10000),
        pendingField: "pendingCases",
      },
      { notifier },
    );

    expect(outcome.action).toBe("skipped_review");
    expect(outcome.decision?.reason).toBe("quality_not_complete");
    expect(notifier.calls).toHaveLength(1);
  });

  it("reports missing gate inputs when the fetch result lacks a candidate", async () => {
    const notifier = makeNotifier();

    const outcome = await runAutoPublish(
      {
        scopeLabel: "State (HP)",
        fetchResult: { run: { id: "run_abc" } },
        pendingField: "pendingCases",
      },
      { notifier },
    );

    expect(outcome.action).toBe("gate_inputs_missing");
    expect(notifier.calls).toHaveLength(0);
  });

  it("collects held candidates for one caller-owned digest", async () => {
    const notifier = makeNotifier();
    const reviews: string[] = [];

    const outcome = await runAutoPublish(
      {
        scopeLabel: "State (HP)",
        fetchResult: baseFetchResult("complete", 10500, 10000),
        pendingField: "pendingCases",
      },
      {
        notifier,
        onReview: (review) => { reviews.push(review.runId); },
      },
    );

    expect(outcome.action).toBe("skipped_review");
    expect(reviews).toEqual(["run_abc"]);
    expect(notifier.calls).toHaveLength(0);
  });
});
