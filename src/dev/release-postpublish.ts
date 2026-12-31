import { buildPostpublishSummary } from "./release-ops.js";
import { readFlag } from "./cli-flags.js";
import { resolveStateCode, runReleaseCommand } from "./release-command.js";

function parseArgs() {
  const args = process.argv.slice(2);
  const publicationId = readFlag(args, "--publication-id");
  const baseUrl = readFlag(args, "--base-url") ?? process.env.BASE_URL;
  const outputPath = readFlag(args, "--output");
  const stateCode = resolveStateCode(args);

  if (!publicationId || !baseUrl) {
    throw new Error(
      "Usage: tsx src/dev/release-postpublish.ts [--state <state-code> | --state-slug <state-slug>] --publication-id <publication-id> --base-url <https://nyaaywatch.in> [--output <path>]",
    );
  }

  return { publicationId, baseUrl, outputPath, stateCode };
}

const args = parseArgs();
await runReleaseCommand(args.stateCode, (service) => buildPostpublishSummary(service, args.baseUrl, args.publicationId, args.outputPath));
