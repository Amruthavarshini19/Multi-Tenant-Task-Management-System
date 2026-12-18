-- Teams: one account can belong to many organizations, invitations the
-- member accepts themselves, task priorities/labels/comments, notifications.

-- Memberships replace users.org_id/users.role as the source of truth
CREATE TABLE memberships (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('admin','member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, org_id)
);
CREATE INDEX memberships_org_idx ON memberships(org_id);
INSERT INTO memberships (user_id, org_id, role, created_at)
SELECT id, org_id, role, COALESCE(created_at, NOW()) FROM users WHERE org_id IS NOT NULL;

-- users.org_id is now just "the workspace you last used"; users.role is unused
ALTER TABLE users ALTER COLUMN org_id DROP NOT NULL;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_org_id_fkey;
ALTER TABLE users ADD CONSTRAINT users_org_id_fkey
  FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE SET NULL;
ALTER TABLE users ALTER COLUMN role DROP NOT NULL;
ALTER TABLE users ADD COLUMN notify_email BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE invitations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('admin','member')),
  token_hash  TEXT NOT NULL,
  invited_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at  TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  revoked_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX invitations_one_open_per_email
  ON invitations(org_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;

ALTER TABLE tasks ADD COLUMN priority TEXT NOT NULL DEFAULT 'medium'
  CHECK (priority IN ('low','medium','high','urgent'));
ALTER TABLE tasks ADD COLUMN labels TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE tasks ADD COLUMN reminder_sent_at TIMESTAMPTZ;
CREATE INDEX tasks_assignee_idx ON tasks(org_id, assigned_to);
CREATE INDEX tasks_due_idx ON tasks(due_date) WHERE status <> 'done' AND reminder_sent_at IS NULL;

CREATE TABLE task_comments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  author_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX task_comments_task_idx ON task_comments(task_id, created_at);

CREATE INDEX audit_org_action_idx ON audit_logs(org_id, action);
