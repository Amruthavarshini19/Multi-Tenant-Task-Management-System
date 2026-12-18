import { db } from "../../config/db.js";
import { httpError, isUuid } from "../../utils/http.js";
import { createAuditEntry } from "../audit/audit.service.js";
import { publishOrgEvent } from "../../utils/events.js";

export const CATEGORIES = ["todo", "in_progress", "done"];
export const DEFAULT_COLUMNS = [
    { name: "To Do", category: "todo" },
    { name: "In Progress", category: "in_progress" },
    { name: "Done", category: "done" },
];
const COLORS = /^#[0-9a-f]{6}$/i;

/**
 * SQL that limits `alias` (a projects row) to what this user may see:
 * admins see every project in the workspace; others see open projects and
 * private projects they were added to. Pushes its parameters onto `params`.
 */
export function projectVisibleSql(user, params, alias = "p") {
    params.push(user.orgId);
    let sql = `${alias}.org_id = $${params.length}`;
    if (user.role !== "admin") {
        params.push(user.userId);
        sql += ` AND (${alias}.is_private = FALSE OR EXISTS (
            SELECT 1 FROM project_members pm WHERE pm.project_id = ${alias}.id AND pm.user_id = $${params.length}))`;
    }
    return sql;
}

export async function getVisibleProject(user, projectId, client = db) {
    if (!isUuid(projectId)) throw httpError(400, "Invalid project ID");
    const params = [projectId];
    const { rows: [p] } = await client.query(
        `SELECT p.* FROM projects p WHERE p.id = $1 AND ${projectVisibleSql(user, params)}`, params);
    if (!p) throw httpError(404, "Project not found");
    return p;
}

/** Can `userId` see this project? (used for assignees and notifications) */
export async function userCanSeeProject(project, userId, client = db) {
    const { rows: [m] } = await client.query(
        `SELECT m.role,
                EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = $2 AND pm.user_id = $1) AS in_project
         FROM memberships m WHERE m.user_id = $1 AND m.org_id = $3`, [userId, project.id, project.org_id]);
    if (!m) return false;
    return m.role === "admin" || !project.is_private || m.in_project;
}

function cleanProjectInput(data, { partial = false } = {}) {
    const out = {};
    if (!partial || data.name !== undefined) {
        const name = String(data.name ?? "").trim().replace(/\s+/g, " ");
        if (!name || name.length > 80) throw httpError(400, "Project name must be 1–80 characters");
        out.name = name;
    }
    if (data.description !== undefined) {
        const d = String(data.description ?? "");
        if (d.length > 2000) throw httpError(400, "Description must be 2000 characters or fewer");
        out.description = d;
    }
    if (data.color !== undefined) {
        if (!COLORS.test(String(data.color))) throw httpError(400, "Colour must look like #7c3aed");
        out.color = String(data.color).toLowerCase();
    }
    if (data.isPrivate !== undefined) out.is_private = Boolean(data.isPrivate);
    return out;
}

async function insertColumns(client, projectId, columns) {
    let pos = 1;
    for (const c of columns) {
        await client.query(
            "INSERT INTO project_columns (project_id, name, category, position) VALUES ($1, $2, $3, $4)",
            [projectId, c.name, c.category, pos++]);
    }
}

/** Used when a workspace is created. Runs inside the caller's transaction. */
export async function createDefaultProject(client, { orgId, userId, name = "General" }) {
    const { rows: [p] } = await client.query(
        "INSERT INTO projects (org_id, name, created_by) VALUES ($1, $2, $3) RETURNING *", [orgId, name, userId]);
    await insertColumns(client, p.id, DEFAULT_COLUMNS);
    return p;
}

export async function listProjects(user, { includeArchived = false } = {}) {
    const params = [];
    const where = [projectVisibleSql(user, params)];
    if (!includeArchived) where.push("p.archived_at IS NULL");
    const { rows } = await db.query(
        `SELECT p.id, p.name, p.description, p.color, p.is_private, p.archived_at, p.created_at,
                count(t.id)::int AS task_count,
                count(t.id) FILTER (WHERE t.status = 'done')::int AS done_count,
                count(t.id) FILTER (WHERE t.status <> 'done' AND t.due_date < CURRENT_DATE)::int AS overdue_count
         FROM projects p LEFT JOIN tasks t ON t.project_id = p.id
         WHERE ${where.join(" AND ")}
         GROUP BY p.id ORDER BY p.archived_at NULLS FIRST, p.created_at`, params);
    return rows;
}

