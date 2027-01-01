import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listPublicStateProfiles = vi.fn();
const listPublicHighCourtProfiles = vi.fn();
const getSupremeCourtProfile = vi.fn();
const verifyPublicRelease = vi.fn();
const fetchMock = vi.fn();

vi.mock("../src/geographies.js", () => ({
  listPublicStateProfiles,
}));

vi.mock("../src/high-courts.js", () => ({
  listPublicHighCourtProfiles,
}));

vi.mock("../src/supreme-court.js", () => ({
  getSupremeCourtProfile,
}));

vi.mock("../src/dev/release-verification.js", () => ({
  verifyPublicRelease,
}));

function release(sourceSnapshotAt: string, publishedAt: string, currentFreshnessDays: number) {
  return { snapshot: { sourceSnapshotAt, publishedAt, currentFreshnessDays, qualityState: "complete" } };
}

function completedRun(run: { id: string; stateCode: string; sourceSnapshotAt: string; completedAt: string }) {
  return Response.json({ runs: [{ ...run, status: "completed" }] });
}

describe("public alpha ops verification", () => {
  global.fetch = fetchMock as typeof fetch;

  beforeEach(() => {
    listPublicHighCourtProfiles.mockReturnValue([]);
    getSupremeCourtProfile.mockReturnValue({
      courtCode: "SCI",
      courtSlug: "supreme-court",
      courtName: "Supreme Court of India",
      publicBeta: false,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    { status: "replayed", completedAt: "2026-04-18T08:00:00.000Z" },
    { status: "completed", completedAt: "2026-04-18T08:00:00.000Z", replayOfRunId: "older" },
    { status: "published", completedAt: "not-a-date" },
  ])("does not clear lag with $status and $completedAt", async (recent) => {
    listPublicStateProfiles.mockReturnValueOnce([{ stateCode: "HP", stateName: "Himachal Pradesh", stateSlug: "himachal-pradesh" }]);
    verifyPublicRelease.mockResolvedValueOnce(release("2026-04-18T00:00:00.000Z", "2026-04-18T08:00:00.000Z", 0));
    const older = {
      id: "older", stateCode: "HP", sourceSnapshotAt: "2026-04-13T00:00:00.000Z",
      status: "published", completedAt: "2026-04-13T08:00:00.000Z",
    };
    fetchMock.mockResolvedValueOnce(Response.json({ runs: [{ ...older, id: "new", ...recent }, older] }));
    const { verifyPublicAlphaOperations, assertPublicAlphaOperationsHealthy } = await import("../src/dev/public-alpha-ops.js");
    const summary = await verifyPublicAlphaOperations("https://nyaaywatch.in", {
      now: new Date("2026-04-18T12:00:00.000Z"), operatorToken: "test",
    });
    expect(summary.dailyFetchLagTargets).toEqual(["HP"]);
    expect(summary.targets[0].latestSuccessfulRunLagDays).toBe(recent.status === "published" ? null : 5);
    expect(() => assertPublicAlphaOperationsHealthy(summary)).toThrow("daily internal fetch lag: HP");
  });

  it("aggregates the public-state sweep and keeps healthy states green", async () => {
    listPublicStateProfiles.mockReturnValueOnce([
      { stateCode: "HP", stateName: "Himachal Pradesh", stateSlug: "himachal-pradesh" },
      { stateCode: "PB", stateName: "Punjab", stateSlug: "punjab" },
    ]);
    verifyPublicRelease
      .mockResolvedValueOnce(release("2026-04-18T00:00:00.000Z", "2026-04-18T08:00:00.000Z", 0))
      .mockResolvedValueOnce(release("2026-04-17T00:00:00.000Z", "2026-04-18T08:05:00.000Z", 1));
    fetchMock
      .mockResolvedValueOnce(
        completedRun({
          id: "run_hp_latest",
          stateCode: "HP",
          sourceSnapshotAt: "2026-04-18T00:00:00.000Z",
          completedAt: "2026-04-18T08:10:00.000Z",
        }),
      )
      .mockResolvedValueOnce(
        completedRun({
          id: "run_pb_latest",
          stateCode: "PB",
          sourceSnapshotAt: "2026-04-14T00:00:00.000Z",
          completedAt: "2026-04-18T08:12:00.000Z",
        }),
      );

    const { assertPublicAlphaOperationsHealthy, verifyPublicAlphaOperations } = await import(
      "../src/dev/public-alpha-ops.js"
    );
    const summary = await verifyPublicAlphaOperations("https://nyaaywatch.in", {
      now: new Date("2026-04-18T12:00:00.000Z"),
      operatorToken: "operator-test-token",
    });

    expect(summary.totalStates).toBe(2);
    expect(summary.totalTargets).toBe(2);
    expect(summary.healthyStates).toEqual(["HP", "PB"]);
    expect(summary.healthyTargets).toEqual(["HP", "PB"]);
    expect(summary.staleStates).toEqual([]);
    expect(summary.dailyFetchLagStates).toEqual([]);
    expect(summary.failingStates).toEqual([]);
    expect(() => assertPublicAlphaOperationsHealthy(summary)).not.toThrow();
  });

  it("retries transient operator run-history fetch failures before marking a target unhealthy", async () => {
    listPublicStateProfiles.mockReturnValueOnce([{ stateCode: "HP", stateName: "Himachal Pradesh", stateSlug: "himachal-pradesh" }]);
    verifyPublicRelease.mockResolvedValueOnce(release("2026-06-01T00:00:00.000Z", "2026-06-01T03:00:00.000Z", 0));
    fetchMock
      .mockRejectedValueOnce(new Error("The operation was aborted due to timeout"))
      .mockResolvedValueOnce(
        completedRun({
          id: "run_hp_latest",
          stateCode: "HP",
          sourceSnapshotAt: "2026-06-01T00:00:00.000Z",
          completedAt: "2026-06-01T03:01:00.000Z",
        }),
      );

    const { assertPublicAlphaOperationsHealthy, verifyPublicAlphaOperations } = await import(
      "../src/dev/public-alpha-ops.js"
    );
    const summary = await verifyPublicAlphaOperations("https://nyaaywatch.in", {
      now: new Date("2026-06-01T05:30:00.000Z"),
      operatorToken: "operator-test-token",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(summary.healthyStates).toEqual(["HP"]);
    expect(summary.failingStates).toEqual([]);
    expect(() => assertPublicAlphaOperationsHealthy(summary)).not.toThrow();
  });

  it.each([
    { final: "HTTP", expected: "Expected https://nyaaywatch.in/operator/runs?stateCode=HP to return 200, received 503" },
    { final: "exception", expected: "Failed to fetch https://nyaaywatch.in/operator/runs?stateCode=HP after transient retries: timeout" },
  ])("reports the final $final error after both retry delays", async ({ final, expected }) => {
    listPublicStateProfiles.mockReturnValueOnce([{ stateCode: "HP", stateName: "Himachal Pradesh", stateSlug: "himachal-pradesh" }]);
    verifyPublicRelease.mockResolvedValueOnce(release("2026-06-01T00:00:00.000Z", "2026-06-01T03:00:00.000Z", 0));
    fetchMock.mockRejectedValueOnce(new Error("connection reset")).mockResolvedValueOnce(new Response(null, { status: 502 }));
    if (final === "HTTP") {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    } else {
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
    }

    const { verifyPublicAlphaOperations } = await import("../src/dev/public-alpha-ops.js");
    vi.useFakeTimers();
    try {
      const sweep = verifyPublicAlphaOperations("https://nyaaywatch.in", { operatorToken: "operator-test-token" });
      await vi.advanceTimersByTimeAsync(249);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect((await sweep).targets[0].error).toBe(expected);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("covers public High Court and Supreme Court release targets in the ops sweep", async () => {
    listPublicStateProfiles.mockReturnValueOnce([]);
    listPublicHighCourtProfiles.mockReturnValueOnce([
      {
        courtCode: "HPHC",
        courtName: "High Court of Himachal Pradesh",
        courtSlug: "himachal",
      },
    ]);
    getSupremeCourtProfile.mockReturnValueOnce({
      courtCode: "SCI",
      courtName: "Supreme Court of India",
      courtSlug: "supreme-court",
      publicBeta: true,
    });
    verifyPublicRelease
      .mockResolvedValueOnce(release("2026-04-18T00:00:00.000Z", "2026-04-18T08:00:00.000Z", 0))
      .mockResolvedValueOnce(release("2026-04-18T00:00:00.000Z", "2026-04-18T08:05:00.000Z", 0));
    fetchMock
      .mockResolvedValueOnce(
        completedRun({
          id: "run_hphc",
          stateCode: "HPHC",
          sourceSnapshotAt: "2026-04-18T00:00:00.000Z",
          completedAt: "2026-04-18T08:10:00.000Z",
        }),
      )
      .mockResolvedValueOnce(
        completedRun({
          id: "run_sci",
          stateCode: "SCI",
          sourceSnapshotAt: "2026-04-18T00:00:00.000Z",
          completedAt: "2026-04-18T08:12:00.000Z",
        }),
      );

    const { assertPublicAlphaOperationsHealthy, verifyPublicAlphaOperations } = await import(
      "../src/dev/public-alpha-ops.js"
    );
    const summary = await verifyPublicAlphaOperations("https://nyaaywatch.in", {
      now: new Date("2026-04-18T12:00:00.000Z"),
      operatorToken: "operator-test-token",
    });

    expect(summary.totalStates).toBe(0);
    expect(summary.totalTargets).toBe(2);
    expect(summary.healthyTargets).toEqual(["high_court:HPHC", "supreme_court:SCI"]);
    expect(summary.targets.map((target) => target.tier)).toEqual(["high_court", "supreme_court"]);
    expect(verifyPublicRelease).toHaveBeenNthCalledWith(1, "https://nyaaywatch.in", {
      highCourtSlug: "himachal",
      now: new Date("2026-04-18T12:00:00.000Z"),
    });
    expect(verifyPublicRelease).toHaveBeenNthCalledWith(2, "https://nyaaywatch.in", {
      supremeCourt: true,
      now: new Date("2026-04-18T12:00:00.000Z"),
    });
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([
      "https://nyaaywatch.in/operator/high-courts/himachal/runs",
      "https://nyaaywatch.in/operator/supreme-court/runs",
    ]);
    expect(() => assertPublicAlphaOperationsHealthy(summary)).not.toThrow();
  });

  it("limits smoke sweeps to representative lower-court, High Court, and Supreme Court targets", async () => {
    listPublicStateProfiles.mockReturnValueOnce([
      { stateCode: "HP", stateName: "Himachal Pradesh", stateSlug: "himachal-pradesh" },
      { stateCode: "PB", stateName: "Punjab", stateSlug: "punjab" },
      { stateCode: "HR", stateName: "Haryana", stateSlug: "haryana" },
    ]);
    listPublicHighCourtProfiles.mockReturnValueOnce([
      {
        courtCode: "HPHC",
        courtName: "High Court of Himachal Pradesh",
        courtSlug: "himachal",
      },
      {
        courtCode: "DLHC",
        courtName: "Delhi High Court",
        courtSlug: "delhi",
      },
    ]);
    getSupremeCourtProfile.mockReturnValueOnce({
      courtCode: "SCI",
      courtName: "Supreme Court of India",
      courtSlug: "supreme-court",
      publicBeta: true,
    });

    for (const [runId, stateCode] of [
      ["run_hp", "HP"],
      ["run_pb", "PB"],
      ["run_hphc", "HPHC"],
      ["run_sci", "SCI"],
    ]) {
      verifyPublicRelease.mockResolvedValueOnce(release("2026-06-24T00:00:00.000Z", "2026-06-24T03:00:00.000Z", 0));
      fetchMock.mockResolvedValueOnce(
        completedRun({
          id: runId,
          stateCode,
          sourceSnapshotAt: "2026-06-24T00:00:00.000Z",
          completedAt: "2026-06-24T03:00:00.000Z",
        }),
      );
    }

    const { verifyPublicAlphaOperations } = await import("../src/dev/public-alpha-ops.js");
    const summary = await verifyPublicAlphaOperations("https://nyaaywatch.in", {
      now: new Date("2026-06-24T12:00:00.000Z"),
      operatorToken: "operator-test-token",
      targetSet: "smoke",
    });

    expect(summary.totalTargets).toBe(4);
    expect(summary.healthyTargets).toEqual(["HP", "PB", "high_court:HPHC", "supreme_court:SCI"]);
    expect(verifyPublicRelease).toHaveBeenCalledTimes(4);
    expect(verifyPublicRelease).toHaveBeenNthCalledWith(1, "https://nyaaywatch.in", {
      stateSlug: "himachal-pradesh",
      now: new Date("2026-06-24T12:00:00.000Z"),
    });
    expect(verifyPublicRelease).toHaveBeenNthCalledWith(2, "https://nyaaywatch.in", {
      stateSlug: "punjab",
      now: new Date("2026-06-24T12:00:00.000Z"),
    });
    expect(verifyPublicRelease).toHaveBeenNthCalledWith(3, "https://nyaaywatch.in", {
      highCourtSlug: "himachal",
      now: new Date("2026-06-24T12:00:00.000Z"),
    });
    expect(verifyPublicRelease).toHaveBeenNthCalledWith(4, "https://nyaaywatch.in", {
      supremeCourt: true,
      now: new Date("2026-06-24T12:00:00.000Z"),
    });
  });

  it("fails when a state verification breaks or the daily fetch cadence is behind", async () => {
    listPublicStateProfiles.mockReturnValueOnce([
      { stateCode: "HP", stateName: "Himachal Pradesh", stateSlug: "himachal-pradesh" },
      { stateCode: "PB", stateName: "Punjab", stateSlug: "punjab" },
      { stateCode: "HR", stateName: "Haryana", stateSlug: "haryana" },
    ]);
    verifyPublicRelease
      .mockResolvedValueOnce(release("2026-04-18T00:00:00.000Z", "2026-04-18T08:00:00.000Z", 0))
      .mockResolvedValueOnce(release("2026-04-15T00:00:00.000Z", "2026-04-15T08:00:00.000Z", 3))
      .mockRejectedValueOnce(new Error("Expected https://nyaaywatch.in/v1/states/haryana/stats to return 200, received 500"));
    fetchMock
      .mockResolvedValueOnce(
        completedRun({
          id: "run_hp_latest",
          stateCode: "HP",
          sourceSnapshotAt: "2026-04-18T00:00:00.000Z",
          completedAt: "2026-04-18T08:10:00.000Z",
        }),
      )
      .mockResolvedValueOnce(
        completedRun({
          id: "run_pb_latest",
          stateCode: "PB",
          sourceSnapshotAt: "2026-04-15T00:00:00.000Z",
          completedAt: "2026-04-15T08:10:00.000Z",
        }),
      );

    const { assertPublicAlphaOperationsHealthy, verifyPublicAlphaOperations } = await import(
      "../src/dev/public-alpha-ops.js"
    );
    const summary = await verifyPublicAlphaOperations("https://nyaaywatch.in", {
      now: new Date("2026-04-18T12:00:00.000Z"),
      operatorToken: "operator-test-token",
    });

    expect(summary.healthyStates).toEqual(["HP"]);
    expect(summary.dailyFetchLagStates).toEqual(["PB"]);
    expect(summary.failingStates).toEqual(["HR"]);
    expect(() => assertPublicAlphaOperationsHealthy(summary)).toThrow(
      "Public alpha operations check failed: verification failures: HR; daily internal fetch lag: PB",
    );
  });

  it("does not treat an older run source snapshot date as fetch lag when the successful run finished recently", async () => {
    listPublicStateProfiles.mockReturnValueOnce([{ stateCode: "HP", stateName: "Himachal Pradesh", stateSlug: "himachal-pradesh" }]);
    verifyPublicRelease.mockResolvedValueOnce(release("2026-04-10T00:00:00.000Z", "2026-04-15T08:00:00.000Z", 8));
    fetchMock.mockResolvedValueOnce(
      Response.json({
        runs: [
          {
            id: "run_hp_latest",
            stateCode: "HP",
            sourceSnapshotAt: "2026-04-14T00:00:00.000Z",
            status: "completed",
            completedAt: "2026-04-17T20:10:06.000Z",
          },
          {
            id: "run_hp_published",
            stateCode: "HP",
            sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
            status: "published",
            completedAt: "2026-04-15T04:44:05.000Z",
          },
        ],
      }),
    );

    const { verifyPublicAlphaOperations } = await import("../src/dev/public-alpha-ops.js");
    const summary = await verifyPublicAlphaOperations("https://nyaaywatch.in", {
      now: new Date("2026-04-18T12:00:00.000Z"),
      operatorToken: "operator-test-token",
    });

    expect(summary.dailyFetchLagStates).toEqual([]);
    expect(summary.healthyStates).toEqual(["HP"]);
    expect(summary.states[0]).toMatchObject({
      sourceSnapshotAt: "2026-04-10T00:00:00.000Z",
      currentFreshnessDays: 8,
      latestSuccessfulRunId: "run_hp_latest",
      latestSuccessfulRunSourceSnapshotAt: "2026-04-14T00:00:00.000Z",
      latestSuccessfulRunLagDays: 0,
      dailyFetchLagDetected: false,
    });
  });
});
