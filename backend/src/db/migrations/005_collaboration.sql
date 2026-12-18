-- Checklists, file attachments, @mentions and in-app notifications.

CREATE TABLE task_checklist_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  done       BOOLEAN NOT NULL DEFAULT FALSE,
  position   DOUBLE PRECISION NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX task_checklist_task_idx ON task_checklist_items(task_id, position);

-- Files are stored in the database (simple to run anywhere). Size is capped per
-- file in the API and per workspace by plan.
CREATE TABLE task_attachments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id      UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  org_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  filename     TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL,
  data         BYTEA NOT NULL,
  uploaded_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX task_attachments_task_idx ON task_attachments(task_id);
CREATE INDEX task_attachments_org_idx ON task_attachments(org_id);

ALTER TABLE task_comments ADD COLUMN mentions UUID[] NOT NULL DEFAULT '{}';

CREATE TABLE notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,          -- task.assigned, task.mentioned, task.commented, task.due_soon
  task_id    UUID REFERENCES tasks(id) ON DELETE CASCADE,
  actor_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  data       JSONB NOT NULL DEFAULT '{}',
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX notifications_user_idx ON notifications(user_id, org_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications(user_id, org_id) WHERE read_at IS NULL;
