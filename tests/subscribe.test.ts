import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NewsletterService } from "../src/services/newsletter-service.js";
import { createTestApp, createTestContext, insertHistoricalPublishedSnapshot, seedTestSnapshot } from "./helpers.js";

const beginSend = vi.fn(async () => ({ pollUntilDone: async () => ({ status: "Succeeded" }) }));
vi.mock("@azure/communication-email", () => ({
  EmailClient: class {
    beginSend = beginSend;
  },
}));

const mailConfig = {
  AZURE_COMMUNICATION_CONNECTION_STRING: "endpoint=https://example.communication.azure.com/;accesskey=test",
  AZURE_EMAIL_SENDER: "news@nyaaywatch.in",
};

describe("Subscribe and RSS routes", () => {
  const pools: Array<{ end: () => Promise<void> }> = [];

  afterEach(async () => {
    while (pools.length > 0) {
      await pools.pop()?.end();
    }
  });

  async function createSubscriptionApp() {
    const context = await createTestContext();
    pools.push(context.pool);
    await seedTestSnapshot(context.service);
    const app = createTestApp(
      { ...context.config, ...mailConfig },
      context.service,
      context.publicServices,
      context.highCourtServices,
      context.supremeCourtService,
      context.pool,
    );
    return { app, context };
  }

  it("GET /subscribe renders the subscription form", async () => {
    const { app } = await createSubscriptionApp();

    const res = await request(app).get("/subscribe");
    expect(res.status).toBe(200);
    expect(res.text).toContain("Get snapshot digests by email");
    expect(res.text).toContain('action="/subscribe"');
    expect(res.text).toContain('type="email"');
  });

  it("POST /subscribe with a valid email shows pending-confirmation page", async () => {
    const { app } = await createSubscriptionApp();

    const res = await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "test@example.com", scope: "HP" });

    expect(res.status).toBe(200);
    expect(res.text).toContain("Confirmation sent");
    expect(res.text).toContain("test@example.com");
  });

  it("returns 503 instead of claiming delivery when email is disabled or fails", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    const args = [context.service, context.publicServices, context.highCourtServices, context.supremeCourtService, context.pool] as const;
    const input = { email: "disabled@example.com", scope: "HP" };
    const disabled = await request(createTestApp(context.config, ...args)).post("/subscribe").type("form").send(input);
    expect(disabled.status).toBe(503);
    expect(disabled.text).not.toContain("Confirmation sent");
    expect((await context.pool.query("SELECT * FROM newsletter_subscriptions")).rows).toHaveLength(0);

    beginSend.mockRejectedValueOnce(new Error("provider failed"));
    const app = createTestApp({ ...context.config, ...mailConfig }, ...args);
    const failed = await request(app).post("/subscribe").type("form").send(input);
    expect(failed.status).toBe(503);
    expect(failed.text).toContain("send the confirmation link");
    expect(failed.text).not.toContain("Confirmation sent");
    await request(app).post("/subscribe").type("form").send(input).expect(200);
  });

  it("rejects invalid, used and expired links and renews only expired pending tokens", async () => {
    const { app, context } = await createSubscriptionApp();
    await seedTestSnapshot(context.publicServices.PB!);
    const service = new NewsletterService(context.pool, mailConfig);
    const email = "renew@example.com";
    const { token } = await service.subscribe(email, "PB");
    await context.pool.query("UPDATE newsletter_subscriptions SET token_issued_at = NOW() - INTERVAL '167 hours'");
    const issued = await context.pool.query("SELECT token_issued_at FROM newsletter_subscriptions");
    expect((await service.subscribe(email, "PB")).token).toBe(token);
    expect((await context.pool.query("SELECT token_issued_at FROM newsletter_subscriptions")).rows).toEqual(issued.rows);
    await context.pool.query("UPDATE newsletter_subscriptions SET token_issued_at = NOW() - INTERVAL '168 hours'");
    for (const badToken of ["unknown", token]) {
      const invalid = await request(app).post(`/subscribe/confirm/${badToken}`);
      expect(invalid.status).toBe(400);
      expect(invalid.text).toContain("invalid, expired or already used");
      expect(invalid.text).not.toContain("already subscribed");
      expect(invalid.text).toContain('href="/#lower-court-pages"');
      expect(invalid.text).not.toContain(token);
    }
    expect(await service.getConfirmedSubscribers("PB")).toEqual([]);
    const home = await request(app).get("/").expect(200);
    expect(home.text).toContain('id="lower-court-pages"');
    expect(home.text).toContain('href="/states/punjab"');
    const state = await request(app).get("/states/punjab").expect(200);
    expect(state.text).toContain('href="/subscribe?state=punjab"');
    const form = await request(app).get("/subscribe?state=punjab").expect(200);
    expect(form.text).toContain('type="hidden" name="scope" value="punjab"');
    await request(app).post("/subscribe").type("form").send({ email, scope: "punjab" }).expect(200);
    const { rows } = await context.pool.query("SELECT scope, token FROM newsletter_subscriptions");
    expect(rows.map((row) => row.scope)).toEqual(["PB"]);
    const next = rows[0];
    expect(next.token).not.toBe(token);
    expect(await service.confirm(token)).toBe(false);
    await request(app).post(`/subscribe/confirm/${next.token}`).expect(200);
    await request(app).post(`/subscribe/confirm/${next.token}`).expect(400);
    await context.pool.query("UPDATE newsletter_subscriptions SET token_issued_at = NOW() - INTERVAL '170 hours'");
    expect(await service.subscribe(email, "PB")).toEqual({ token: next.token, alreadyConfirmed: true });
    expect(await service.unsubscribe(next.token)).toBe(true);
  });

  it("POST /subscribe with an invalid email shows an inline error", async () => {
    const { app } = await createSubscriptionApp();

    const res = await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "not-an-email", scope: "HP" });

    expect(res.status).toBe(400);
    expect(res.text).toContain("valid email");
  });

  it("POST /subscribe with an empty email shows an inline error", async () => {
    const { app } = await createSubscriptionApp();

    const res = await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "", scope: "HP" });

    expect(res.status).toBe(400);
    expect(res.text).toContain("valid email");
  });

  it("POST /subscribe twice with the same email returns already-confirmed page", async () => {
    const { app, context } = await createSubscriptionApp();

    const first = await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "dup@example.com", scope: "HP" });
    expect(first.status).toBe(200);

    await context.pool.query(
      `UPDATE newsletter_subscriptions SET confirmed = TRUE, confirmed_at = NOW() WHERE email = $1`,
      ["dup@example.com"],
    );

    const second = await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "dup@example.com", scope: "HP" });
    expect(second.status).toBe(200);
    expect(second.text).toContain("already subscribed");
  });

  it("keeps newsletter tokens private on redirects, parser errors and frozen writes", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    const app = createTestApp({ ...context.config, MIGRATION_WRITE_FREEZE: true }, context.service);
    const confirm = "/subscribe/confirm/example";
    await request(app).get(confirm).set("Host", "nyaaywatch.com").expect(301)
      .expect("Cache-Control", "no-store").expect("Referrer-Policy", "no-referrer");
    await request(app).post(confirm).type("json").send("{").expect(400)
      .expect("Cache-Control", "no-store").expect("Referrer-Policy", "no-referrer");
    await request(app).post("/unsubscribe/example").expect(503, { error: "Writes are temporarily paused for migration." })
      .expect("Cache-Control", "no-store").expect("Referrer-Policy", "no-referrer");
  });

  it.each(["/subscribe/confirm/unavailable", "/unsubscribe/unavailable"])(
    "keeps token responses private even without a newsletter service at %s", async (path) => {
      const context = await createTestContext();
      pools.push(context.pool);
      const app = createTestApp(context.config, context.service);
      await request(app).post(path).expect(503).expect("Cache-Control", "no-store").expect("Referrer-Policy", "no-referrer");
    },
  );

  it("GET and HEAD confirmation are safe; POST confirms a pending subscription", async () => {
    const { app, context } = await createSubscriptionApp();

    await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "confirm@example.com", scope: "HP" });

    const row = await context.pool.query<{ token: string }>(
      `SELECT token FROM newsletter_subscriptions WHERE email = $1`,
      ["confirm@example.com"],
    );
    const token = row.rows[0]!.token;

    const path = `/subscribe/confirm/${token}`;
    const page = await request(app).get(path);
    expect(page.text).toContain('method="post"');
    expect(page.headers["cache-control"]).toBe("no-store");
    expect((await request(app).head(path)).status).toBe(200);
    expect((await context.pool.query("SELECT confirmed FROM newsletter_subscriptions WHERE token = $1", [token])).rows[0]!.confirmed).toBe(false);

    const confirmRes = await request(app).post(path);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.headers["cache-control"]).toBe("no-store");
    expect(confirmRes.headers["referrer-policy"]).toBe("no-referrer");
    expect(confirmRes.text).toContain("Subscription confirmed");

    const check = await context.pool.query<{ confirmed: boolean }>(
      `SELECT confirmed FROM newsletter_subscriptions WHERE email = $1`,
      ["confirm@example.com"],
    );
    expect(check.rows[0]!.confirmed).toBe(true);
  });

  it("GET and HEAD unsubscribe are safe; POST unsubscribes", async () => {
    const { app, context } = await createSubscriptionApp();

    await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "unsub@example.com", scope: "HP" });

    const row = await context.pool.query<{ token: string }>(
      `SELECT token FROM newsletter_subscriptions WHERE email = $1`,
      ["unsub@example.com"],
    );
    const token = row.rows[0]!.token;

    await request(app).post(`/subscribe/confirm/${token}`).expect(200);
    const path = `/unsubscribe/${token}`;
    expect((await request(app).get(path)).text).toContain('method="post"');
    expect((await request(app).head(path)).status).toBe(200);
    expect((await context.pool.query("SELECT unsubscribed_at FROM newsletter_subscriptions WHERE token = $1", [token])).rows[0]!.unsubscribed_at).toBeNull();

    const unsubRes = await request(app).post(path);
    expect(unsubRes.status).toBe(200);
    expect(unsubRes.headers["cache-control"]).toBe("no-store");
    expect(unsubRes.headers["referrer-policy"]).toBe("no-referrer");
    expect(unsubRes.text).toContain("removed");

    const check = await context.pool.query<{ unsubscribed_at: string | null }>(
      `SELECT unsubscribed_at FROM newsletter_subscriptions WHERE email = $1`,
      ["unsub@example.com"],
    );
    expect(check.rows[0]!.unsubscribed_at).not.toBeNull();
  });

  it("requires a new confirmation before reactivating an unsubscribed email", async () => {
    const { app, context } = await createSubscriptionApp();

    await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "resub@example.com", scope: "HP" });

    await context.pool.query(
      `UPDATE newsletter_subscriptions
       SET confirmed = TRUE, confirmed_at = NOW()
       WHERE email = $1`,
      ["resub@example.com"],
    );

    const existing = await context.pool.query<{ token: string }>(
      `SELECT token FROM newsletter_subscriptions WHERE email = $1`,
      ["resub@example.com"],
    );
    const oldToken = existing.rows[0]!.token;

    await request(app).post(`/unsubscribe/${oldToken}`);

    const resubscribe = await request(app)
      .post("/subscribe")
      .type("form")
      .send({ email: "resub@example.com", scope: "HP" });

    expect(resubscribe.status).toBe(200);
    expect(resubscribe.text).toContain("Confirmation sent");

    const check = await context.pool.query<{ token: string; confirmed: boolean; unsubscribed_at: string | null }>(
      `SELECT token, confirmed, unsubscribed_at FROM newsletter_subscriptions WHERE email = $1`,
      ["resub@example.com"],
    );
    expect(check.rows[0]!.token).not.toBe(oldToken);
    expect(check.rows[0]!.confirmed).toBe(false);
    expect(check.rows[0]!.unsubscribed_at).toBeNull();
  });

  it("redacts newsletter tokens from structured request logs", async () => {
    const { app, context } = await createSubscriptionApp();
    const infoSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    try {
      await request(app)
        .post("/subscribe")
        .type("form")
        .send({ email: "redacted@example.com", scope: "HP" });

      const row = await context.pool.query<{ token: string }>(
        `SELECT token FROM newsletter_subscriptions WHERE email = $1`,
        ["redacted@example.com"],
      );
      const token = row.rows[0]!.token;

      await request(app).get(`/subscribe/confirm/${token}`);
      await request(app).get(`/unsubscribe/${token}`);

      const messages = infoSpy.mock.calls.map((call) => String(call[0]));
      expect(messages.join("\n")).not.toContain(token);
      expect(messages.some((message) => message.includes("/subscribe/confirm/[redacted]"))).toBe(true);
      expect(messages.some((message) => message.includes("/unsubscribe/[redacted]"))).toBe(true);
    } finally {
      infoSpy.mockRestore();
    }
  });

  it("GET /states/himachal-pradesh/feed.xml returns valid RSS 2.0", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    await seedTestSnapshot(context.service);
    const app = createTestApp(
      context.config,
      context.service,
      context.publicServices,
      context.highCourtServices,
      context.supremeCourtService,
      context.pool,
    );

    const res = await request(app).get("/states/himachal-pradesh/feed.xml");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/rss\+xml/);
    expect(res.text).toContain('<?xml version="1.0"');
    expect(res.text).toContain('<rss version="2.0"');
    expect(res.text).toContain("NyaayWatch — Himachal Pradesh");
    expect(res.text).toContain("<item>");
  });

  it("reports each publication's own headline figures in the RSS feed", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    await insertHistoricalPublishedSnapshot(context.pool, {
      runId: "rss-older-run",
      snapshotId: "rss-older-snapshot",
      publicationId: "rss-older-publication",
      sourceSnapshotAt: "2026-04-01T00:00:00.000Z",
      publishedAt: "2026-04-01T00:00:00.000Z",
      pendingCases: 12345,
      flaggedDistricts: 2,
    });
    await insertHistoricalPublishedSnapshot(context.pool, {
      runId: "rss-newer-run",
      snapshotId: "rss-newer-snapshot",
      publicationId: "rss-newer-publication",
      sourceSnapshotAt: "2026-04-02T00:00:00.000Z",
      publishedAt: "2026-04-02T00:00:00.000Z",
      pendingCases: 67890,
      flaggedDistricts: 3,
    });
    const app = createTestApp(
      context.config,
      context.service,
      context.publicServices,
      context.highCourtServices,
      context.supremeCourtService,
      context.pool,
    );

    await context.pool.query("UPDATE publication_history SET created_at = '2026-04-03T10:00:00Z' WHERE id = 'rss-older-publication'");
    const res = await request(app).get("/states/himachal-pradesh/feed.xml");
    expect(res.status).toBe(200);
    const items = res.text.match(/<item>[\s\S]*?<\/item>/g) ?? [];
    expect(items).toHaveLength(2);
    const oldItem = items.find((item) => item.includes("publication-rss-older-publication"));
    const newItem = items.find((item) => item.includes("publication-rss-newer-publication"));
    expect(oldItem).toContain("snapshot published 2026-04-03");
    expect(oldItem).toContain("Cases waiting: 12,345");
    expect(oldItem).toContain("Flagged districts: 2");
    expect(oldItem).not.toContain("67,890");
    expect(newItem).toContain("Cases waiting: 67,890");
    expect(newItem).toContain("Flagged districts: 3");
    expect(oldItem).not.toContain("Typical wait");
    expect(oldItem).not.toContain("Cleared per 100 filed");
  });

  it("GET /states/unknown-state/feed.xml returns 404", async () => {
    const context = await createTestContext();
    pools.push(context.pool);
    const app = createTestApp(
      context.config,
      context.service,
      context.publicServices,
      context.highCourtServices,
      context.supremeCourtService,
      context.pool,
    );

    const res = await request(app).get("/states/nonexistent-state/feed.xml");
    expect(res.status).toBe(404);
  });
});
