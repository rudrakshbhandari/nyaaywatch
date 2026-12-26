import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const config = readFileSync("infra/azure/production/main.tf", "utf8");
const [app, jobs] = config.split('resource "azurerm_container_app_job"');

describe("Azure optional settings", () => {
  it.each([
    ["cloudflare_api_token", 2],
    ["azure_communication_connection_string", 2],
    ["azure_email_sender", 1],
    ["alarm_email_to", 1],
  ] as const)("omits null and empty %s values consistently across app and jobs", (variable, count) => {
    for (const resource of [app, jobs]) {
      const guards = resource.split("\n").map((line) => line.trim())
        .filter((line) => line.startsWith("for_each") && line.includes(`var.${variable}`));
      expect(guards).toEqual(Array(count).fill(`for_each = compact([var.${variable}])`));
    }
  });
});
