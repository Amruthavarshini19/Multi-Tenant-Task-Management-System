import { db } from "../../config/db.js";
import { createAuditEntry } from "../audit/audit.service.js";
import { httpError, isUuid } from "../../utils/http.js";
import { getMembership } from "../users/members.service.js";
import { notifyTaskAssigned } from "../../utils/notify.js";
import { cleanTaskInput, STATUSES, PRIORITIES } from "./task.validation.js";

const TASK_COLUMNS = `
    t.*, a.email AS assignee_email, c.email AS creator_email,
    (SELECT count(*)::int FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count`;
const TASK_FROM = `
    FROM tasks t
    LEFT JOIN users a ON a.id = t.assigned_to
    LEFT JOIN users c ON c.id = t.created_by`;

/** Admins see every task in the workspace; members see only tasks assigned to them. */
function visibility(user, params) {
    params.push(user.orgId);
    let sql = `t.org_id = $${params.length}`;
    if (user.role !== "admin") {
        params.push(user.userId);
        sql += ` AND t.assigned_to = $${params.length}`;
    }
    return sql;
}

export async function listTasks(user, query = {}) {
    const params = [];
    const where = [visibility(user, params)];
    if (query.q) {
        params.push(`%${String(query.q).slice(0, 100).replace(/[\\%_]/g, (c) => "\\" + c)}%`);
        where.push(`(t.title ILIKE $${params.length} OR t.description ILIKE $${params.length})`);
    }
    if (STATUSES.includes(query.status)) { params.push(query.status); where.push(`t.status = $${params.length}`); }
    if (PRIORITIES.includes(query.priority)) { params.push(query.priority); where.push(`t.priority = $${params.length}`); }
    if (query.assignee === "none") where.push("t.assigned_to IS NULL");
    else if (query.assignee === "me") { params.push(user.userId); where.push(`t.assigned_to = $${params.length}`); }
    else if (isUuid(query.assignee)) { params.push(query.assignee); where.push(`t.assigned_to = $${params.length}`); }
    if (query.label) { params.push(String(query.label).toLowerCase()); where.push(`$${params.length} = ANY(t.labels)`); }

    const limit = Math.min(Math.max(Number(query.limit) || 500, 1), 500);
    const offset = Math.max(Number(query.offset) || 0, 0);
    const whereSql = where.join(" AND ");

    const [{ rows }, { rows: [{ total }] }] = await Promise.all([
        db.query(
            `SELECT ${TASK_COLUMNS} ${TASK_FROM} WHERE ${whereSql}
             ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                      t.due_date ASC NULLS LAST, t.created_at DESC
             LIMIT ${limit} OFFSET ${offset}`, params),
        db.query(`SELECT count(*)::int AS total FROM tasks t WHERE ${whereSql}`, params),
    ]);
    return { rows, total };
}

export async function getTask(user, taskId) {
    if (!isUuid(taskId)) throw httpError(400, "Invalid task ID");
    const params = [taskId];
    const { rows: [task] } = await db.query(
        `SELECT ${TASK_COLUMNS} ${TASK_FROM} WHERE t.id = $1 AND ${visibility(user, params)}`, params);
    if (!task) throw httpError(404, "Task not found");
    return task;
}

async function assertAssignable(orgId, userId) {
    if (userId && !(await getMembership(orgId, userId)))
        throw httpError(400, "Assignee is not in your workspace");
}

export async function createTask(user, data) {
    const input = cleanTaskInput(data, { requireTitle: true });
    await assertAssignable(user.orgId, input.assignedTo);
    const { rows: [task] } = await db.query(
        `INSERT INTO tasks (org_id, created_by, assigned_to, title, description, status, due_date, priority, labels)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [user.orgId, user.userId, input.assignedTo ?? null, input.title, input.description ?? "",
         input.status ?? "todo", input.dueDate ?? null, input.priority ?? "medium", input.labels ?? []]);
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "task.created",
        entityType: "task", entityId: task.id, diff: { title: task.title } });
    if (task.assigned_to) await notifyTaskAssigned({ task, actorId: user.userId, orgName: user.orgName });
    return getTask(user, task.id);
}

export async function updateTask(user, taskId, data) {
    if (!isUuid(taskId)) throw httpError(400, "Invalid task ID");
    const { rows: [existing] } = await db.query("SELECT * FROM tasks WHERE id = $1 AND org_id = $2", [taskId, user.orgId]);
    if (!existing) throw httpError(404, "Task not found");

    let input = cleanTaskInput(data);
    if (user.role !== "admin") {
        // Members may only move tasks assigned to them, and only change the status
        if (existing.assigned_to !== user.userId) throw httpError(403, "You can only update tasks assigned to you");
        const other = Object.keys(input).filter((k) => k !== "status");
        if (other.length) throw httpError(403, "Members can only change a task's status");
    }
    if ("assignedTo" in input) await assertAssignable(user.orgId, input.assignedTo);

    const columns = { title: "title", description: "description", status: "status", priority: "priority",
        labels: "labels", dueDate: "due_date", assignedTo: "assigned_to" };
    const sets = [];
    const params = [taskId, user.orgId];
    const changes = {};
    for (const [key, col] of Object.entries(columns)) {
        if (!(key in input)) continue;
        const before = existing[col];
        if (JSON.stringify(before) === JSON.stringify(input[key])) continue;
        params.push(input[key]);
        sets.push(`${col} = $${params.length}`);
        changes[col] = { from: before ?? null, to: input[key] };
    }
    if (!sets.length) return getTask(user, taskId);
    if (changes.due_date) sets.push("reminder_sent_at = NULL");

    await db.query(`UPDATE tasks SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $1 AND org_id = $2`, params);
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "task.updated",
        entityType: "task", entityId: taskId, diff: { title: existing.title, changes } });

    const task = await getTask({ ...user, role: "admin" }, taskId);
    if (changes.assigned_to && task.assigned_to)
        await notifyTaskAssigned({ task, actorId: user.userId, orgName: user.orgName });
    return task;
}

export async function deleteTask(user, taskId) {
    if (!isUuid(taskId)) throw httpError(400, "Invalid task ID");
    const { rows: [task] } = await db.query(
        "DELETE FROM tasks WHERE id = $1 AND org_id = $2 RETURNING id, title", [taskId, user.orgId]);
    if (!task) throw httpError(404, "Task not found");
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "task.deleted",
        entityType: "task", entityId: taskId, diff: { title: task.title } });
}

// ── Comments ─────────────────────────────────────────────────────────────────
export async function listComments(user, taskId) {
    await getTask(user, taskId); // visibility check
    const { rows } = await db.query(
        `SELECT tc.id, tc.body, tc.created_at, tc.author_id, u.email AS author_email
         FROM task_comments tc LEFT JOIN users u ON u.id = tc.author_id
         WHERE tc.task_id = $1 ORDER BY tc.created_at`, [taskId]);
    return rows;
}

export async function addComment(user, taskId, body) {
    const task = await getTask(user, taskId);
    const text = String(body || "").trim();
    if (!text) throw httpError(400, "Comment can't be empty");
    if (text.length > 5000) throw httpError(400, "Comment must be 5000 characters or fewer");
    const { rows: [comment] } = await db.query(
        `INSERT INTO task_comments (task_id, org_id, author_id, body) VALUES ($1, $2, $3, $4)
         RETURNING id, body, created_at, author_id`, [taskId, user.orgId, user.userId, text]);
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "comment.added",
        entityType: "task", entityId: taskId, diff: { title: task.title } });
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
