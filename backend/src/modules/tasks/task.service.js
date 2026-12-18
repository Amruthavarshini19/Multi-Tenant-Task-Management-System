import { db } from "../../config/db.js";
import { createAuditEntry } from "../audit/audit.service.js";
import { httpError, isUuid } from "../../utils/http.js";
import { getVisibleProject, projectVisibleSql, userCanSeeProject } from "../projects/project.service.js";
import { publishTaskEvent } from "../../utils/events.js";
import { notify } from "../notifications/notification.service.js";
import { notifyTaskAssigned } from "../../utils/notify.js";
import { cleanTaskInput, STATUSES, PRIORITIES } from "./task.validation.js";

const TASK_COLUMNS = `
    t.*, a.email AS assignee_email, c.email AS creator_email,
    p.name AS project_name, p.color AS project_color, pc.name AS column_name,
    (SELECT count(*)::int FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count,
    (SELECT count(*)::int FROM task_checklist_items ci WHERE ci.task_id = t.id) AS checklist_total,
    (SELECT count(*)::int FROM task_checklist_items ci WHERE ci.task_id = t.id AND ci.done) AS checklist_done,
    (SELECT count(*)::int FROM task_attachments ta WHERE ta.task_id = t.id) AS attachment_count`;
const TASK_FROM = `
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    JOIN project_columns pc ON pc.id = t.column_id
    LEFT JOIN users a ON a.id = t.assigned_to
    LEFT JOIN users c ON c.id = t.created_by`;

/** Tasks in projects the user can see (admins: all; others: open + their private projects). */
const visibility = (user, params) => projectVisibleSql(user, params, "p");

const SORTS = {
    board: "pc.position, t.position, t.created_at",
    due: "t.due_date ASC NULLS LAST, CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END",
    priority: "CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.due_date ASC NULLS LAST",
    updated: "t.updated_at DESC",
    created: "t.created_at DESC",
    title: "lower(t.title)",
};

export async function listTasks(user, query = {}) {
    const params = [];
    const where = [visibility(user, params)];
    if (!query.includeArchived) where.push("p.archived_at IS NULL");
    if (isUuid(query.projectId)) { params.push(query.projectId); where.push(`t.project_id = $${params.length}`); }
    if (query.q) {
        params.push(`%${String(query.q).slice(0, 100).replace(/[\\%_]/g, (c) => "\\" + c)}%`);
        where.push(`(t.title ILIKE $${params.length} OR t.description ILIKE $${params.length})`);
    }
    if (STATUSES.includes(query.status)) { params.push(query.status); where.push(`t.status = $${params.length}`); }
    if (query.open === "true") where.push("t.status <> 'done'");
    if (PRIORITIES.includes(query.priority)) { params.push(query.priority); where.push(`t.priority = $${params.length}`); }
    if (query.assignee === "none") where.push("t.assigned_to IS NULL");
    else if (query.assignee === "me") { params.push(user.userId); where.push(`t.assigned_to = $${params.length}`); }
    else if (isUuid(query.assignee)) { params.push(query.assignee); where.push(`t.assigned_to = $${params.length}`); }
    if (query.label) { params.push(String(query.label).toLowerCase()); where.push(`$${params.length} = ANY(t.labels)`); }

    const limit = Math.min(Math.max(Number(query.limit) || 500, 1), 500);
    const offset = Math.max(Number(query.offset) || 0, 0);
    const whereSql = where.join(" AND ");
    const order = SORTS[query.sort] || (isUuid(query.projectId) ? SORTS.board : SORTS.priority);
    const dir = query.dir === "desc" ? " DESC" : "";

    const [{ rows }, { rows: [{ total }] }] = await Promise.all([
        db.query(`SELECT ${TASK_COLUMNS} ${TASK_FROM} WHERE ${whereSql}
                  ORDER BY ${order}${query.sort && dir ? dir : ""} LIMIT ${limit} OFFSET ${offset}`, params),
        db.query(`SELECT count(*)::int AS total FROM tasks t JOIN projects p ON p.id = t.project_id WHERE ${whereSql}`, params),
    ]);
    return { rows, total };
}

