import { buildPrepublishSummary } from "./release-ops.js";
import { readFlag } from "./cli-flags.js";
import { resolveStateCode, runReleaseCommand } from "./release-command.js";

function parseArgs() {
  const args = process.argv.slice(2);
  const runId = readFlag(args, "--run-id");
  const baseUrl = readFlag(args, "--base-url") ?? process.env.BASE_URL;
  const stateCode = resolveStateCode(args);

  if (!runId || !baseUrl) {
    throw new Error(
      "Usage: tsx src/dev/release-prepublish.ts [--state <state-code> | --state-slug <state-slug>] --run-id <run-id> --base-url <https://nyaaywatch.in>",
    );
  }

  return { runId, baseUrl, stateCode };
}

const args = parseArgs();
await runReleaseCommand(args.stateCode, (service) => buildPrepublishSummary(service, args.baseUrl, args.runId));
