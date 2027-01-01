import { recordReleaseHistory } from "./release-ops.js";
import { readFlag } from "./cli-flags.js";
import { resolveStateCode, runReleaseCommand } from "./release-command.js";

function parseArgs() {
  const args = process.argv.slice(2);
  const publicationId = readFlag(args, "--publication-id");
  const baseUrl = readFlag(args, "--base-url") ?? process.env.BASE_URL;
  const reviewer = readFlag(args, "--reviewer");
  const note = readFlag(args, "--note");
  const outputPath = readFlag(args, "--output");
  const historyPath = readFlag(args, "--history-path");
  const stateCode = resolveStateCode(args);

  if (!publicationId || !baseUrl || !reviewer) {
    throw new Error(
      "Usage: tsx src/dev/release-record.ts [--state <state-code> | --state-slug <state-slug>] --publication-id <publication-id> --base-url <https://nyaaywatch.in> --reviewer <name> [--note <text>] [--output <path>] [--history-path <path>]",
    );
  }

  return { publicationId, baseUrl, reviewer, note, outputPath, historyPath, stateCode };
}

const args = parseArgs();
await runReleaseCommand(args.stateCode, (service) => recordReleaseHistory(service, args));