/** Workspace-wide numbers for the dashboard (only counting tasks the user can see). */
export async function getStats(user) {
    const params = [];
    const where = `${visibility(user, params)} AND p.archived_at IS NULL`;
    params.push(user.userId);
    const me = `$${params.length}`;
    const { rows: [s] } = await db.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE t.status = 'todo')::int AS todo,
                count(*) FILTER (WHERE t.status = 'in_progress')::int AS in_progress,
                count(*) FILTER (WHERE t.status = 'done')::int AS done,
                count(*) FILTER (WHERE t.status <> 'done' AND t.due_date < CURRENT_DATE)::int AS overdue,
                count(*) FILTER (WHERE t.status <> 'done' AND t.assigned_to = ${me})::int AS mine_open,
                count(*) FILTER (WHERE t.status <> 'done' AND t.assigned_to = ${me} AND t.due_date < CURRENT_DATE)::int AS mine_overdue,
                count(*) FILTER (WHERE t.status = 'done' AND t.updated_at > NOW() - interval '7 days')::int AS done_this_week
         FROM tasks t JOIN projects p ON p.id = t.project_id WHERE ${where}`, params);
    return s;
}

export async function getTask(user, taskId) {
    if (!isUuid(taskId)) throw httpError(400, "Invalid task ID");
    const params = [taskId];
    const { rows: [task] } = await db.query(
        `SELECT ${TASK_COLUMNS} ${TASK_FROM} WHERE t.id = $1 AND ${visibility(user, params)}`, params);
    if (!task) throw httpError(404, "Task not found");
    return task;
}

async function assertAssignable(project, userId) {
    if (userId && !(await userCanSeeProject(project, userId)))
        throw httpError(400, "Assignee must be in this workspace and able to see this project");
}

/** The project a new task goes into: the one asked for, else the workspace's first project. */
async function resolveProject(user, projectId) {
    if (projectId) return getVisibleProject(user, projectId);
    const params = [];
    const { rows: [p] } = await db.query(
        `SELECT p.* FROM projects p WHERE ${projectVisibleSql(user, params)} AND p.archived_at IS NULL
         ORDER BY p.created_at LIMIT 1`, params);
    if (!p) throw httpError(400, "Create a project first");
    return p;
}

/** A column of the project: the one asked for, else the first one of the wanted type, else the first. */
async function resolveColumn(projectId, { columnId, status }) {
    const { rows: cols } = await db.query(
        "SELECT * FROM project_columns WHERE project_id = $1 ORDER BY position", [projectId]);
    if (columnId) {
        const c = cols.find((x) => x.id === columnId);
        if (!c) throw httpError(400, "That column isn't in this project");
        return c;
    }
    return cols.find((c) => c.category === (status || "todo")) || cols[0];
}

/** Position value that puts a task at `index` within a column (fractional ordering). */
async function positionAt(client, columnId, index, excludeTaskId = null) {
    const { rows } = await client.query(
        "SELECT id, position FROM tasks WHERE column_id = $1 AND id IS DISTINCT FROM $2 ORDER BY position, created_at",
        [columnId, excludeTaskId]);
    const i = index === undefined || index === null ? rows.length : Math.max(0, Math.min(Number(index) || 0, rows.length));
    const before = rows[i - 1]?.position;
    const after = rows[i]?.position;
    if (before === undefined && after === undefined) return 1;
    if (before === undefined) return after - 1;
    if (after === undefined) return before + 1;
    if (after - before > 1e-9) return (before + after) / 2;
    // Ran out of room between two neighbours: renumber the column, then retry
    for (const [n, r] of rows.entries()) await client.query("UPDATE tasks SET position = $2 WHERE id = $1", [r.id, n + 1]);
    return i + 0.5;
}

export async function createTask(user, data) {
    const input = cleanTaskInput(data, { requireTitle: true });
    const project = await resolveProject(user, input.projectId);
    if (project.archived_at) throw httpError(400, "This project is archived");
    const column = await resolveColumn(project.id, { columnId: input.columnId, status: input.status });
    await assertAssignable(project, input.assignedTo);
    const position = await positionAt(db, column.id, null);
    const { rows: [task] } = await db.query(
        `INSERT INTO tasks (org_id, project_id, column_id, position, created_by, assigned_to, title, description,
                            status, due_date, priority, labels)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [user.orgId, project.id, column.id, position, user.userId, input.assignedTo ?? null, input.title,
         input.description ?? "", column.category, input.dueDate ?? null, input.priority ?? "medium", input.labels ?? []]);
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "task.created",
        entityType: "task", entityId: task.id, diff: { title: task.title, project: project.name } });
    if (task.assigned_to) await notifyTaskAssigned({ task, actorId: user.userId, orgName: user.orgName });
    publishTaskEvent(user, task, "task.created");
    return getTask(user, task.id);
}

