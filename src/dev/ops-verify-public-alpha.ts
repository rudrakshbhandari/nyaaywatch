import {
  assertPublicAlphaOperationsHealthy,
  DEFAULT_DAILY_FETCH_LAG_THRESHOLD_DAYS,
  verifyPublicAlphaOperations,
} from "./public-alpha-ops.js";
import { readFlag } from "./cli-flags.js";
import { readPublicAlphaMonitorLagThreshold, readPublicAlphaMonitorTargetSet } from "./public-alpha-monitor.js";

async function main() {
  const args = process.argv.slice(2);
  const baseUrl = readFlag(args, "--base-url") ?? process.env.BASE_URL;
  const operatorToken = process.env.OPERATOR_API_TOKEN;
  if (!baseUrl) {
    throw new Error("Usage: tsx src/dev/ops-verify-public-alpha.ts --base-url <https://nyaaywatch.in> [--daily-fetch-lag-days <2>] [--target-set <all|smoke>]");
  }
  if (!operatorToken) {
    throw new Error("ops:verify-public-alpha requires OPERATOR_API_TOKEN so daily internal fetch cadence is checked from operator run history.");
  }

  const dailyFetchLagThresholdDays = readPublicAlphaMonitorLagThreshold(args) ?? DEFAULT_DAILY_FETCH_LAG_THRESHOLD_DAYS;
  const summary = await verifyPublicAlphaOperations(baseUrl, {
    dailyFetchLagThresholdDays,
    operatorToken,
    targetSet: readPublicAlphaMonitorTargetSet(args),
  });
  console.log(JSON.stringify(summary, null, 2));
  assertPublicAlphaOperationsHealthy(summary);
}

await main();
