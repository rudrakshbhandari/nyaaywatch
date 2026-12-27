import { afterEach, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../src/config/env.js";
import { getHighCourtProfile } from "../src/high-courts.js";
import { PublicCacheInvalidationService } from "../src/services/public-cache-invalidation.js";

describe("PublicCacheInvalidationService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setup({ configured = true } = {}) {
    const fetchMock = vi.spyOn(global, "fetch").mockImplementation(async (input) => {
      const result = String(input).includes("/zones?name=") ? [{ id: "zone_123" }] : { id: "purge_123" };
      return Response.json({ success: true, result });
    });

    const service = new PublicCacheInvalidationService(
      loadConfig({
        NODE_ENV: "test",
        PORT: "3000",
        DATABASE_URL: "postgres://postgres:postgres@localhost:5432/nyaaywatch",
        AZURE_STORAGE_ACCOUNT_URL: "https://nyaaywatchtest.blob.core.windows.net",
        AZURE_STORAGE_CONTAINER: "artifacts",
        DEPLOY_ENV: "dev",
        OPERATOR_API_TOKEN: "operator-test-token",
        STATE_CODE: "HP",
        CANONICAL_HOST: "nyaaywatch.in",
        LEGACY_HOSTS: "nyaaywatch.com,www.nyaaywatch.com",
        CLOUDFLARE_API_TOKEN: configured ? "cf-test-token" : undefined,
      }),
    );

    return { fetchMock, service };
  }

  it("purges the public data URLs for a published public state", async () => {
    const { fetchMock, service } = setup();

    await service.invalidatePublishedData("PB", ["ludhiana", "amritsar"]);

    const zoneLookupCall = fetchMock.mock.calls[0];
    const purgeCall = fetchMock.mock.calls[1];

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(zoneLookupCall?.[0])).toContain("/zones?name=nyaaywatch.in");
    expect(String(purgeCall?.[0])).toContain("/zones/zone_123/purge_cache");
    expect(purgeCall?.[1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({
        Authorization: "Bearer cf-test-token",
      }),
    });
    expect(JSON.parse(String(purgeCall?.[1]?.body))).toEqual({
      files: [
        "https://nyaaywatch.in/states/punjab/data",
        "https://nyaaywatch.in/states/punjab/data/districts.csv",
        "https://nyaaywatch.in/states/punjab/data/evidence/state.json",
        "https://nyaaywatch.in/states/punjab/data/districts/ludhiana.csv",
        "https://nyaaywatch.in/states/punjab/data/evidence/districts/ludhiana.json",
        "https://nyaaywatch.in/states/punjab/data/districts/amritsar.csv",
        "https://nyaaywatch.in/states/punjab/data/evidence/districts/amritsar.json",
      ],
    });
  });

  it("splits large public state purges into Cloudflare-sized batches", async () => {
    const { fetchMock, service } = setup();

    const districtIds = Array.from({ length: 51 }, (_, index) => `district-${index + 1}`);
    await service.invalidatePublishedData("MP", districtIds);

    const purgeBodies = fetchMock.mock.calls.slice(1).map((call) => JSON.parse(String(call[1]?.body)) as { files: string[] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(purgeBodies).toHaveLength(2);
    expect(purgeBodies[0]?.files).toHaveLength(100);
    expect(purgeBodies[1]?.files).toHaveLength(5);
  });

  it("purges the public High Court route family", async () => {
    const { fetchMock, service } = setup();

    await service.invalidateHighCourtRoutes(getHighCourtProfile("UPHC"));

    const purgeCall = fetchMock.mock.calls[1];
    expect(JSON.parse(String(purgeCall?.[1]?.body))).toEqual({
      files: [
        "https://nyaaywatch.in/high-courts",
        "https://nyaaywatch.in/high-courts/uttar-pradesh",
        "https://nyaaywatch.in/high-courts/uttar-pradesh/data",
        "https://nyaaywatch.in/high-courts/uttar-pradesh/methodology",
        "https://nyaaywatch.in/high-courts/uttar-pradesh/api",
        "https://nyaaywatch.in/v1/high-courts/uttar-pradesh/stats",
        "https://nyaaywatch.in/v1/high-courts/uttar-pradesh/trends",
      ],
    });
  });

  it("purges the public Supreme Court route family", async () => {
    const { fetchMock, service } = setup();

    await service.invalidateSupremeCourtRoutes();

    const purgeCall = fetchMock.mock.calls[1];
    expect(JSON.parse(String(purgeCall?.[1]?.body))).toEqual({
      files: [
        "https://nyaaywatch.in/supreme-court",
        "https://nyaaywatch.in/supreme-court/data",
        "https://nyaaywatch.in/supreme-court/methodology",
        "https://nyaaywatch.in/supreme-court/api",
        "https://nyaaywatch.in/v1/supreme-court/stats",
        "https://nyaaywatch.in/v1/supreme-court/trends",
      ],
    });
  });

  it("skips invalidation when Cloudflare is not configured", async () => {
    const { fetchMock, service } = setup({ configured: false });

    await service.invalidatePublishedData("HP", ["kangra"]);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries a transient Cloudflare zone lookup failure before purging", async () => {
    const { fetchMock, service } = setup();
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: false, errors: [{ message: "An unknown API error occurred." }] }),
    );

    await service.invalidateSupremeCourtRoutes();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/zones?name=nyaaywatch.in");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("/zones?name=nyaaywatch.in");
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("/zones/zone_123/purge_cache");
  });
});
