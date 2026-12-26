import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

describe("ops watchdog issue report", () => {
  function renderAlert(contents: string) {
    const workflow = readFileSync(".github/workflows/ops-watchdog.yml", "utf8");
    const step = workflow.split("- name: Compose watchdog alert")[1]?.split("- name: Sync watchdog issue")[0];
    const script = step?.match(/node <<'NODE'\n([\s\S]*?)\n\s*NODE/)?.[1];
    expect(script).toBeDefined();

    let report = "";
    const fs = {
      readFileSync: () => contents,
      writeFileSync: (_path: string, contents: string) => { report = contents; },
    };
    runInNewContext(script!, {
      require: () => fs,
      process: { env: { PUBLIC_ALPHA_OUTCOME: "failure", INTERNAL_FETCH_OUTCOME: "success" } },
    });

    return report;
  }

  it.each(["", "{", "{}", "null"])("writes a failure alert despite unreadable summary %j", (contents) => {
    const report = renderAlert(contents);
    expect(report).toContain("The scheduled ops watchdog is failing.");
    expect(report).toContain("Public alpha summary missing or unreadable");
    expect(report).toContain("Schedule summary missing or unreadable");
  });

  it("includes failed targets across court tiers", () => {
    const summary = {
      healthyTargets: ["HP"], totalTargets: 4,
      staleTargets: ["supreme_court:SCI"],
      dailyFetchLagTargets: ["high_court:HPHC"],
      failingTargets: ["high_court:DLHC"],
    };
    const report = renderAlert(JSON.stringify(summary));
    expect(report).toContain("Healthy targets: 1/4");
    expect(report).toContain("Stale targets: supreme_court:SCI");
    expect(report).toContain("Daily fetch lag targets: high_court:HPHC");
    expect(report).toContain("Verification failures: high_court:DLHC");
  });
});
