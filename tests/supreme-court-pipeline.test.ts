import { afterEach, describe, expect, it, vi } from "vitest";

import {
  extractSupremeCourtCaptureBundle,
  extractSupremeCourtSourceSnapshotAt,
} from "../src/extract/supreme-court-njdg-html.js";
import { SupremeCourtNjdgSourceClient } from "../src/ingest/supreme-court-source-client.js";
import { BASE_SUPREME_COURT_HTML, buildSupremeCourtCaptureBundle } from "./fixtures/supreme-court.js";

describe("Supreme Court source client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("includes the underlying network cause when the NJDG request fails", async () => {
    const cause = Object.assign(new Error("connect timed out"), { code: "ETIMEDOUT" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed", { cause })));

    const client = new SupremeCourtNjdgSourceClient();

    await expect(client.captureLatest()).rejects.toThrow(
      "Failed to fetch Supreme Court NJDG page https://scdg.sci.gov.in/scnjdg/: TypeError: fetch failed; cause: Error [ETIMEDOUT]: connect timed out",
    );
  });

  it("captures the Supreme Court NJDG dashboard page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        statusText: "OK",
        text: async () => BASE_SUPREME_COURT_HTML,
        url,
      })),
    );

    const client = new SupremeCourtNjdgSourceClient();
    const bundle = await client.captureLatest();

    expect(bundle.courtCode).toBe("SCI");
    expect(bundle.homePage.url).toBe("https://scdg.sci.gov.in/scnjdg/");
  });
});

describe("Supreme Court NJDG extraction", () => {
  it("extracts the aggregate Supreme Court metrics from the source page", () => {
    const extracted = extractSupremeCourtCaptureBundle(buildSupremeCourtCaptureBundle());

    expect(extracted.pendingCivil).toEqual({
      registeredCases: 54949,
      unregisteredCases: 17934,
      totalCases: 72883,
    });
    expect(extracted.pendingCriminal).toEqual({
      registeredCases: 15402,
      unregisteredCases: 3960,
      totalCases: 19362,
    });
    expect(extracted.pendingRegisteredCases).toBe(70351);
    expect(extracted.pendingUnregisteredCases).toBe(21894);
    expect(extracted.pendingTotalCases).toBe(92245);
    expect(extracted.institutedLastMonth).toEqual({
      civilCases: 4502,
      criminalCases: 2136,
      totalCases: 6638,
    });
    expect(extracted.disposedLastMonth).toEqual({
      civilCases: 2970,
      criminalCases: 1765,
      totalCases: 4735,
    });
    expect(extracted.institutedCurrentYear).toEqual({
      civilCases: 1225,
      criminalCases: 567,
      totalCases: 1792,
    });
    expect(extracted.disposedCurrentYear).toEqual({
      civilCases: 1004,
      criminalCases: 636,
      totalCases: 1640,
    });
  });

  it("keeps the source-date contract explicit when the page lacks a defensible source snapshot timestamp", () => {
    expect(extractSupremeCourtSourceSnapshotAt(BASE_SUPREME_COURT_HTML)).toBeNull();
  });

  const currentCards = BASE_SUPREME_COURT_HTML
    .replaceAll(">Registered Cases<", ">Registered Cases :<")
    .replaceAll(">Unregistered Cases<", ">Unregistered Listed\n Matters :<")
    .replace(">17934<", ">10,611<")
    .replace(">3960<", ">1,988<")
    .replace(">21894<", ">12,599<")
    .replace(">54949<", ">56,100<")
    .replace(">15402<", ">18,506<")
    .replace(">70351<", ">74,606<")
    .replace("72883", "66,711")
    .replace("19362", "20,494")
    .replace("92245", "87,205");
  const scrutiny = "<b>Note :</b> Under Scrutiny / Defective cases : 11,169 ( Civil 8,721 and Criminal 2,448)";

  it("includes separately displayed scrutiny counts in the historical pending series", () => {
    const extracted = extractSupremeCourtCaptureBundle(buildSupremeCourtCaptureBundle(undefined, currentCards + scrutiny));
    expect(extracted.pendingCivil).toEqual({ registeredCases: 56100, unregisteredCases: 19332, totalCases: 75432 });
    expect(extracted.pendingCriminal).toEqual({ registeredCases: 18506, unregisteredCases: 4436, totalCases: 22942 });
    expect(extracted.pendingRegisteredCases).toBe(74606);
    expect(extracted.pendingUnregisteredCases).toBe(23768);
    expect(extracted.pendingTotalCases).toBe(98374);
  });

  it("rejects listed-only cards when their scrutiny breakdown is missing", () => {
    expect(() => extractSupremeCourtCaptureBundle(buildSupremeCourtCaptureBundle(undefined, currentCards)))
      .toThrow("Could not establish the full Supreme Court NJDG unregistered pending count");
  });

  it("rejects inconsistent scrutiny totals", () => {
    const html = currentCards + scrutiny.replace("11,169", "11,170");
    expect(() => extractSupremeCourtCaptureBundle(buildSupremeCourtCaptureBundle(undefined, html)))
      .toThrow("Supreme Court NJDG pending counts do not reconcile");
  });

  it("rejects inconsistent displayed card totals", () => {
    const html = currentCards.replace("87,205", "87,204") + scrutiny;
    expect(() => extractSupremeCourtCaptureBundle(buildSupremeCourtCaptureBundle(undefined, html)))
      .toThrow("Supreme Court NJDG pending counts do not reconcile");
  });

  it("keeps the old totals when the legacy cards already include scrutiny", () => {
    const html = BASE_SUPREME_COURT_HTML
      .replaceAll(">Registered Cases<", ">Registered Cases :<")
      .replaceAll(">Unregistered Cases<", ">Unregistered Cases :<") + scrutiny;
    const extracted = extractSupremeCourtCaptureBundle(buildSupremeCourtCaptureBundle(undefined, html));
    expect(extracted.pendingUnregisteredCases).toBe(21894);
    expect(extracted.pendingTotalCases).toBe(92245);
  });
});
