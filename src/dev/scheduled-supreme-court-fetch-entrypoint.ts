import { pathToFileURL } from "node:url";

import { runScheduledFetchJob } from "./scheduled-fetch-job.js";
import { assertScheduledSupremeCourtFetchSucceeded, runScheduledSupremeCourtFetch } from "./scheduled-supreme-court-fetch.js";

export async function main() {
  await runScheduledFetchJob("Supreme Court", runScheduledSupremeCourtFetch, assertScheduledSupremeCourtFetchSucceeded);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
