import { afterEach, describe, expect, it, vi } from "vitest";

import { extractHighCourtCaptureBundle, extractHighCourtSourceSnapshotAt } from "../src/extract/high-court-njdg-html.js";
import { getHighCourtProfile } from "../src/high-courts.js";
import { buildHighCourtPageUrl, HcNjdgSourceClient } from "../src/ingest/high-court-source-client.js";
import { buildHimachalHighCourtCaptureBundle } from "./fixtures/high-court.js";

const HIMACHAL_HIGH_COURT_HTML = `
<select class='form-select me-2 w-50' id='state_code' name='state_code'>
  <option value="2~5" selected>High Court of Himachal Pradesh</option>
</select>
<select class='form-select w-50' id='dist_code' name='dist_code'>
  <option value=''>Select Bench</option>
  <option value="1">Principal Bench Himachal P</option>
</select>
<h4 class="card-title mb-0 d-inline">Civil Cases</h4><span class="float-end h2 m-0 "> 91,881</span>
<h4 class="card-title mb-0 d-inline">Criminal Cases</h4><span class="float-end h2 m-0 ">13,718</span>
<h4 class="card-title mb-0 d-inline">Total Cases</h4><span class="float-end h2 m-0 "> 1,05,599</span>
<div class="card-header text-center h6"><span style='color: #04624E;font-weight: bold;'>Instituted in last month</span></div>
<table width='100%' cellpadding='0' align='center' class='text-center'>
  <tr>
    <td><span class='h4'><a href="#" onclick="fetchStateData('ins',2);" data-bs-toggle="modal" data-bs-target="#modal_state_data">6,021</a></td>
    <td><span class='h4'><a href="#" onclick="fetchStateData('ins',3);" data-bs-toggle="modal" data-bs-target="#modal_state_data">1,025</a></td>
    <td><span class='h4'><a href="#" onclick="fetchStateData('ins',1);" data-bs-toggle="modal" data-bs-target="#modal_state_data">7,046</a></td>
  </tr>
</table>
<div class="card-header text-center h6"><span style='color: #205E79;font-weight: bold;'>Disposal in last month</span></div>
<table width='100%' cellpadding='0' align='center' class='text-center'>
  <tr>
    <td><span class='h4'><a href="#" onclick="fetchStateData('disp',2);" data-bs-toggle="modal" data-bs-target="#modal_state_data">5,552</a></span></td>
    <td><span class='h4'><a href="#" onclick="fetchStateData('disp',3);" data-bs-toggle="modal" data-bs-target="#modal_state_data">976</a></span></td>
    <td><span class='h4'><a href="#" onclick="fetchStateData('disp',1);" data-bs-toggle="modal" data-bs-target="#modal_state_data">6,528</a></span></td>
  </tr>
</table>
<select name="case_type_gr" id="case_type_gr" class="form-select form-select-sm mt-3">
  <option value="10">All</option>
  <option value="0">Writ Petition</option>
  <option value="1">Second Appeal</option>
</select>
<h6 class="pt-1 fw-bold" style="color:#198754;">Less than one year</h6>
<tr>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot0_1',2);" aria-label="26,806" data-bs-toggle="modal" data-bs-target="#modal_year_data">26,806</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot0_1',3);" aria-label="4,473" data-bs-toggle="modal" data-bs-target="#modal_year_data">4,473</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot0_1',1);" aria-label="31,279 (30%)" data-bs-toggle="modal" data-bs-target="#modal_year_data">31,279 (30%)</span></td>
</tr>
<h6 class="pt-1 fw-bold" style="color:#198754;">1 to 3 Years</h6>
<tr>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot1_3',2);" aria-label="19,056" data-bs-toggle="modal" data-bs-target="#modal_year_data">19,056</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot1_3',3);" aria-label="3,015" data-bs-toggle="modal" data-bs-target="#modal_year_data">3,015</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot1_3',1);" aria-label="22,071 (21%)" data-bs-toggle="modal" data-bs-target="#modal_year_data">22,071 (21%)</span></td>
</tr>
<h6 class="pt-1 fw-bold" style="color:#198754;">3 to 5 Years</h6>
<tr>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot3_5',2);" aria-label="11,482" data-bs-toggle="modal" data-bs-target="#modal_year_data">11,482</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot3_5',3);" aria-label="1,611" data-bs-toggle="modal" data-bs-target="#modal_year_data">1,611</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot3_5',1);" aria-label="13,093 (12%)" data-bs-toggle="modal" data-bs-target="#modal_year_data">13,093 (12%)</span></td>
</tr>
<h6 class="pt-1 fw-bold" style="color:#198754;">5 to 10 Years</h6>
<tr>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot5_10',2);" aria-label="28,070" data-bs-toggle="modal" data-bs-target="#modal_year_data">28,070</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot5_10',3);" aria-label="3,336" data-bs-toggle="modal" data-bs-target="#modal_year_data">3,336</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('tot5_10',1);" aria-label="31,406 (30%)" data-bs-toggle="modal" data-bs-target="#modal_year_data">31,406 (30%)</span></td>
</tr>
<h6 class="pt-1 fw-bold" style="color:#198754;">Above 10 Years</h6>
<tr>
  <td><span class="h4"><a href="#" onclick="fetchYearData('above_10',2);" aria-label="6,467" data-bs-toggle="modal" data-bs-target="#modal_year_data">6,467</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('above_10',3);" aria-label="1,283" data-bs-toggle="modal" data-bs-target="#modal_year_data">1,283</span></td>
  <td><span class="h4"><a href="#" onclick="fetchYearData('above_10',1);" aria-label="7,750 (7%)" data-bs-toggle="modal" data-bs-target="#modal_year_data">7,750 (7%)</span></td>
</tr>
<p>Last Reviewed and Updated on : </p>
`;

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
    const extracted = extractHighCourtCaptureBundle({
      capturedAt: "2026-04-19T00:00:00.000Z",
      courtCode: "HPHC",
      courtName: "High Court of Himachal Pradesh",
      courtSlug: "himachal",
      coveredGeographies: [
        {
          geographyCode: "HP",
          geographyName: "Himachal Pradesh",
          geographyType: "state",
          lowerCourtStateCode: "HP",
        },
      ],
      sourceName: "HC NJDG High Court of Himachal Pradesh dashboard",
      sourceAttribution: "High Courts of India National Judicial Data Grid for High Court of Himachal Pradesh",
      homePage: {
        url: "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=2~5",
        html: HIMACHAL_HIGH_COURT_HTML,
      },
      benchOptions: [{ benchCode: "1", benchName: "Principal Bench Himachal P" }],
    });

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
    const extracted = extractHighCourtCaptureBundle({
      capturedAt: "2026-04-19T00:00:00.000Z",
      courtCode: "UPHC",
      courtName: "Allahabad High Court",
      courtSlug: "uttar-pradesh",
      coveredGeographies: [
        {
          geographyCode: "UP",
          geographyName: "Uttar Pradesh",
          geographyType: "state",
          lowerCourtStateCode: "UP",
        },
      ],
      sourceName: "HC NJDG Allahabad High Court dashboard",
      sourceAttribution: "High Courts of India National Judicial Data Grid for Allahabad High Court",
      homePage: {
        url: "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=9~13",
        html: MALFORMED_DISPOSAL_HTML.replace("2~5", "9~13"),
      },
      benchOptions: [{ benchCode: "1", benchName: "Principal Bench" }],
    });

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

    const extracted = extractHighCourtCaptureBundle({
      capturedAt: "2026-06-02T00:00:00.000Z",
      courtCode: "MPHC",
      courtName: "High Court of Madhya Pradesh",
      courtSlug: "madhya-pradesh",
      coveredGeographies: [
        {
          geographyCode: "MP",
          geographyName: "Madhya Pradesh",
          geographyType: "state",
          lowerCourtStateCode: "MP",
        },
      ],
      sourceName: "HC NJDG High Court of Madhya Pradesh dashboard",
      sourceAttribution: "High Courts of India National Judicial Data Grid for High Court of Madhya Pradesh",
      homePage: {
        url: "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=23~23",
        html: recomputingHtml.replace("2~5", "23~23"),
      },
      benchOptions: [{ benchCode: "1", benchName: "Principal Bench" }],
    });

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

    expect(() =>
      extractHighCourtCaptureBundle({
        capturedAt: "2026-06-02T00:00:00.000Z",
        courtCode: "MPHC",
        courtName: "High Court of Madhya Pradesh",
        courtSlug: "madhya-pradesh",
        coveredGeographies: [
          {
            geographyCode: "MP",
            geographyName: "Madhya Pradesh",
            geographyType: "state",
            lowerCourtStateCode: "MP",
          },
        ],
        sourceName: "HC NJDG High Court of Madhya Pradesh dashboard",
        sourceAttribution: "High Courts of India National Judicial Data Grid for High Court of Madhya Pradesh",
        homePage: {
          url: "https://njdg.ecourts.gov.in/hcnjdg_v2/?p=home&state_code=23~23",
          html: driftedHtml.replace("2~5", "23~23"),
        },
        benchOptions: [{ benchCode: "1", benchName: "Principal Bench" }],
      }),
    ).toThrow("Could not extract instituted in last month values from High Court HTML.");
  });

  it("records the current source-date gap explicitly when the static High Court page does not expose a date", () => {
    expect(extractHighCourtSourceSnapshotAt(HIMACHAL_HIGH_COURT_HTML)).toBeNull();
  });
});
