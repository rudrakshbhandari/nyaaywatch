import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

import { getStateProfileByCodeOrSlug } from "../geographies.js";
import { getHighCourtProfileBySlug } from "../high-courts.js";
import { normalizeBaseUrl } from "./operator-http.js";

type RemoteOperatorCommand =
  | { name: "fetch"; targetId?: undefined; note?: string; stateCode?: string }
  | { name: "publications"; targetId?: undefined; note?: undefined; stateCode?: string }
  | { name: "inspect"; targetId: string; note?: undefined; stateCode?: undefined }
  | { name: "publish"; targetId: string; note?: string; stateCode?: undefined }
  | { name: "replay"; targetId: string; note?: string; stateCode?: undefined }
  | { name: "rollback"; targetId: string; note?: string; stateCode?: undefined }
  | { name: "fetch"; targetId?: undefined; note?: string; highCourtSlug: string }
  | { name: "publications"; targetId?: undefined; note?: undefined; highCourtSlug: string }
  | { name: "inspect"; targetId: string; note?: undefined; highCourtSlug: string }
  | { name: "publish"; targetId: string; note?: string; highCourtSlug: string }
  | { name: "replay"; targetId: string; note?: string; highCourtSlug: string }
  | { name: "rollback"; targetId: string; note?: string; highCourtSlug: string }
  | { name: "fetch"; targetId?: undefined; note?: string; supremeCourt: true }
  | { name: "publications"; targetId?: undefined; note?: undefined; supremeCourt: true }
  | { name: "inspect"; targetId: string; note?: undefined; supremeCourt: true }
  | { name: "publish"; targetId: string; note?: string; supremeCourt: true }
  | { name: "replay"; targetId: string; note?: string; supremeCourt: true }
  | { name: "rollback"; targetId: string; note?: string; supremeCourt: true };

export interface RemoteOperatorRequestOptions {
  baseUrl: string;
  operatorToken: string;
  connectHost?: string;
  connectPort?: number;
  timeoutMs?: number;
}

interface RemoteOperatorRequestTarget {
  url: string;
  method: "GET" | "POST";
  body?: Record<string, unknown>;
}

export async function runRemoteOperatorCommand(
  command: RemoteOperatorCommand,
  options: RemoteOperatorRequestOptions,
): Promise<unknown> {
  const { url, method, body } = buildOperatorRequestTarget(command, options.baseUrl);
  const request = {
    method,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "x-operator-token": options.operatorToken,
    },
    body: body ? JSON.stringify(body) : undefined,
  };
  const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
  const response = options.connectHost
    ? await requestWithOriginOverride(new URL(url), request, options.connectHost, options.connectPort, timeoutMs)
    : await fetch(url, { ...request, signal: AbortSignal.timeout(timeoutMs) });
  const text = await response.text();
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Operator request failed for ${url}: ${response.status} ${text}`);
  }

  return text.length === 0 ? null : JSON.parse(text);
}

export function resolveRemoteOperatorStateCode(args: string[], fallback?: string) {
  const selectors: string[] = [];
  for (const [index, arg] of args.entries()) {
    const match = /^--state(?:-slug)?(?:=(.*))?$/s.exec(arg);
    if (match) selectors.push((match[1] ?? args[index + 1] ?? "").trim());
  }
  if (!selectors.length && fallback?.trim()) selectors.push(fallback.trim());

  let stateCode: string | undefined;
  for (const selector of selectors) {
    if (!selector) throw new Error("A state selector cannot be blank.");
    const profile = getStateProfileByCodeOrSlug(selector);
    if (!profile) throw new Error(`Unsupported state selector: ${selector}`);
    if (stateCode && stateCode !== profile.stateCode) throw new Error("Conflicting state selectors.");
    stateCode = profile.stateCode;
  }
  return stateCode;
}

export function resolveRemoteOperatorHighCourtSlug(selected?: string) {
  const trimmed = selected?.trim();
  if (!trimmed) {
    return undefined;
  }

  const profile = getHighCourtProfileBySlug(trimmed);
  if (!profile) {
    throw new Error(`Unsupported High Court selector: ${trimmed}`);
  }

  return profile.courtSlug;
}

export { parseSupremeCourtSelection as resolveRemoteOperatorSupremeCourtSelection } from "./cli-flag-utils.js";

export function parseRemoteOperatorCommand(args: string[]): RemoteOperatorCommand {
  const command = args[0];
  const targetId = args[1];
  const note = args.slice(2).join(" ").trim() || undefined;

  if (!command) {
    throw new Error("A remote operator command is required.");
  }

  if (command === "fetch") {
    return { name: "fetch", note: args.slice(1).join(" ").trim() || undefined };
  }

  if (command === "publications") {
    return { name: "publications" };
  }

  if (command === "inspect" && targetId) {
    return { name: "inspect", targetId };
  }

  if (command === "publish" && targetId) {
    return { name: "publish", targetId, note };
  }

  if (command === "replay" && targetId) {
    return { name: "replay", targetId, note };
  }

  if (command === "rollback" && targetId) {
    return { name: "rollback", targetId, note };
  }

  throw new Error(`Unsupported or incomplete remote operator command: ${command}`);
}

function buildOperatorRequestTarget(command: RemoteOperatorCommand, baseUrl: string): RemoteOperatorRequestTarget {
  const root = `${normalizeBaseUrl(baseUrl)}/operator`;
  const scope = "supremeCourt" in command
    ? `${root}/supreme-court`
    : "highCourtSlug" in command
      ? `${root}/high-courts/${encodeURIComponent(command.highCourtSlug)}`
      : root;
  const stateCode = scope === root && "stateCode" in command ? command.stateCode : undefined;
  const note = command.note ? { note: command.note } : undefined;

  if (command.name === "fetch") {
    return {
      url: `${scope}/runs/fetch`,
      method: "POST",
      body: scope === root ? { ...note, ...(stateCode ? { stateCode } : {}) } : note,
    };
  }

  if (command.name === "publications") {
    const search = stateCode ? `?stateCode=${encodeURIComponent(stateCode)}` : "";
    return { url: `${scope}/publications${search}`, method: "GET" };
  }

  const id = encodeURIComponent(command.targetId);
  if (command.name === "inspect") {
    return { url: `${scope}/runs/${id}`, method: "GET" };
  }

  const resource = command.name === "rollback" ? "publications" : "runs";
  return { url: `${scope}/${resource}/${id}/${command.name}`, method: "POST", body: note };
}

function requestWithOriginOverride(
  url: URL,
  input: { method: "GET" | "POST"; headers: Record<string, string>; body?: string },
  connectHost: string,
  connectPort: number | undefined,
  timeoutMs: number,
) {
  const isHttps = url.protocol === "https:";
  const requestImpl = isHttps ? httpsRequest : httpRequest;
  const port = connectPort ?? Number(url.port || (isHttps ? "443" : "80"));

  return new Promise<{ status: number; text: () => string }>((resolve, reject) => {
    const request = requestImpl(
      {
        hostname: connectHost,
        method: input.method,
        path: `${url.pathname}${url.search}`,
        port,
        servername: isHttps ? url.hostname : undefined,
        headers: {
          ...input.headers,
          "content-length": input.body ? Buffer.byteLength(input.body) : 0,
          host: url.host,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 500,
            text: () => Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );

    request.on("error", reject);
    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error(`Operator request timed out after ${timeoutMs}ms.`));
    });

    request.end(input.body);
  });
}
