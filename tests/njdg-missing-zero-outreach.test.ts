import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildOutreachArchiveKey,
  composeNjdgOutreachMessage,
  deriveOutreachBcc,
  deriveOutreachReplyTo,
  deriveOutreachRecipients,
  parseEmailList,
  planNjdgOutreach,
  sendOutreachEmail,
  sourceReportsMissingMonthlyMovement,
  validateOutreachSourceEmail,
  type MissingMonthlyMovementIssue,
} from "../src/dev/njdg-missing-zero-outreach.js";
import { listStateProfiles } from "../src/geographies.js";

const { upload, beginSend } = vi.hoisted(() => ({ upload: vi.fn(), beginSend: vi.fn() }));
vi.mock("@azure/communication-email", () => ({ EmailClient: class { beginSend = beginSend; } }));
vi.mock("@azure/storage-blob", () => ({
  BlobServiceClient: class {
    getContainerClient() {
      return { createIfNotExists: vi.fn(), getBlockBlobClient: () => ({ upload }) };
    }
  },
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function issue(overrides: Partial<MissingMonthlyMovementIssue> = {}): MissingMonthlyMovementIssue {
  return {
    scope: "state",
    stateCode: "AR",
    stateName: "Arunachal Pradesh",
    sourceSnapshotAt: "2026-04-30T00:00:00.000Z",
    referenceDateAt: "2026-04-30T00:00:00.000Z",
    referenceDateKind: "source_snapshot_at",
    sourceAttribution: "National Judicial Data Grid",
    pendingCases: 1200,
    filedLastMonthCases: 0,
    clearedLastMonthCases: 0,
    publicUrl: "https://nyaaywatch.in/states/arunachal-pradesh",
    ...overrides,
  };
}

describe("NJDG missing zero outreach", () => {
  it("flags only non-empty pending rows with zero monthly movement", () => {
    expect(sourceReportsMissingMonthlyMovement(1, 0, 0)).toBe(true);
    expect(sourceReportsMissingMonthlyMovement(0, 0, 0)).toBe(false);
    expect(sourceReportsMissingMonthlyMovement(1, 2, 0)).toBe(false);
    expect(sourceReportsMissingMonthlyMovement(1, 0, 3)).toBe(false);
  });

  it("routes affected rows to the official CPC contact for each state or Union Territory", () => {
    expect(
      deriveOutreachRecipients([
        issue({ stateCode: "AR", stateName: "Arunachal Pradesh" }),
        issue({ stateCode: "NL", stateName: "Nagaland" }),
        issue({ stateCode: "ML", stateName: "Meghalaya" }),
        issue({ stateCode: "WB", stateName: "West Bengal" }),
        issue({ stateCode: "AN", stateName: "Andaman and Nicobar Islands" }),
      ]),
    ).toEqual(["cpc-asm@aij.gov.in", "cpc-mgl@aij.gov.in", "cpc-cal@aij.gov.in"]);
  });

  it("has an official CPC route for every supported lower-court geography", () => {
    expect(() =>
      deriveOutreachRecipients(
        listStateProfiles().map((profile) =>
          issue({
            stateCode: profile.stateCode,
            stateName: profile.stateName,
          }),
        ),
      ),
    ).not.toThrow();
  });

  it("adds optional extra recipients without duplicating CPC addresses", () => {
    expect(deriveOutreachRecipients([issue()], "cpc-asm@aij.gov.in, ecommittee@aij.gov.in")).toEqual([
      "cpc-asm@aij.gov.in",
      "ecommittee@aij.gov.in",
    ]);
  });

  it("BCCs the verified sender as the default archive copy", () => {
    expect(deriveOutreachBcc("rudrakshbhandari99@gmail.com")).toEqual(["rudrakshbhandari99@gmail.com"]);
    expect(deriveOutreachBcc("rudrakshbhandari99@gmail.com", "ops@example.com, rudrakshbhandari99@gmail.com")).toEqual([
      "ops@example.com",
      "rudrakshbhandari99@gmail.com",
    ]);
  });

  it("accepts only authenticated NyaayWatch outreach domains", () => {
    expect(validateOutreachSourceEmail(" data@nyaaywatch.in ")).toBe("data@nyaaywatch.in");
    expect(validateOutreachSourceEmail(" Data@Outreach.NyaayWatch.In ")).toBe("data@outreach.nyaaywatch.in");
    expect(() => validateOutreachSourceEmail("rudrakshbhandari99@gmail.com")).toThrow("personal mailbox");
    expect(() => validateOutreachSourceEmail("data@fake-nyaaywatch.in")).toThrow("personal mailbox");
  });

  it("uses the source sender as the default reply-to with optional overrides", () => {
    expect(deriveOutreachReplyTo("data@nyaaywatch.in")).toEqual(["data@nyaaywatch.in"]);
    expect(deriveOutreachReplyTo("data@nyaaywatch.in", "rudrakshbhandari99@gmail.com")).toEqual([
      "rudrakshbhandari99@gmail.com",
      "data@nyaaywatch.in",
    ]);
  });

  it("builds stable archive object keys for outbound email records", () => {
    expect(buildOutreachArchiveKey("2026-05-01T06:02:51.350Z")).toBe(
      "ops/njdg-missing-zero-outreach/2026/05/01/2026-05-01T06-02-51-350Z.json",
    );
  });

  it("keeps the email wording source-aware and includes recipients", () => {
    const message = composeNjdgOutreachMessage("https://nyaaywatch.in", [issue()]);

    expect(message.to).toEqual(["cpc-asm@aij.gov.in"]);
    expect(message.text).toContain("under your High Court CPC coverage");
    expect(message.text).toContain("We are marking these derived monthly movement metrics as N/A");
    expect(message.text).toContain("NJDG shows a non-zero pending backlog but reports 0 filed and 0 disposed cases");
  });

  it("includes every jurisdiction row even when another CPC exceeds the first 25 rows", () => {
    const rows = Array.from({ length: 26 }, (_, i) => issue({ scope: "district", districtName: `District ${i + 1}` }));
    rows.push(issue({ stateCode: "ML", stateName: "Meghalaya" }));
    const batches = planNjdgOutreach("https://nyaaywatch.in", rows, "cpc-asm@aij.gov.in, oversight@example.com");
    expect(batches.map((batch) => batch.issues.length)).toEqual([25, 1, 1]);
    expect(batches.flatMap((batch) => batch.issues)).toEqual(rows);
    expect(batches[1]!.message.text).toContain("District 26");
    expect(batches[2]!.message.to).toEqual(["cpc-mgl@aij.gov.in", "oversight@example.com"]);
    expect(batches[2]!.message.text).toContain("Meghalaya");
    expect(batches[2]!.message.text).not.toContain("Arunachal Pradesh");
    expect(batches.every((batch) => !batch.message.text.includes("Additional affected rows"))).toBe(true);
    const archiveKeys = batches.map((_, i) => buildOutreachArchiveKey("2026-05-01T06:02:51.350Z", i + 1));
    expect(new Set(archiveKeys).size).toBe(batches.length);
  });

  it("excludes unrelated official addresses even as mixed-case monitoring recipients", () => {
    const extras = "CPC-CAL@aij.gov.in,monitor@example.com";
    const expected = ["cpc-asm@aij.gov.in", "monitor@example.com"];
    expect(deriveOutreachRecipients([issue()], extras)).toEqual(expected);
    expect(planNjdgOutreach("https://nyaaywatch.in", [issue()], extras)[0]?.message.to).toEqual(expected);
    expect(deriveOutreachBcc("sender@example.com", extras)).toEqual(["monitor@example.com", "sender@example.com"]);
  });

  it("blocks delivery without prepared evidence and preserves an accepted message ID on final archive failure", async () => {
    vi.stubEnv("NJDG_OUTREACH_SENDER", "data@nyaaywatch.in");
    vi.stubEnv("AZURE_COMMUNICATION_CONNECTION_STRING", "mock");
    vi.stubEnv("AZURE_STORAGE_ACCOUNT_URL", "https://example.invalid");
    vi.stubEnv("AZURE_STORAGE_CONTAINER", "archive");
    const context = { baseUrl: "https://nyaaywatch.in", issues: [issue()], checkedAt: "2026-05-01T06:02:51.350Z" };
    const message = composeNjdgOutreachMessage(context.baseUrl, context.issues);
    upload.mockRejectedValueOnce(new Error("prepare failed"));
    await expect(sendOutreachEmail(message, context)).rejects.toThrow("prepare failed");
    expect(beginSend).not.toHaveBeenCalled();
    upload.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("final write failed"));
    beginSend.mockResolvedValue({ pollUntilDone: async () => ({ status: "Succeeded", id: "accepted" }) });
    await expect(sendOutreachEmail(message, context)).resolves.toMatchObject({
      messageId: "accepted", archiveError: "Error: final write failed", archiveKey: buildOutreachArchiveKey(context.checkedAt),
    });
    expect(beginSend).toHaveBeenCalledOnce();
  });

  it("parses comma-separated recipient overrides", () => {
    expect(parseEmailList(" one@example.com, two@example.com ,, ")).toEqual(["one@example.com", "two@example.com"]);
  });
});
