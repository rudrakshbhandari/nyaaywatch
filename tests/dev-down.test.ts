import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

describe("local stack", () => {
  it.each([
    ["npm", ["run", "--silent", "docker:down"], ["compose", "down"]],
    ["bash", ["scripts/dev-down.sh"], ["compose", "down"]],
    ["bash", ["scripts/dev-up.sh"], ["compose", "up", "-d", "--wait", "postgres", "azurite"]],
  ] as const)("%s %j preserves volumes and uses service health checks on startup", (command, args, expected) => {
    const directory = mkdtempSync(join(tmpdir(), "nyaaywatch-docker-test-"));
    try {
      // Intercept docker; never contact the developer's actual Docker daemon.
      writeFileSync(join(directory, "docker"), "#!/bin/sh\nprintf '%s\\n' \"$@\"\n", { mode: 0o755 });
      const output = execFileSync(command, [...args], {
        cwd: repoRoot,
        timeout: 5000,
        env: { ...process.env, POSTGRES_PORT: "55432", PATH: directory + delimiter + process.env.PATH },
        encoding: "utf8",
      });
      expect(output.trim().split("\n")).toEqual(expected);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
