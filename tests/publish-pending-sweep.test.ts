import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listRuns: vi.fn(),
  runOperator: vi.fn(),
  publishAlert: vi.fn(),
  endPool: vi.fn(),
}));

vi.mock("pg", () => ({ Pool: class { end = mocks.endPool; } }));
vi.mock("../src/config/env.js", () => ({ loadConfig: () => ({ DATABASE_URL: "postgres://unused" }) }));
vi.mock("../src/geographies.js", () => ({ SUPPORTED_STATE_CODES: ["CG", "HP"] }));
vi.mock("../src/dev/scheduled-fetch-targets.js", () => ({
  listReviewedHighCourtProfilesForScheduledFetch: () => [],
  getReviewedSupremeCourtProfileForScheduledFetch: () => { throw new Error("not reviewed"); },
}));
vi.mock("../src/storage/postgres.js", () => ({
  PgWarehouseStore: { fromPool: () => ({ listRuns: mocks.listRuns }) },
}));
vi.mock("../src/dev/operator-ops.js", () => ({ runOperatorInvocation: mocks.runOperator }));
vi.mock("../src/ops/alarm-notifier.js", () => ({
  createAlarmNotifier: () => ({ publish: mocks.publishAlert }),
}));

import { assertPublishPendingSweepSucceeded, runPublishPendingSweep } from "../src/ops/publish-pending-runner.js";

function run(id: string, hour: number) {
  return {
    id,
    status: "completed",
    qualityState: "complete",
    createdAt: `2026-09-07T${String(hour).padStart(2, "0")}:00:00.000Z`,
  };
}

function candidate(id: string, currentPending: number, previousPending = 413079) {
  return {
    run: { id },
    candidate: {
      snapshot: { qualityState: "complete" },
      stats: { pendingCases: currentPending },
      trends: [{ pendingCases: previousPending }, { pendingCases: currentPending }],
    },
  };
}

describe("publish-pending sweep review digests", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-07T12:00:00.000Z"));
    mocks.listRuns.mockResolvedValue([]);
    mocks.publishAlert.mockResolvedValue(undefined);
    mocks.endPool.mockResolvedValue(undefined);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("evaluates every held run and sends one digest with each run's evidence", async () => {
    mocks.listRuns.mockResolvedValueOnce([run("newest", 10), run("middle", 9), run("oldest", 8)]);
    const pending: Record<string, number> = { oldest: 516194, middle: 520038, newest: 521000 };
    mocks.runOperator.mockImplementation(async ({ targetId }) => candidate(targetId, pending[targetId]));

    const summary = await runPublishPendingSweep({});

    expect(summary).toMatchObject({ candidatesFound: 3, publishedCount: 0, skippedCount: 3, failedCount: 0 });
    expect(mocks.runOperator.mock.calls.map(([request]) => [request.command, request.targetId]))
      .toEqual([["inspect", "oldest"], ["inspect", "middle"], ["inspect", "newest"]]);
    expect(mocks.publishAlert).toHaveBeenCalledTimes(1);
    const [subject, message] = mocks.publishAlert.mock.calls[0];
    expect(subject).toBe("NyaayWatch review required: State (CG)");
    expect(message).toContain("Held runs requiring review: 3");
    for (const [id, value] of Object.entries(pending)) {
      expect(message).toContain(`Run: ${id}\nReason: outlier_pending_delta\nQuality state: complete\nCurrent pending: ${value}\nHistorical baseline pending: 413079`);
    }
    expect(message).toContain("Delta fraction: 25.0% (threshold 20%)");
    expect(message).toContain("Delta fraction: 25.9% (threshold 20%)");
    expect(mocks.endPool).toHaveBeenCalledOnce();
  });

  it("keeps different scopes in separate digests", async () => {
    mocks.listRuns.mockResolvedValueOnce([run("cg", 8)]).mockResolvedValueOnce([run("hp", 8)]);
    mocks.runOperator.mockImplementation(async ({ targetId }) => candidate(targetId, 520038));

    await runPublishPendingSweep({});

    expect(mocks.publishAlert.mock.calls.map(([subject]) => subject)).toEqual([
      "NyaayWatch review required: State (CG)", "NyaayWatch review required: State (HP)",
    ]);
    expect(mocks.publishAlert.mock.calls[0][1]).not.toContain("Run: hp");
    expect(mocks.publishAlert.mock.calls[1][1]).not.toContain("Run: cg");
  });

  it("holds within-threshold candidates and never dispatches publish", async () => {
    mocks.listRuns.mockResolvedValueOnce([run("latest", 10), run("safe", 9), run("oldest", 8)]);
    const pending: Record<string, number> = { oldest: 420000, safe: 450000, latest: 430000 };
    mocks.runOperator.mockImplementation(async ({ targetId }) => candidate(targetId, pending[targetId]));

    const summary = await runPublishPendingSweep({});

    expect(summary).toMatchObject({ candidatesFound: 3, publishedCount: 0, skippedCount: 3, failedCount: 0 });
    expect(mocks.runOperator.mock.calls.every(([request]) => request.command === "inspect")).toBe(true);
    expect(mocks.publishAlert).toHaveBeenCalledTimes(1);
    const message = mocks.publishAlert.mock.calls[0][1];
    expect(message).toContain("Held runs requiring review: 3");
    expect(message).toContain("Run: safe\nReason: manual_review_required");
  });

  it("still reports collected holds when inspecting a later candidate fails", async () => {
    mocks.listRuns.mockResolvedValueOnce([run("inspect-fails", 9), run("held", 8)]);
    mocks.runOperator.mockImplementation(async ({ targetId }) => {
      if (targetId === "inspect-fails") throw new Error("artifact unavailable");
      return candidate(targetId, 520038);
    });

    const summary = await runPublishPendingSweep({});

    expect(summary.failedCount).toBe(1);
    expect(mocks.publishAlert).toHaveBeenCalledWith(expect.any(String), expect.stringContaining("Run: held"));
  });

  it("records failed digest delivery for every held run and continues later scopes", async () => {
    mocks.listRuns.mockResolvedValueOnce([run("held-new", 9), run("held-old", 8)]).mockResolvedValueOnce([run("hp-safe", 8)]);
    mocks.runOperator.mockImplementation(async ({ targetId }) => candidate(targetId, targetId === "hp-safe" ? 450000 : 520038));
    mocks.publishAlert.mockRejectedValue(new Error("email delivery unavailable"));

    const summary = await runPublishPendingSweep({});

    expect(summary).toMatchObject({ candidatesFound: 3, publishedCount: 0, skippedCount: 0, failedCount: 3 });
    expect(summary.results.every((result) =>
      result.autoPublish === "skipped_review" &&
      result.error === "Review digest notification failed: email delivery unavailable"
    )).toBe(true);
    expect(mocks.runOperator.mock.calls.every(([request]) => request.command === "inspect")).toBe(true);
    expect(() => assertPublishPendingSweepSucceeded(summary)).toThrow("Publish-pending sweep failed for 3 run(s)");
    expect(mocks.endPool).toHaveBeenCalledOnce();
  });
});
