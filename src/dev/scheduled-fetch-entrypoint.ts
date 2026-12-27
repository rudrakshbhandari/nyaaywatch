import { pathToFileURL } from "node:url";

import { runScheduledFetchJob } from "./scheduled-fetch-job.js";
import { assertScheduledFetchSucceeded, runScheduledFetches } from "./scheduled-fetch.js";

export async function main() {
  await runScheduledFetchJob("scheduled", runScheduledFetches, assertScheduledFetchSucceeded);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
