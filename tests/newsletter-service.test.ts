import { readFileSync } from "node:fs";
import { newDb } from "pg-mem";
import { describe, expect, it, vi } from "vitest";

const beginSend = vi.fn();

vi.mock("@azure/communication-email", () => ({
  EmailClient: class {
    beginSend = beginSend;
  },
}));

import { createTestContext, seedTestSnapshot } from "./helpers.js";
import { NewsletterService } from "../src/services/newsletter-service.js";

const pool = { query: vi.fn() } as never;

it("migrates pending links without resetting their age", () => {
  const db = newDb();
  const migration = (name: string) => readFileSync(new URL(`../src/db/migrations/${name}.sql`, import.meta.url), "utf8");
  db.public.none(migration("003_newsletter"));
  db.public.none(`INSERT INTO newsletter_subscriptions (id, email, token, created_at)
    VALUES ('pending', 'old@example.com', 'old-token', '2025-04-01T10:00:00Z')`);
  db.public.none(migration("004_newsletter_confirmation"));
  expect(db.public.one("SELECT token, token_issued_at FROM newsletter_subscriptions")).toEqual({
    token: "old-token",
    token_issued_at: new Date("2025-04-01T10:00:00Z"),
  });
});

describe("NewsletterService Azure email provider", () => {
  it("skips confirmation delivery when Azure email is incomplete", async () => {
    const service = new NewsletterService(pool, {
      AZURE_COMMUNICATION_CONNECTION_STRING: undefined,
      AZURE_EMAIL_SENDER: undefined,
    });

    await expect(service.sendConfirmationEmail("reader@example.com", "token", "https://nyaaywatch.in")).resolves.toBeUndefined();
    expect(beginSend).not.toHaveBeenCalled();
  });

  it("sends a confirmation through Azure and waits for completion", async () => {
    const pollUntilDone = vi.fn().mockResolvedValue({ status: "Succeeded" });
    beginSend.mockResolvedValueOnce({ pollUntilDone });
    const service = new NewsletterService(pool, {
      AZURE_COMMUNICATION_CONNECTION_STRING: "endpoint=https://example.communication.azure.com/;accesskey=test",
      AZURE_EMAIL_SENDER: "news@nyaaywatch.in",
    });

    await service.sendConfirmationEmail("reader@example.com", "token", "https://nyaaywatch.in");

    expect(beginSend).toHaveBeenCalledWith(expect.objectContaining({
      senderAddress: "news@nyaaywatch.in",
      recipients: { to: [{ address: "reader@example.com" }] },
    }));
    expect(pollUntilDone).toHaveBeenCalledOnce();
  });

  it("uses the publication date and separates the source and unsubscribe link", async () => {
    const context = await createTestContext();
    try {
      const service = new NewsletterService(context.pool, {
        AZURE_COMMUNICATION_CONNECTION_STRING: "endpoint=https://example.communication.azure.com/;accesskey=test",
        AZURE_EMAIL_SENDER: "news@nyaaywatch.in",
      });
      const { token } = await service.subscribe("reader@example.com", "HP");
      await service.confirm(token);
      const { snapshot } = await seedTestSnapshot(context.service);
      const payload = snapshot.payload;
      payload.snapshot.publishedAt = "2026-05-01T12:00:00.000Z";
      beginSend.mockResolvedValueOnce({ pollUntilDone: async () => ({ status: "Succeeded" }) });
      expect(await service.sendDigest(payload, "https://nyaaywatch.in", "HP", "himachal")).toBe(1);
      const text = beginSend.mock.calls.at(-1)![0].content.plainText;
      expect(text).toContain("Published: 2026-05-01");
      expect(text).toContain(`Source: ${payload.snapshot.sourceAttribution}\nUnsubscribe: https://nyaaywatch.in/unsubscribe/${token}`);
    } finally {
      await context.pool.end();
    }
  });

  it("rejects a failed Azure email operation", async () => {
    const pollUntilDone = vi.fn().mockResolvedValue({ status: "Failed" });
    beginSend.mockResolvedValueOnce({ pollUntilDone });
    const service = new NewsletterService(pool, {
      AZURE_COMMUNICATION_CONNECTION_STRING: "endpoint=https://example.communication.azure.com/;accesskey=test",
      AZURE_EMAIL_SENDER: "news@nyaaywatch.in",
    });

    await expect(service.sendConfirmationEmail("reader@example.com", "token", "https://nyaaywatch.in"))
      .rejects.toThrow("Azure email operation finished with status Failed.");
  });
});
