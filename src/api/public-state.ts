import {
  getLowerCourtAggregateAdjective,
  getLowerCourtGeographyTypeLabel,
  type NjdgStateProfile,
} from "../geographies.js";

export interface PublicStateRoutes {
  home: string;
  districts: string;
  district: (districtId: string) => string;
  compare: (leftDistrictId: string, rightDistrictId: string) => string;
  movers: string;
  data: string;
  stateEvidencePack: string;
  districtsCsv: string;
  districtCsv: (districtId: string) => string;
  districtEvidencePack: (districtId: string) => string;
  methodology: string;
  api: string;
  statsApi: string;
  districtsApi: string;
  trendsApi: string;
  archiveApi: string;
}

export interface PublicStateLink {
  label: string;
  href: string;
  active: boolean;
}

export interface PublicLowerCourtCopy {
  geographyLabel: string;
  geographyLabelLower: string;
  aggregateAdjective: string;
  aggregateAdjectiveTitle: string;
}

export interface PublicPageContext {
  profile: NjdgStateProfile;
  routes: PublicStateRoutes;
  navLinks: Array<{
    id: "districts" | "data" | "methodology" | "api";
    href: string;
    label: string;
  }>;
  stateLinks: PublicStateLink[];
  brandTag: string;
  lowerCourtCopy: PublicLowerCourtCopy;
  publicScopeDescription: string;
}

const DEFAULT_PUBLIC_STATE_CODE = "HP";

export function buildPublicPageContext(
  currentProfile: NjdgStateProfile,
  availableProfiles: NjdgStateProfile[],
  scope: "national" | "state" = "state",
): PublicPageContext {
  const routes = buildPublicStateRoutes(currentProfile, scope);
  const visibleProfiles = sortPublicStateProfiles(availableProfiles.length > 0 ? availableProfiles : [currentProfile]);
  const lowerCourtCopy = buildPublicLowerCourtCopy(currentProfile);

  return {
    profile: currentProfile,
    routes,
    navLinks: [
      { id: "districts", href: routes.districts, label: "Districts" },
      { id: "data", href: routes.data, label: "Data" },
      { id: "methodology", href: routes.methodology, label: "Method" },
      { id: "api", href: routes.api, label: "API" },
    ],
    stateLinks: visibleProfiles.map((profile) => ({
      label: profile.stateName,
      href: buildPublicStateRoutes(profile).home,
      active: profile.stateCode === currentProfile.stateCode,
    })),
    brandTag: `Court transparency, ${currentProfile.stateName}`,
    lowerCourtCopy,
    publicScopeDescription: buildPublicScopeDescription(currentProfile, visibleProfiles),
  };
}

function sortPublicStateProfiles(profiles: NjdgStateProfile[]) {
  return [...profiles].sort((left, right) => left.stateName.localeCompare(right.stateName, "en"));
}

export function buildPublicStateRoutes(profile: NjdgStateProfile, scope: "national" | "state" = "state"): PublicStateRoutes {
  const htmlBase = isDefaultPublicState(profile) ? "" : `/states/${profile.stateSlug}`;
  const home = isDefaultPublicState(profile) ? "/states/himachal" : `/states/${profile.stateSlug}`;
  const apiBase = isDefaultPublicState(profile)
    ? {
        stats: "/v1/stats/himachal",
        districts: "/v1/districts",
        trends: "/v1/trends",
        archive: "/v1/archive",
      }
    : {
        stats: `/v1/states/${profile.stateSlug}/stats`,
        districts: `/v1/states/${profile.stateSlug}/districts`,
        trends: `/v1/states/${profile.stateSlug}/trends`,
        archive: `/v1/states/${profile.stateSlug}/archive`,
      };

  return {
    home,
    districts: `${htmlBase}/districts`,
    district: (districtId) => `${htmlBase}/districts/${districtId}`,
    compare: (leftDistrictId, rightDistrictId) =>
      `${htmlBase}/compare/${leftDistrictId}-vs-${rightDistrictId}`,
    movers: `${htmlBase}/movers`,
    data: `${htmlBase}/data`,
    stateEvidencePack: `${htmlBase}/data/evidence/state.json`,
    districtsCsv: `${htmlBase}/data/districts.csv`,
    districtCsv: (districtId) =>
      `${htmlBase}/data/districts/${districtId}.csv`,
    districtEvidencePack: (districtId) =>
      `${htmlBase}/data/evidence/districts/${districtId}.json`,
    methodology: `${htmlBase}/methodology`,
    api: htmlBase ? `${htmlBase}/api` : scope === "national" ? "/api" : "/states/himachal/api",
    statsApi: apiBase.stats,
    districtsApi: apiBase.districts,
    trendsApi: apiBase.trends,
    archiveApi: apiBase.archive,
  };
}

function isDefaultPublicState(profile: NjdgStateProfile) {
  return profile.stateCode === DEFAULT_PUBLIC_STATE_CODE;
}

function buildPublicScopeDescription(
  currentProfile: NjdgStateProfile,
  visibleProfiles: NjdgStateProfile[],
): string {
  const geographyLabel = getLowerCourtGeographyTypeLabel(currentProfile);
  const otherGeographyCount = Math.max(visibleProfiles.length - 1, 0);
  const otherGeographyPages = `${otherGeographyCount} other approved lower-court page${otherGeographyCount === 1 ? "" : "s"}`;

  if (isDefaultPublicState(currentProfile)) {
    if (otherGeographyCount === 0) {
      return "This state page covers Himachal Pradesh. The national homepage lives at /, and the legacy district, data, and methodology shortcuts remain unscoped while this page's API link stays state-scoped.";
    }

    return `This state page covers Himachal Pradesh. The national homepage lives at /, and the switcher links ${otherGeographyPages}.`;
  }

  if (otherGeographyCount === 0) {
    return `This ${geographyLabel} page covers ${currentProfile.stateName}. The national homepage lives at /.`;
  }

  return `This ${geographyLabel} page covers ${currentProfile.stateName}. The national homepage lives at /, and the switcher links ${otherGeographyPages}.`;
}

function buildPublicLowerCourtCopy(profile: NjdgStateProfile): PublicLowerCourtCopy {
  const aggregateAdjective = getLowerCourtAggregateAdjective(profile);
  return {
    geographyLabel: getLowerCourtGeographyTypeLabel(profile),
    geographyLabelLower: getLowerCourtGeographyTypeLabel(profile).toLowerCase(),
    aggregateAdjective,
    aggregateAdjectiveTitle: aggregateAdjective.charAt(0).toUpperCase() + aggregateAdjective.slice(1),
  };
}