export async function getProjectDetails(user, projectId) {
    const p = await getVisibleProject(user, projectId);
    const [{ rows: columns }, { rows: members }] = await Promise.all([
        db.query("SELECT id, name, category, position FROM project_columns WHERE project_id = $1 ORDER BY position", [p.id]),
        db.query(`SELECT u.id, u.email FROM project_members pm JOIN users u ON u.id = pm.user_id
                  WHERE pm.project_id = $1 ORDER BY u.email`, [p.id]),
    ]);
    return { ...p, columns, members };
}

async function setMembers(client, project, userIds = []) {
    if (!Array.isArray(userIds)) throw httpError(400, "memberIds must be a list");
    const ids = [...new Set(userIds.filter(isUuid))];
    if (ids.length) {
        const { rows } = await client.query(
            "SELECT user_id FROM memberships WHERE org_id = $1 AND user_id = ANY($2::uuid[])", [project.org_id, ids]);
        if (rows.length !== ids.length) throw httpError(400, "Everyone added must be in this workspace");
    }
    await client.query("DELETE FROM project_members WHERE project_id = $1", [project.id]);
    for (const id of ids)
        await client.query("INSERT INTO project_members (project_id, user_id) VALUES ($1, $2)", [project.id, id]);
}

export async function createProject(user, data) {
    const input = cleanProjectInput(data);
    const client = await db.connect();
    let project;
    try {
        await client.query("BEGIN");
        ({ rows: [project] } = await client.query(
            `INSERT INTO projects (org_id, name, description, color, is_private, created_by)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [user.orgId, input.name, input.description ?? "", input.color ?? "#7c3aed", input.is_private ?? false, user.userId]));
        await insertColumns(client, project.id, DEFAULT_COLUMNS);
        if (project.is_private) await setMembers(client, project, [user.userId, ...(data.memberIds || [])]);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "project.created",
        entityType: "project", entityId: project.id, diff: { name: project.name } });
    publishOrgEvent(user.orgId, { type: "project.changed", projectId: project.id });
    return getProjectDetails(user, project.id);
}

export async function updateProject(user, projectId, data) {
    const p = await getVisibleProject(user, projectId);
    const input = cleanProjectInput(data, { partial: true });
    if (data.archived !== undefined) input.archived_at = data.archived ? new Date() : null;
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        const keys = Object.keys(input);
        if (keys.length) {
            const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
            await client.query(`UPDATE projects SET ${sets} WHERE id = $1`, [p.id, ...keys.map((k) => input[k])]);
        }
        if (data.memberIds !== undefined) await setMembers(client, p, data.memberIds);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId,
        action: data.archived === true ? "project.archived" : "project.updated",
        entityType: "project", entityId: p.id, diff: { name: input.name ?? p.name } });
    publishOrgEvent(user.orgId, { type: "project.changed", projectId: p.id });
    return getProjectDetails(user, p.id);
}

export async function deleteProject(user, projectId, { confirmName }) {
    const p = await getVisibleProject(user, projectId);
    if (String(confirmName || "").trim() !== p.name) throw httpError(400, "Type the project name exactly to confirm");
    await db.query("DELETE FROM projects WHERE id = $1", [p.id]); // tasks, columns, comments cascade
    publishOrgEvent(user.orgId, { type: "project.changed", projectId: p.id });
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "project.deleted",
        entityType: "project", entityId: p.id, diff: { name: p.name } });
}

// ── Columns ──────────────────────────────────────────────────────────────────
function cleanColumn(data, { partial = false } = {}) {
    const out = {};
    if (!partial || data.name !== undefined) {
        const name = String(data.name ?? "").trim();
        if (!name || name.length > 40) throw httpError(400, "Column name must be 1–40 characters");
        out.name = name;
    }
    if (!partial || data.category !== undefined) {
        if (!CATEGORIES.includes(data.category)) throw httpError(400, "Column type must be todo, in_progress or done");
        out.category = data.category;
    }
    return out;
}

export async function addColumn(user, projectId, data) {
    const p = await getVisibleProject(user, projectId);
    const input = cleanColumn(data);
    const { rows: [{ n, maxpos }] } = await db.query(
        "SELECT count(*)::int AS n, COALESCE(max(position), 0) AS maxpos FROM project_columns WHERE project_id = $1", [p.id]);
    if (n >= 12) throw httpError(400, "A project can have at most 12 columns");
    await db.query("INSERT INTO project_columns (project_id, name, category, position) VALUES ($1, $2, $3, $4)",
        [p.id, input.name, input.category, Number(maxpos) + 1]);
    publishOrgEvent(user.orgId, { type: "project.changed", projectId: p.id });
    return getProjectDetails(user, p.id);
}

export async function updateColumn(user, projectId, columnId, data) {
    const p = await getVisibleProject(user, projectId);
    const input = cleanColumn(data, { partial: true });
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        const { rows: [col] } = await client.query(
            "UPDATE project_columns SET name = COALESCE($3, name), category = COALESCE($4, category) WHERE id = $1 AND project_id = $2 RETURNING *",
            [columnId, p.id, input.name ?? null, input.category ?? null]);
        if (!col) throw httpError(404, "Column not found");
        // Tasks take their status from their column's type
        if (input.category) await client.query("UPDATE tasks SET status = $2 WHERE column_id = $1", [col.id, col.category]);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    publishOrgEvent(user.orgId, { type: "project.changed", projectId: p.id });
    return getProjectDetails(user, p.id);
}

export async function reorderColumns(user, projectId, columnIds) {
    const p = await getVisibleProject(user, projectId);
    if (!Array.isArray(columnIds)) throw httpError(400, "columnIds must be a list");
    const { rows } = await db.query("SELECT id FROM project_columns WHERE project_id = $1", [p.id]);
    const existing = new Set(rows.map((r) => r.id));
    if (columnIds.length !== existing.size || !columnIds.every((id) => existing.has(id)))
        throw httpError(400, "Send every column of the project exactly once");
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        for (const [i, id] of columnIds.entries())
            await client.query("UPDATE project_columns SET position = $2 WHERE id = $1", [id, i + 1]);
        await client.query("COMMIT");
    } finally {
        client.release();
    }
    publishOrgEvent(user.orgId, { type: "project.changed", projectId: p.id });
    return getProjectDetails(user, p.id);
}

/** Deletes a column; its tasks move to `moveTo` (another column of the same project). */
export async function deleteColumn(user, projectId, columnId, { moveTo } = {}) {
    const p = await getVisibleProject(user, projectId);
    const { rows: cols } = await db.query("SELECT * FROM project_columns WHERE project_id = $1", [p.id]);
    const col = cols.find((c) => c.id === columnId);
    if (!col) throw httpError(404, "Column not found");
    if (cols.length <= 1) throw httpError(400, "A project needs at least one column");
    const { rows: [{ n }] } = await db.query("SELECT count(*)::int AS n FROM tasks WHERE column_id = $1", [col.id]);
    const target = cols.find((c) => c.id === moveTo && c.id !== col.id);
    if (n > 0 && !target) throw httpError(400, "This column has tasks. Choose another column to move them to.", "COLUMN_NOT_EMPTY");
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        if (n > 0) {
            const { rows: [{ maxpos }] } = await client.query(
                "SELECT COALESCE(max(position), 0) AS maxpos FROM tasks WHERE column_id = $1", [target.id]);
            await client.query(
                `UPDATE tasks SET column_id = $2, status = $3, position = $4 + position, updated_at = NOW() WHERE column_id = $1`,
                [col.id, target.id, target.category, Number(maxpos)]);
        }
        await client.query("DELETE FROM project_columns WHERE id = $1", [col.id]);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    publishOrgEvent(user.orgId, { type: "project.changed", projectId: p.id });
    return getProjectDetails(user, p.id);
}