/** Loads a task for changing it, enforcing who may change what. */
async function loadForChange(user, taskId, input) {
    const existing = await getTask(user, taskId);
    if (user.role !== "admin") {
        // Members may only move tasks assigned to them, and change nothing else
        if (existing.assigned_to !== user.userId) throw httpError(403, "You can only update tasks assigned to you");
        const other = Object.keys(input).filter((k) => !["status", "columnId", "index"].includes(k));
        if (other.length) throw httpError(403, "Members can only move tasks, not edit them");
    }
    return existing;
}

export async function updateTask(user, taskId, data) {
    const input = cleanTaskInput(data);
    const existing = await loadForChange(user, taskId, input);

    let project = { id: existing.project_id, org_id: existing.org_id, is_private: false };
    if (input.projectId && input.projectId !== existing.project_id) {
        project = await getVisibleProject(user, input.projectId);
    } else {
        ({ rows: [project] } = await db.query("SELECT * FROM projects WHERE id = $1", [existing.project_id]));
    }
    const projectChanged = project.id !== existing.project_id;

    // Column/status: an explicit column wins; a status picks the first column of that type
    let column = null;
    if (input.columnId || projectChanged || (input.status && input.status !== existing.status))
        column = await resolveColumn(project.id, { columnId: input.columnId, status: input.status ?? (projectChanged ? existing.status : undefined) });

    if ("assignedTo" in input) await assertAssignable(project, input.assignedTo);
    else if (projectChanged && existing.assigned_to && !(await userCanSeeProject(project, existing.assigned_to)))
        input.assignedTo = null; // assignee can't see the new project

    const fields = { title: "title", description: "description", priority: "priority",
        labels: "labels", dueDate: "due_date", assignedTo: "assigned_to" };
    const sets = [];
    const params = [taskId, user.orgId];
    const changes = {};
    for (const [key, col] of Object.entries(fields)) {
        if (!(key in input)) continue;
        if (JSON.stringify(existing[col]) === JSON.stringify(input[key])) continue;
        params.push(input[key]);
        sets.push(`${col} = $${params.length}`);
        changes[col] = { from: existing[col] ?? null, to: input[key] };
    }
    if (column && column.id !== existing.column_id) {
        params.push(column.id); sets.push(`column_id = $${params.length}`);
        params.push(column.category); sets.push(`status = $${params.length}`);
        params.push(await positionAt(db, column.id, null, taskId)); sets.push(`position = $${params.length}`);
        changes.column = { from: existing.column_name, to: column.name };
        if (column.category !== existing.status) changes.status = { from: existing.status, to: column.category };
    }
    if (projectChanged) {
        params.push(project.id); sets.push(`project_id = $${params.length}`);
        changes.project = { from: existing.project_name, to: project.name };
    }
    if (!sets.length) return getTask(user, taskId);
    if (changes.due_date) sets.push("reminder_sent_at = NULL");

    await db.query(`UPDATE tasks SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $1 AND org_id = $2`, params);
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "task.updated",
        entityType: "task", entityId: taskId, diff: { title: existing.title, changes } });

    const task = await getTask({ ...user, role: "admin" }, taskId);
    if (changes.assigned_to && task.assigned_to)
        await notifyTaskAssigned({ task, actorId: user.userId, orgName: user.orgName });
    publishTaskEvent(user, task, "task.updated");
    return task;
}

