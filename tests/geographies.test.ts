import { describe, expect, it } from "vitest";

import {
  getPublicStateProfileBySlug,
  getStateProfile,
  getStateProfileByCode,
  getStateProfileByCodeOrSlug,
  listInternalFetchStateProfiles,
  listPublicStateProfiles,
  listStateProfiles,
} from "../src/geographies.js";

describe("state profiles", () => {
  const unionTerritories = [
    ["AN", "Andaman and Nicobar Islands", "andaman-and-nicobar-islands", "35~28"],
    ["CHD", "Chandigarh", "chandigarh", "4~27"],
    ["DL", "Delhi", "delhi", "7~26"],
    ["JK", "Jammu and Kashmir", "jammu-and-kashmir", "1~12"],
    ["LA", "Ladakh", "ladakh", "37~33"],
    ["LD", "Lakshadweep", "lakshadweep", "31~37"],
    ["PY", "Puducherry", "puducherry", "34~35"],
    ["DNHDD", "Dadra and Nagar Haveli and Daman and Diu", "dadra-and-nagar-haveli-and-daman-and-diu", "38~38"],
  ] as const;
  const profiles = [
    ["HP", "Himachal Pradesh", "himachal-pradesh", "2~5"],
    ["PB", "Punjab", "punjab", "3~22"],
    ["HR", "Haryana", "haryana", "6~14"],
    ["TN", "Tamil Nadu", "tamil-nadu", "33~10"],
    ["AS", "Assam", "assam", "18~6"],
    ["TS", "Telangana", "telangana", "36~29"],
    ["AP", "Andhra Pradesh", "andhra-pradesh", "28~2"],
    ["AR", "Arunachal Pradesh", "arunachal-pradesh", "12~36"],
    ["MN", "Manipur", "manipur", "14~25"],
    ["KL", "Kerala", "kerala", "32~4"],
    ["ML", "Meghalaya", "meghalaya", "17~21"],
    ["KA", "Karnataka", "karnataka", "29~3"],
    ["TR", "Tripura", "tripura", "16~20"],
    ["NL", "Nagaland", "nagaland", "13~34"],
    ["UK", "Uttarakhand", "uttarakhand", "5~15"],
    ["RJ", "Rajasthan", "rajasthan", "8~9"],
    ["UP", "Uttar Pradesh", "uttar-pradesh", "9~13"],
    ["MP", "Madhya Pradesh", "madhya-pradesh", "23~23"],
    ["MH", "Maharashtra", "maharashtra", "27~1"],
    ["BR", "Bihar", "bihar", "10~8"],
    ["GJ", "Gujarat", "gujarat", "24~17"],
    ["OD", "Odisha", "odisha", "21~11"],
    ["WB", "West Bengal", "west-bengal", "19~16"],
    ["JH", "Jharkhand", "jharkhand", "20~7"],
    ["CG", "Chhattisgarh", "chhattisgarh", "22~18"],
    ["GA", "Goa", "goa", "30~30"],
    ["SK", "Sikkim", "sikkim", "11~24"],
    ["MZ", "Mizoram", "mizoram", "15~19"],
    ...unionTerritories,
  ] as const;

  it.each(profiles)("resolves %s by code and slug", (stateCode, stateName, stateSlug, njdgStateValue) => {
    expect(getStateProfile(stateCode)).toMatchObject({
      stateCode,
      stateName,
      stateSlug,
      njdgStateValue,
      publicAlpha: true,
    });
    expect(getStateProfileByCode(stateCode.toLowerCase())?.stateName).toBe(stateName);
    expect(getStateProfileByCodeOrSlug(stateSlug)?.stateCode).toBe(stateCode);
    expect(getPublicStateProfileBySlug(stateSlug)?.stateCode).toBe(stateCode);
  });

  it("keeps public and internal fetch profiles in registry order", () => {
    const expectedCodes = profiles.map(([code]) => code);
    expect(listStateProfiles().map((profile) => profile.stateCode)).toEqual(expectedCodes);
    expect(listPublicStateProfiles().map((profile) => profile.stateCode)).toEqual(expectedCodes);
    expect(listInternalFetchStateProfiles().map((profile) => profile.stateCode)).toEqual(expectedCodes);
  });

  it("identifies each Union Territory and explicitly enables internal fetches", () => {
    for (const [code] of unionTerritories) {
      expect(getStateProfile(code)).toMatchObject({
        geographyType: "union_territory",
        internalFetchEnabled: true,
      });
    }
    const publicTerritories = listPublicStateProfiles().filter((profile) => profile.geographyType === "union_territory");
    expect(publicTerritories.map((profile) => profile.stateCode)).toEqual(unionTerritories.map(([code]) => code));
  });
});
