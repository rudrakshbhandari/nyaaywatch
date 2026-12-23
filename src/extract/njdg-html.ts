import { NjdgCaptureBundleSchema, type NjdgCaptureBundle } from "../domain/njdg-capture-schema.js";
import { freshnessDays, STALE_SNAPSHOT_THRESHOLD_DAYS } from "../lib/time.js";

export interface AgeBucketTotals {
  lessThanOneYear: number;
  oneToThreeYears: number;
  threeToFiveYears: number;
  fiveToTenYears: number;
  aboveTenYears: number;
}

export interface ExtractedNjdgMetrics {
  pendingCases: number;
  institutedLastMonth: number;
  disposedLastMonth: number;
  ageBuckets: AgeBucketTotals;
}

export interface ExtractedNjdgDistrict extends ExtractedNjdgMetrics {
  districtCode: string;
  districtName: string;
}

export interface ExtractedNjdgSnapshot {
  capturedAt: string;
  stateCode: string;
  stateName: string;
  expectedDistrictCount: number;
  sourceName: string;
  sourceAttribution: string;
  sourceSnapshotAt: string | null;
  state: ExtractedNjdgMetrics;
  districts: ExtractedNjdgDistrict[];
}

export function extractDistrictOptions(html: string): Array<{ districtCode: string; districtName: string }> {
  const selectHtml = captureRaw(html, /<select\b[^>]*\sid\s*=\s*(['"])dist_code1\1[^>]*>([\s\S]*?)<\/select\s*>/i, "district select", 2);
  const options = [...selectHtml.matchAll(/<option\b([^>]*)>([^<]*)<\/option\s*>/gi)];
  if (options.length !== (selectHtml.match(/<option\b/gi) ?? []).length) {
    throw new Error("Malformed NJDG district option.");
  }
  const districts: Array<{ districtCode: string; districtName: string }> = [];
  const codes = new Set<string>();
  for (const [, attributes, label] of options) {
    const districtCode = /(?:^|\s)value\s*=\s*(["'])(.*?)\1/i.exec(attributes)?.[2]?.trim();
    const districtName = label.trim();
    if (districtCode === "" && /^select district$/i.test(districtName)) continue;
    if (!districtCode || !districtName || codes.has(districtCode)) {
      throw new Error("Malformed or duplicate NJDG district option.");
    }
    codes.add(districtCode);
    districts.push({ districtCode, districtName });
  }
  if (districts.length === 0) throw new Error("NJDG district selector contains no districts.");
  return districts;
}

// District NJDG used to print "Last Reviewed and Updated on : DD-MM-YYYY".
// The live footer is now "Last Updated :<strong> DD-MM-YYYY</strong>". Match the
// label in tag-stripped text so either wording, and any inline markup, still parses.
const SOURCE_SNAPSHOT_DATE_PATTERN =
  /Last (?:Reviewed and )?Updated(?: on)?\s*:\s*(\d{2}-\d{2}-\d{4})/;

export function extractSourceSnapshotAt(html: string, capturedAt?: string): string | null {
  const rawDate = SOURCE_SNAPSHOT_DATE_PATTERN.exec(stripTags(html))?.[1];
  if (!rawDate) {
    throw new Error("Could not extract source snapshot date from NJDG HTML.");
  }
  const [, day, month, year] = /(\d{2})-(\d{2})-(\d{4})/.exec(rawDate) ?? [];
  if (!day || !month || !year) {
    throw new Error("Could not parse NJDG source snapshot date.");
  }

  const sourceSnapshotAt = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).toISOString();
  if (
    capturedAt &&
    freshnessDays(sourceSnapshotAt, new Date(capturedAt)) > STALE_SNAPSHOT_THRESHOLD_DAYS
  ) {
    return null;
  }

  return sourceSnapshotAt;
}

export function extractCaptureBundle(bundle: NjdgCaptureBundle): ExtractedNjdgSnapshot {
  const parsedBundle = NjdgCaptureBundleSchema.parse(bundle);
  return {
    capturedAt: parsedBundle.capturedAt,
    stateCode: parsedBundle.stateCode,
    stateName: parsedBundle.stateName,
    expectedDistrictCount: parsedBundle.expectedDistrictCount,
    sourceName: parsedBundle.sourceName,
    sourceAttribution: parsedBundle.sourceAttribution,
    sourceSnapshotAt: extractSourceSnapshotAt(parsedBundle.statePage.html, parsedBundle.capturedAt),
    state: extractPageMetrics(parsedBundle.statePage.html),
    districts: parsedBundle.districtPages.map((page) => ({
      districtCode: page.districtCode,
      districtName: page.districtName,
      ...extractPageMetrics(page.html),
    })),
  };
}

function extractPageMetrics(html: string): ExtractedNjdgMetrics {
  return {
    pendingCases: parseIndianNumber(capture(html, /<h4 class="card-title mb-0 d-inline">Total Cases<\/h4><span[^>]*>([^<]+)/, "total cases")),
    institutedLastMonth: parseIndianNumber(capture(html, /fetchStateData\('ins',1\)[\s\S]*?>([\d,]+)</, "instituted in last month")),
    disposedLastMonth: parseIndianNumber(capture(html, /fetchStateData\('disp',1\)[\s\S]*?>([\d,]+)</, "disposed in last month")),
    ageBuckets: {
      lessThanOneYear: parseIndianNumber(capture(html, /fetchYearData\('tot0_1',1\)[\s\S]*?>([\d,]+(?:\s*\(\d+%\))?)</, "age bucket <1y")),
      oneToThreeYears: parseIndianNumber(capture(html, /fetchYearData\('tot1_3',1\)[\s\S]*?>([\d,]+(?:\s*\(\d+%\))?)</, "age bucket 1-3y")),
      threeToFiveYears: parseIndianNumber(capture(html, /fetchYearData\('tot3_5',1\)[\s\S]*?>([\d,]+(?:\s*\(\d+%\))?)</, "age bucket 3-5y")),
      fiveToTenYears: parseIndianNumber(capture(html, /fetchYearData\('tot5_10',1\)[\s\S]*?>([\d,]+(?:\s*\(\d+%\))?)</, "age bucket 5-10y")),
      aboveTenYears: parseIndianNumber(capture(html, /fetchYearData\('above_10',1\)[\s\S]*?>([\d,]+(?:\s*\(\d+%\))?)</, "age bucket >10y")),
    },
  };
}

function capture(html: string, pattern: RegExp, label: string): string {
  return stripTags(captureRaw(html, pattern, label)).trim();
}

function captureRaw(html: string, pattern: RegExp, label: string, group = 1): string {
  const match = pattern.exec(html);
  const value = match?.[group];
  if (!value) {
    throw new Error(`Could not extract ${label} from NJDG HTML.`);
  }
  return value;
}

function parseIndianNumber(value: string): number {
  const digits = value.match(/[\d,]+/)?.[0];
  if (!digits) {
    throw new Error(`Could not parse numeric value from "${value}".`);
  }

  return Number(digits.replaceAll(",", ""));
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}
