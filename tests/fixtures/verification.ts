import { once } from "node:events";
import type { Server } from "node:http";

import { onTestFinished } from "vitest";

import { createTestContext } from "../helpers.js";

export async function createVerificationContext(options?: Parameters<typeof createTestContext>[0]) {
  const context = await createTestContext(options);
  onTestFinished(() => context.pool.end());
  return context;
}

export async function listen(server: Server) {
  await once(server.listen(0, "127.0.0.1"), "listening");
  onTestFinished(() => server[Symbol.asyncDispose]());

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected an ephemeral TCP port.");
  }
  return `http://127.0.0.1:${address.port}`;
}
