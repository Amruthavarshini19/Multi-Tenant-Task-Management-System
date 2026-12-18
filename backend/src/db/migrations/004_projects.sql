-- Projects: several boards per workspace, each with its own columns.
-- Existing tasks move into a "General" project with the old three columns.

CREATE TABLE projects (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '',
  color       TEXT NOT NULL DEFAULT '#7c3aed',
  is_private  BOOLEAN NOT NULL DEFAULT FALSE,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  archived_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX projects_org_idx ON projects(org_id);

-- Only used for private projects
CREATE TABLE project_members (
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, user_id)
);

-- Columns are free-form; "category" says what a column means, so stats,
-- reminders and filters keep working whatever the columns are called.
CREATE TABLE project_columns (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  category   TEXT NOT NULL CHECK (category IN ('todo','in_progress','done')),
  position   DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX project_columns_project_idx ON project_columns(project_id, position);

ALTER TABLE tasks ADD COLUMN project_id UUID REFERENCES projects(id) ON DELETE CASCADE;
ALTER TABLE tasks ADD COLUMN column_id UUID REFERENCES project_columns(id) ON DELETE RESTRICT;
ALTER TABLE tasks ADD COLUMN position DOUBLE PRECISION NOT NULL DEFAULT 0;

INSERT INTO projects (org_id, name, description)
SELECT id, 'General', '' FROM organizations;

INSERT INTO project_columns (project_id, name, category, position)
SELECT p.id, c.name, c.category, c.position
FROM projects p
CROSS JOIN (VALUES ('To Do', 'todo', 1), ('In Progress', 'in_progress', 2), ('Done', 'done', 3))
  AS c(name, category, position);

UPDATE tasks t SET project_id = p.id, column_id = pc.id
FROM projects p JOIN project_columns pc ON pc.project_id = p.id
WHERE p.org_id = t.org_id AND pc.category = t.status;

UPDATE tasks t SET position = s.rn
FROM (SELECT id, row_number() OVER (PARTITION BY column_id ORDER BY created_at) AS rn FROM tasks) s
WHERE s.id = t.id;

ALTER TABLE tasks ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE tasks ALTER COLUMN column_id SET NOT NULL;
CREATE INDEX tasks_column_idx ON tasks(column_id, position);
CREATE INDEX tasks_project_idx ON tasks(project_id);
