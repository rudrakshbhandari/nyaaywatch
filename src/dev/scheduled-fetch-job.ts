import { createAlarmNotifier } from "../ops/alarm-notifier.js";
import { JOB_ERROR_PREFIX, JOB_RESULT_PREFIX } from "./job-entrypoint-format.js";

export async function runScheduledFetchJob<T>(
  label: string,
  run: (notePrefix?: string) => Promise<T>,
  assertSucceeded: (summary: T) => void,
) {
  try {
    const notePrefix = process.argv.slice(2).join(" ").trim() || undefined;
    const summary = await run(notePrefix);
    console.log(`${JOB_RESULT_PREFIX}${JSON.stringify(summary)}`);
    assertSucceeded(summary);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`${JOB_ERROR_PREFIX}${message}`);
    try {
      await createAlarmNotifier().publish(`NyaayWatch ${label} fetch failed`, message);
    } catch (notificationError) {
      const notificationMessage = notificationError instanceof Error ? notificationError.message : String(notificationError);
      console.error(`[alarm-notifier] Failed to publish ${label} fetch failure: ${notificationMessage}`);
    }
    throw error;
  }
}

export function extractRunId(result: unknown) {
  if (!result || typeof result !== "object") {
    return undefined;
  }

  if ("run" in result && result.run && typeof result.run === "object" && "id" in result.run && typeof result.run.id === "string") {
    return result.run.id;
  }

  if ("id" in result && typeof result.id === "string") {
    return result.id;
  }

  return undefined;
}
