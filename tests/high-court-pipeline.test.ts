import { afterEach, describe, expect, it, vi } from "vitest";

import { extractHighCourtCaptureBundle, extractHighCourtSourceSnapshotAt } from "../src/extract/high-court-njdg-html.js";
import { getHighCourtProfile } from "../src/high-courts.js";
import { buildHighCourtPageUrl, HcNjdgSourceClient } from "../src/ingest/high-court-source-client.js";
import { BASE_HIGH_COURT_HTML, buildHighCourtCaptureBundle, buildHimachalHighCourtCaptureBundle } from "./fixtures/high-court.js";

const HIMACHAL_HIGH_COURT_HTML = BASE_HIGH_COURT_HTML
  .replace("Principal Bench Fixture", "Principal Bench Himachal P")
  .split('<p class="text-white rounded p-1">')[0];

const MALFORMED_DISPOSAL_HTML = `
${HIMACHAL_HIGH_COURT_HTML.replace(
  `<td><span class='h4'><a href="#" onclick="fetchStateData('disp',3);" data-bs-toggle="modal" data-bs-target="#modal_state_data">976</a></span></td>`,
  `<td><span class='h4'><a href="#" onclick="fetchStateData('disp',3);" aria-label="976" data-bs-toggle="modal" data-bs-target="#modal_state_data">976</span></td>`,
).replace(
  `<td><span class='h4'><a href="#" onclick="fetchStateData('disp',1);" data-bs-toggle="modal" data-bs-target="#modal_state_data">6,528</a></span></td>`,
  `<!--<td><span class='h4'><a href="#" onclick="fetchStateData('disp',2);" data-bs-toggle="modal" data-bs-target="#modal_state_data">5,552</span></td>
  <td><span class='h4'><a href="#" onclick="fetchStateData('disp',3);" data-bs-toggle="modal" data-bs-target="#modal_state_data">976</span></td>
  <td><span class='h4'><a href="#" onclick="fetchStateData('disp',1);" data-bs-toggle="modal" data-bs-target="#modal_state_data">6,528</span></td>-->
  <td><span class='h4'><a href="#" onclick="fetchStateData('disp',1);" data-bs-toggle="modal" data-bs-target="#modal_state_data">6,528</a></span></td>`,
)}
`;

describe("High Court source client", () => {
  function stubHimachalPage() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        statusText: "OK",
        text: async () => HIMACHAL_HIGH_COURT_HTML,
        url,
      })),
    );
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("builds the Himachal High Court NJDG URL", () => {
    expect(buildHighCourtPageUrl(getHighCourtProfile("HPHC"))).toBe(
      "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=2~5",
    );
  });

  it("builds the Allahabad High Court NJDG URL for the Uttar Pradesh internal wave", () => {
    expect(buildHighCourtPageUrl(getHighCourtProfile("UPHC"))).toBe(
      "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=9~13",
    );
  });

  it("builds the Wave 1 Delhi, Kerala, and Madras NJDG URLs", () => {
    expect(buildHighCourtPageUrl(getHighCourtProfile("DLHC"))).toBe(
      "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=7~26",
    );
    expect(buildHighCourtPageUrl(getHighCourtProfile("KLHC"))).toBe(
      "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=32~4",
    );
    expect(buildHighCourtPageUrl(getHighCourtProfile("MDHC"))).toBe(
      "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=33~10",
    );
  });

  it("captures the selected High Court page and bench options", async () => {
    stubHimachalPage();
    const client = new HcNjdgSourceClient(getHighCourtProfile("HPHC"));
    const bundle = await client.captureLatest();

    expect(bundle.courtCode).toBe("HPHC");
    expect(bundle.courtSlug).toBe("himachal");
    expect(bundle.homePage.url).toBe("https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=2~5");
    expect(bundle.coveredGeographies).toEqual([
      {
        geographyCode: "HP",
        geographyName: "Himachal Pradesh",
        geographyType: "state",
        lowerCourtStateCode: "HP",
      },
    ]);
    expect(bundle.benchOptions).toEqual([{ benchCode: "1", benchName: "Principal Bench Himachal P" }]);
  });

  it("retains a wrong-court response as raw evidence but rejects it at extraction", async () => {
    stubHimachalPage();
    const client = new HcNjdgSourceClient(getHighCourtProfile("UPHC"));
    const bundle = await client.captureLatest();

    expect(bundle.homePage.html).toBe(HIMACHAL_HIGH_COURT_HTML);
    expect(() => extractHighCourtCaptureBundle(bundle)).toThrow(/does not uniquely select 9~13/);
    expect(bundle.courtCode).toBe("UPHC");
    expect(bundle.courtSlug).toBe("uttar-pradesh");
    expect(bundle.courtName).toBe("Allahabad High Court");
    expect(bundle.coveredGeographies).toEqual([
      {
        geographyCode: "UP",
        geographyName: "Uttar Pradesh",
        geographyType: "state",
        lowerCourtStateCode: "UP",
      },
    ]);
    expect(bundle.homePage.url).toBe("https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=9~13");
  });
});

