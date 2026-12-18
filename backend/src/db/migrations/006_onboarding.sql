-- Lets each person hide the "Get started" checklist per workspace.
ALTER TABLE memberships ADD COLUMN onboarding_dismissed_at TIMESTAMPTZ;
-- Workspaces that existed before onboarding don't need it.
UPDATE memberships SET onboarding_dismissed_at = NOW();
