import { db } from "../../config/db.js";
import { createAuditEntry } from "../audit/audit.service.js";

export async function listTasks({ orgId, userId, role }) {
    // Admins see all org tasks; members see only tasks assigned to them
    const filter = role === "admin"
        ? "WHERE org_id = $1"
        : "WHERE org_id = $1 AND assigned_to = $2";
    const params = role === "admin" ? [orgId] : [orgId, userId];
    return db.query(`SELECT * FROM tasks ${filter} ORDER BY created_at DESC`, params);
}

export async function createTask({ orgId, userId, data }) {
    if (!data.title || !String(data.title).trim())
        throw Object.assign(new Error("Title is required"), { status: 400 });
    if (data.assignedTo) {
        // Assignee must belong to the same organization
        const { rows: [assignee] } = await db.query(
            "SELECT id FROM users WHERE id=$1 AND org_id=$2", [data.assignedTo, orgId]);
        if (!assignee) throw Object.assign(new Error("Assignee is not in your organization"), { status: 400 });
    }
    const { rows: [task] } = await db.query(
        `INSERT INTO tasks (org_id, created_by, assigned_to, title, description, status, due_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [orgId, userId, data.assignedTo || null, data.title, data.description, data.status ?? "todo", data.dueDate]
    );
    await createAuditEntry({
        orgId, actorId: userId, action: "task.created",
        entityType: "task", entityId: task.id
    });
    return task;
}

export async function updateTask({ orgId, userId, role, taskId, data }) {
    const { rows: [existing] } = await db.query(
        "SELECT * FROM tasks WHERE id=$1 AND org_id=$2", [taskId, orgId]);
    if (!existing) throw Object.assign(new Error("Not found"), { status: 404 });

    const VALID_STATUSES = ["todo", "in_progress", "done"];
    if (data.status !== undefined && !VALID_STATUSES.includes(data.status))
        throw Object.assign(new Error("Invalid status"), { status: 400 });

    let newAssignedTo = existing.assigned_to;
    if (role !== "admin") {
        // Members may only move tasks assigned to them, and only change the status
        if (existing.assigned_to !== userId)
            throw Object.assign(new Error("You can only update tasks assigned to you"), { status: 403 });
        const otherFields = ["title", "description", "dueDate", "assignedTo"].filter(f => data[f] !== undefined);
        if (otherFields.length)
            throw Object.assign(new Error("Members can only change a task's status"), { status: 403 });
        data = { status: data.status };
    } else if (data.assignedTo !== undefined) {
        newAssignedTo = data.assignedTo || null;
        if (newAssignedTo) {
            const { rows: [assignee] } = await db.query(
                "SELECT id FROM users WHERE id=$1 AND org_id=$2", [newAssignedTo, orgId]);
            if (!assignee) throw Object.assign(new Error("Assignee is not in your organization"), { status: 400 });
        }
    }

    const { rows: [updated] } = await db.query(
        `UPDATE tasks SET title=$3, description=$4, status=$5, due_date=$6, assigned_to=$7,
         updated_at=NOW() WHERE id=$1 AND org_id=$2 RETURNING *`,
        [taskId, orgId, data.title ?? existing.title, data.description ?? existing.description,
            data.status ?? existing.status, data.dueDate ?? existing.due_date, newAssignedTo]
    );
    await createAuditEntry({
        orgId, actorId: userId, action: "task.updated",
        entityType: "task", entityId: taskId,
        diff: { before: existing, after: updated }
    });
    return updated;
}

export async function deleteTask({ orgId, userId, role, taskId }) {
    const { rows: [existing] } = await db.query(
        "SELECT * FROM tasks WHERE id=$1 AND org_id=$2", [taskId, orgId]);
    if (!existing) throw Object.assign(new Error("Not found"), { status: 404 });
    if (role !== "admin")
        throw Object.assign(new Error("Only admins can delete tasks"), { status: 403 });
    await db.query("DELETE FROM tasks WHERE id=$1 AND org_id=$2", [taskId, orgId]);
    await createAuditEntry({
        orgId, actorId: userId, action: "task.deleted",
        entityType: "task", entityId: taskId
    });
}