describe("High Court NJDG extraction", () => {
  it.each([
    "",
    '<select id="state_code"><option value="2~5">HP</option></select>',
    '<select id="state_code"><option selected value="9~13">UP</option><option selected value="2~5">HP</option></select>',
    '<select id="state_code"><option selected value="2~5">HP</option></select><select id="state_code1"><option selected value="9~13">UP</option></select>',
  ])("rejects missing or ambiguous selected court evidence (%s)", (selection) => {
    const bundle = buildHimachalHighCourtCaptureBundle();
    bundle.homePage.html = bundle.homePage.html.replace(/<select[\s\S]*?<\/select>/, selection);
    expect(() => extractHighCourtCaptureBundle(bundle)).toThrow(/selector/);
  });

  it("binds the stored court metadata to the requested service scope", () => {
    expect(() => extractHighCourtCaptureBundle(buildHimachalHighCourtCaptureBundle(), "UPHC")).toThrow(/requested court/);
  });

  it("rejects impossible calendar days while preserving leap days", () => {
    expect(() => extractHighCourtSourceSnapshotAt("Last Reviewed and Updated on : 31-02-2026")).toThrow(/Invalid NJDG/);
    expect(extractHighCourtSourceSnapshotAt("Last Reviewed and Updated on : 29-02-2024")).toBe("2024-02-29T00:00:00.000Z");
  });

  it("extracts Himachal High Court aggregate metrics from the selected page", () => {
    const bundle = buildHimachalHighCourtCaptureBundle();
    bundle.homePage.html = HIMACHAL_HIGH_COURT_HTML;
    bundle.benchOptions = [{ benchCode: "1", benchName: "Principal Bench Himachal P" }];
    const extracted = extractHighCourtCaptureBundle(bundle);

    expect(extracted.pendingCases).toEqual({
      civilCases: 91881,
      criminalCases: 13718,
      totalCases: 105599,
    });
    expect(extracted.institutedLastMonth).toEqual({
      civilCases: 6021,
      criminalCases: 1025,
      totalCases: 7046,
    });
    expect(extracted.disposedLastMonth).toEqual({
      civilCases: 5552,
      criminalCases: 976,
      totalCases: 6528,
    });
    expect(extracted.ageBucketTotals).toEqual({
      lessThanOneYear: 31279,
      oneToThreeYears: 22071,
      threeToFiveYears: 13093,
      fiveToTenYears: 31406,
      aboveTenYears: 7750,
    });
    expect(extracted.caseTypes).toEqual(["Writ Petition", "Second Appeal"]);
  });

  it("extracts disposal values even when the criminal cell is missing a closing anchor in live HC NJDG HTML", () => {
    const bundle = buildHighCourtCaptureBundle(getHighCourtProfile("UPHC"));
    bundle.homePage.html = MALFORMED_DISPOSAL_HTML.replace("2~5", "9~13");
    bundle.benchOptions = [{ benchCode: "1", benchName: "Principal Bench" }];
    expect(bundle.homePage.html).toMatch(/aria-label="976"[^>]*>976<\/span>/);
    const extracted = extractHighCourtCaptureBundle(bundle);

    expect(extracted.disposedLastMonth).toEqual({
      civilCases: 5552,
      criminalCases: 976,
      totalCases: 6528,
    });
  });

  it("returns null for a monthly tile NJDG is still recomputing instead of failing the whole capture", () => {
    // NJDG serves the monthly tile as an animated progress bar with the real value
    // cells HTML-commented-out while it recomputes the accumulator (notably around the
    // calendar-month boundary). This is the exact shape that took MP High Court's daily
    // fetch down for days and flapped the public-alpha-ops alarm.
    const recomputingHtml = HIMACHAL_HIGH_COURT_HTML.replace(
      /(Instituted in last month<\/span><\/div>\s*)<table[\s\S]*?<\/table>/,
      `$1<div class="card-body" id=''>
<table width='100%' cellpadding='0' align='center' class='text-center'>
  <tr><td colspan='3'><div class="progress" style="height:10px;"><div class="progress-bar progress-bar-striped bg-success progress-bar-animated" role="progressbar" style="width:" aria-valuenow="25" aria-valuemin="0" aria-valuemax="100"><span class="progressText"></span></div></div></td></tr>
  <tr><!--<td><span class='h4'><a href="#" onclick="fetchCasesRecords('ins',2);" data-bs-toggle="modal" data-bs-target="#modal_case_data"></span></td>
  <td><span class='h4'><a href="#" onclick="fetchCasesRecords('ins',3);"></span></td>
  <td><span class='h4'><a href="#" onclick="fetchCasesRecords('ins',1);"></span></td>--></tr>
</table>`,
    );

    const bundle = buildHighCourtCaptureBundle(getHighCourtProfile("MPHC"), "2026-06-02T00:00:00.000Z");
    bundle.homePage.html = recomputingHtml.replace("2~5", "23~23");
    bundle.benchOptions = [{ benchCode: "1", benchName: "Principal Bench" }];
    const extracted = extractHighCourtCaptureBundle(bundle);

    expect(extracted.institutedLastMonth).toBeNull();
    // The rest of the page still parses; only the recomputing tile is deferred.
    expect(extracted.disposedLastMonth).toEqual({
      civilCases: 5552,
      criminalCases: 976,
      totalCases: 6528,
    });
    expect(extracted.pendingCases.totalCases).toBe(105599);
  });

  it("still fails loudly when a monthly tile is genuinely malformed (no recompute placeholder)", () => {
    const driftedHtml = HIMACHAL_HIGH_COURT_HTML.replace(
      /(Instituted in last month<\/span><\/div>\s*)<table[\s\S]*?<\/table>/,
      `$1<table width='100%' class='text-center'><tr><th>Civil</th><th>Criminal</th><th>Total</th></tr></table>`,
    );

    const bundle = buildHighCourtCaptureBundle(getHighCourtProfile("MPHC"), "2026-06-02T00:00:00.000Z");
    bundle.homePage.html = driftedHtml.replace("2~5", "23~23");
    bundle.benchOptions = [{ benchCode: "1", benchName: "Principal Bench" }];
    expect(() => extractHighCourtCaptureBundle(bundle)).toThrow("Could not extract instituted in last month values from High Court HTML.");
  });

  it("records the current source-date gap explicitly when the static High Court page does not expose a date", () => {
    expect(extractHighCourtSourceSnapshotAt(HIMACHAL_HIGH_COURT_HTML)).toBeNull();
  });
});
