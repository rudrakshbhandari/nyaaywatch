import { createServer, type Server } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import {
  parseRemoteOperatorCommand,
  resolveRemoteOperatorHighCourtSlug,
  resolveRemoteOperatorStateCode,
  runRemoteOperatorCommand,
} from "../src/dev/operator-remote-client.js";

describe("remote operator client", () => {
  const servers: Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const server = servers.pop();
        server?.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("sends state-scoped fetch requests through the base URL", async () => {
    let receivedBody = "";
    let receivedToken = "";
    const server = createServer((request, response) => {
      receivedToken = request.headers["x-operator-token"]?.toString() ?? "";
      request.on("data", (chunk) => {
        receivedBody += chunk.toString();
      });
      request.on("end", () => {
        response.setHeader("content-type", "application/json");
        response.statusCode = 201;
        response.end(JSON.stringify({ ok: true }));
      });
    });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected a TCP address.");
    }

    const result = await runRemoteOperatorCommand(
      { name: "fetch", note: "UP fetch", stateCode: "UP" },
      {
        baseUrl: `http://127.0.0.1:${address.port}`,
        operatorToken: "remote-operator-token",
      },
    );

    expect(result).toEqual({ ok: true });
    expect(receivedToken).toBe("remote-operator-token");
    expect(JSON.parse(receivedBody)).toEqual({
      note: "UP fetch",
      stateCode: "UP",
    });
  });

  it("keeps the full fetch note instead of dropping the first word", () => {
    expect(parseRemoteOperatorCommand(["fetch", "Internal", "Punjab", "proof", "fetch"])).toEqual({
      name: "fetch",
      note: "Internal Punjab proof fetch",
    });
  });

  it.each([
    ["fetch", "--state=PB", "--state-slug=himachal-pradesh"],
    ["publications", "--state", "PB", "--state=HP"],
    ["--state-slug=punjab", "--state-slug", "himachal-pradesh", "fetch"],
    ["fetch", "--state=", "--state-slug=punjab"],
    ["publications", "--state-slug", "  "],
    ["fetch", "--state"],
    ["--state=unknown", "--state-slug=punjab", "publications"],
  ])("rejects inconsistent or invalid remote state flags for %s", (...args) => {
    expect(() => resolveRemoteOperatorStateCode(args, "punjab")).toThrow(/state selector/i);
  });

  it("uses the environment only when no explicit state flags are present", () => {
    expect(resolveRemoteOperatorStateCode(["fetch"])).toBeUndefined();
    expect(resolveRemoteOperatorStateCode(["publications"], "punjab")).toBe("PB");
    expect(resolveRemoteOperatorStateCode(["--state=HP", "--state-slug", "himachal-pradesh", "fetch"], "punjab")).toBe("HP");
  });

  it("resolves the internal Punjab and Haryana pilot slug", () => {
    expect(resolveRemoteOperatorHighCourtSlug("punjab-and-haryana")).toBe("punjab-and-haryana");
  });

  it.each([
    [{ name: "publications", stateCode: "UP" }, "GET", "/operator/publications?stateCode=UP", ""],
    [{ name: "publications", highCourtSlug: resolveRemoteOperatorHighCourtSlug("himachal")! }, "GET", "/operator/high-courts/himachal/publications", ""],
    [{ name: "publications", supremeCourt: true }, "GET", "/operator/supreme-court/publications", ""],
    [{ name: "fetch" }, "POST", "/operator/runs/fetch", "{}"],
    [{ name: "fetch", supremeCourt: true }, "POST", "/operator/supreme-court/runs/fetch", ""],
    [{ name: "inspect", targetId: "a/b" }, "GET", "/operator/runs/a%2Fb", ""],
    [{ name: "publish", targetId: "a/b", note: "reviewed" }, "POST", "/operator/runs/a%2Fb/publish", '{"note":"reviewed"}'],
    [{ name: "replay", targetId: "a/b", highCourtSlug: "himachal" }, "POST", "/operator/high-courts/himachal/runs/a%2Fb/replay", ""],
    [{ name: "rollback", targetId: "a/b", supremeCourt: true }, "POST", "/operator/supreme-court/publications/a%2Fb/rollback", ""],
  ] as const)("keeps the canonical host for %j", async (command, method, path, body) => {
    const server = createServer(async (request, response) => {
      let receivedBody = "";
      for await (const chunk of request) receivedBody += chunk.toString();
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({
        host: request.headers.host,
        path: request.url,
        method: request.method,
        token: request.headers["x-operator-token"],
        body: receivedBody,
      }));
    });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected a TCP address.");
    }

    const result = await runRemoteOperatorCommand(command, {
      baseUrl: "http://nyaaywatch.in/",
      operatorToken: "remote-operator-token",
      connectHost: "127.0.0.1",
      connectPort: address.port,
    });

    expect(result).toEqual({ host: "nyaaywatch.in", path, method, token: "remote-operator-token", body });
  });
});
