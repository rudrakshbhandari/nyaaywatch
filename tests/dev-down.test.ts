import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

describe("local shutdown", () => {
  it.each([
    ["npm", ["run", "--silent", "docker:down"]],
    ["bash", ["scripts/dev-down.sh"]],
  ] as const)("%s preserves the local data volumes", (command, args) => {
    const directory = mkdtempSync(join(tmpdir(), "nyaaywatch-docker-test-"));
    try {
      // Intercept docker; never contact the developer's actual Docker daemon.
      writeFileSync(join(directory, "docker"), "#!/bin/sh\nprintf '%s\\n' \"$@\"\n", { mode: 0o755 });
      const output = execFileSync(command, [...args], {
        cwd: repoRoot,
        env: { ...process.env, PATH: directory + delimiter + process.env.PATH },
        encoding: "utf8",
      });
      expect(output.trim().split("\n")).toEqual(["compose", "down"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
