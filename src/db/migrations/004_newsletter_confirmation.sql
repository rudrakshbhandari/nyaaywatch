ALTER TABLE newsletter_subscriptions ADD COLUMN token_issued_at TIMESTAMPTZ;
UPDATE newsletter_subscriptions SET token_issued_at = created_at;
ALTER TABLE newsletter_subscriptions ALTER COLUMN token_issued_at SET DEFAULT NOW();
ALTER TABLE newsletter_subscriptions ALTER COLUMN token_issued_at SET NOT NULL;
