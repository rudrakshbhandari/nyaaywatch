import { pathToFileURL } from "node:url";

import { runScheduledFetchJob } from "./scheduled-fetch-job.js";
import { assertScheduledHighCourtFetchSucceeded, runScheduledHighCourtFetches } from "./scheduled-high-court-fetch.js";

export async function main() {
  await runScheduledFetchJob("High Court", runScheduledHighCourtFetches, assertScheduledHighCourtFetchSucceeded);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
