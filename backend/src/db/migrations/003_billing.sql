-- Plans and Razorpay subscriptions. Every existing workspace starts on Free.
ALTER TABLE organizations ADD COLUMN plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro'));
ALTER TABLE organizations ADD COLUMN rzp_subscription_id TEXT UNIQUE;
ALTER TABLE organizations ADD COLUMN subscription_status TEXT;
ALTER TABLE organizations ADD COLUMN current_period_end TIMESTAMPTZ;
ALTER TABLE organizations ADD COLUMN cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE organizations ADD COLUMN billing_admin_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE organizations ADD COLUMN plan_updated_at TIMESTAMPTZ;

-- Every webhook we receive, so retries are processed only once and there's a record
CREATE TABLE billing_events (
  event_id        TEXT PRIMARY KEY,
  event           TEXT NOT NULL,
  subscription_id TEXT,
  org_id          UUID,
  payload         JSONB NOT NULL,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX billing_events_org_idx ON billing_events(org_id, received_at DESC);
