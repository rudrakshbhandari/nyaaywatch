import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import { expect, it } from "vitest";
import { loadConfig } from "../src/config/env.js";

it("loads the copied quickstart environment without Cloudflare credentials", () => {
  const config = loadConfig(parse(readFileSync(".env.example")));
  expect(config.STATE_CODE).toBe("HP");
  expect(config.CLOUDFLARE_API_TOKEN).toBeUndefined();
  expect(config.CLOUDFLARE_WEB_ANALYTICS_TOKEN).toBeUndefined();
});