/** Drag and drop: put a task at `index` in `columnId` (same project). */
export async function moveTask(user, taskId, { columnId, index }) {
    if (!isUuid(columnId)) throw httpError(400, "Invalid column");
    const existing = await loadForChange(user, taskId, { columnId });
    const column = await resolveColumn(existing.project_id, { columnId });
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        // Serialise moves within a column so two people dropping at once don't collide
        await client.query("SELECT 1 FROM project_columns WHERE id = $1 FOR UPDATE", [column.id]);
        const position = await positionAt(client, column.id, index, taskId);
        await client.query(
            "UPDATE tasks SET column_id = $2, status = $3, position = $4, updated_at = NOW() WHERE id = $1",
            [taskId, column.id, column.category, position]);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    if (column.id !== existing.column_id) {
        await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "task.updated",
            entityType: "task", entityId: taskId,
            diff: { title: existing.title, changes: { column: { from: existing.column_name, to: column.name },
                ...(column.category !== existing.status ? { status: { from: existing.status, to: column.category } } : {}) } } });
    }
    const task = await getTask(user, taskId);
    publishTaskEvent(user, task, "task.moved");
    return task;
}

export async function deleteTask(user, taskId) {
    const task = await getTask(user, taskId);
    await db.query("DELETE FROM tasks WHERE id = $1 AND org_id = $2", [taskId, user.orgId]);
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "task.deleted",
        entityType: "task", entityId: taskId, diff: { title: task.title } });
    publishTaskEvent(user, task, "task.deleted");
}

// ── Comments ─────────────────────────────────────────────────────────────────
export async function listComments(user, taskId) {
    await getTask(user, taskId); // visibility check
    const { rows } = await db.query(
        `SELECT tc.id, tc.body, tc.created_at, tc.author_id, tc.mentions, u.email AS author_email,
                COALESCE((SELECT json_agg(json_build_object('id', mu.id, 'email', mu.email))
                          FROM users mu WHERE mu.id = ANY(tc.mentions)), '[]') AS mentioned
         FROM task_comments tc LEFT JOIN users u ON u.id = tc.author_id
         WHERE tc.task_id = $1 ORDER BY tc.created_at`, [taskId]);
    return rows;
}

/**
 * Adds a comment. `mentions` are user IDs picked in the @ menu; only people
 * who can see the task's project are kept. They get a "mentioned" notification;
 * the assignee and creator get a "commented" one.
 */
export async function addComment(user, taskId, body, mentions = []) {
    const task = await getTask(user, taskId);
    const text = String(body || "").trim();
    if (!text) throw httpError(400, "Comment can't be empty");
    if (text.length > 5000) throw httpError(400, "Comment must be 5000 characters or fewer");
    let mentionIds = [...new Set((Array.isArray(mentions) ? mentions : []).filter(isUuid))].slice(0, 20);
    if (mentionIds.length) {
        const project = { id: task.project_id, org_id: task.org_id, is_private: false };
        const { rows: [p] } = await db.query("SELECT * FROM projects WHERE id = $1", [task.project_id]);
        Object.assign(project, p);
        const ok = [];
        for (const id of mentionIds) if (await userCanSeeProject(project, id)) ok.push(id);
        mentionIds = ok;
    }
    const { rows: [comment] } = await db.query(
        `INSERT INTO task_comments (task_id, org_id, author_id, body, mentions) VALUES ($1, $2, $3, $4, $5)
         RETURNING id, body, created_at, author_id, mentions`, [taskId, user.orgId, user.userId, text, mentionIds]);
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "comment.added",
        entityType: "task", entityId: taskId, diff: { title: task.title } });

    const excerpt = text.length > 140 ? `${text.slice(0, 140)}…` : text;
    await notify({ userIds: mentionIds, orgId: user.orgId, type: "task.mentioned", task, actorId: user.userId,
        data: { excerpt }, orgName: user.orgName });
    const others = [task.assigned_to, task.created_by].filter((id) => id && !mentionIds.includes(id));
    await notify({ userIds: others, orgId: user.orgId, type: "task.commented", task, actorId: user.userId,
        data: { excerpt }, orgName: user.orgName });
    publishTaskEvent(user, task, "task.updated");
    return comment;
}

export async function deleteComment(user, taskId, commentId) {
    if (!isUuid(commentId)) throw httpError(400, "Invalid comment ID");
    await getTask(user, taskId);
    const { rows: [c] } = await db.query(
        "SELECT author_id FROM task_comments WHERE id = $1 AND task_id = $2", [commentId, taskId]);
    if (!c) throw httpError(404, "Comment not found");
    if (c.author_id !== user.userId && user.role !== "admin")
        throw httpError(403, "You can only delete your own comments");
    await db.query("DELETE FROM task_comments WHERE id = $1", [commentId]);
}
