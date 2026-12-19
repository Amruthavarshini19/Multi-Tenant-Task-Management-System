-- One-click demo workspaces: each visitor gets their own, deleted after a day.
ALTER TABLE organizations ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX organizations_demo_idx ON organizations(created_at) WHERE is_demo;
CREATE INDEX users_demo_idx ON users(created_at) WHERE is_demo;
