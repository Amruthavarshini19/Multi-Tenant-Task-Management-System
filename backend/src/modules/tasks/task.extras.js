import { db } from "../../config/db.js";
import { httpError, isUuid } from "../../utils/http.js";
import { getTask } from "./task.service.js";
import { assertCanStore } from "../billing/plans.js";
import { publishTaskEvent } from "../../utils/events.js";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
// Types the browser may show inline (images and PDFs); everything else downloads.
const INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"]);

/** Admins, or the person the task is assigned to, may change its checklist. */
function assertCanEdit(user, task) {
    if (user.role !== "admin" && task.assigned_to !== user.userId)
        throw httpError(403, "Only admins and the assignee can change this checklist");
}

// ── Checklist ────────────────────────────────────────────────────────────────
export async function listChecklist(user, taskId) {
    await getTask(user, taskId);
    const { rows } = await db.query(
        "SELECT id, title, done, position FROM task_checklist_items WHERE task_id = $1 ORDER BY position", [taskId]);
    return rows;
}

const cleanTitle = (t) => {
    const s = String(t ?? "").trim();
    if (!s || s.length > 300) throw httpError(400, "Checklist item must be 1–300 characters");
    return s;
};

export async function addChecklistItem(user, taskId, { title }) {
    const task = await getTask(user, taskId);
    assertCanEdit(user, task);
    const { rows: [{ n, maxpos }] } = await db.query(
        "SELECT count(*)::int AS n, COALESCE(max(position), 0) AS maxpos FROM task_checklist_items WHERE task_id = $1", [taskId]);
    if (n >= 100) throw httpError(400, "A checklist can have at most 100 items");
    await db.query(
        "INSERT INTO task_checklist_items (task_id, org_id, title, position, created_by) VALUES ($1, $2, $3, $4, $5)",
        [taskId, task.org_id, cleanTitle(title), Number(maxpos) + 1, user.userId]);
    publishTaskEvent(user, task, "task.updated");
    return listChecklist(user, taskId);
}

export async function updateChecklistItem(user, taskId, itemId, data) {
    if (!isUuid(itemId)) throw httpError(400, "Invalid checklist item");
    const task = await getTask(user, taskId);
    assertCanEdit(user, task);
    const title = data.title !== undefined ? cleanTitle(data.title) : null;
    const done = typeof data.done === "boolean" ? data.done : null;
    const { rowCount } = await db.query(
        "UPDATE task_checklist_items SET title = COALESCE($3, title), done = COALESCE($4, done) WHERE id = $1 AND task_id = $2",
        [itemId, taskId, title, done]);
    if (!rowCount) throw httpError(404, "Checklist item not found");
    publishTaskEvent(user, task, "task.updated");
    return listChecklist(user, taskId);
}

export async function deleteChecklistItem(user, taskId, itemId) {
    if (!isUuid(itemId)) throw httpError(400, "Invalid checklist item");
    const task = await getTask(user, taskId);
    assertCanEdit(user, task);
    await db.query("DELETE FROM task_checklist_items WHERE id = $1 AND task_id = $2", [itemId, taskId]);
    publishTaskEvent(user, task, "task.updated");
    return listChecklist(user, taskId);
}

// ── Attachments ──────────────────────────────────────────────────────────────
export async function listAttachments(user, taskId) {
    await getTask(user, taskId);
    const { rows } = await db.query(
        `SELECT a.id, a.filename, a.content_type, a.size_bytes, a.created_at, a.uploaded_by, u.email AS uploaded_by_email
         FROM task_attachments a LEFT JOIN users u ON u.id = a.uploaded_by
         WHERE a.task_id = $1 ORDER BY a.created_at`, [taskId]);
    return rows;
}

/** Anyone who can see a task can attach files to it. */
export async function addAttachment(user, taskId, file) {
    const task = await getTask(user, taskId);
    if (!file) throw httpError(400, "Choose a file to upload");
    if (file.size > MAX_FILE_BYTES) throw httpError(413, "Files can be at most 10 MB");
    await assertCanStore(user.orgId, file.size);
    const filename = String(file.originalname || "file").replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200);
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(file.mimetype || "") ? file.mimetype : "application/octet-stream";
    await db.query(
        `INSERT INTO task_attachments (task_id, org_id, filename, content_type, size_bytes, data, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [taskId, task.org_id, filename, type, file.size, file.buffer, user.userId]);
    publishTaskEvent(user, task, "task.updated");
    return listAttachments(user, taskId);
}

export async function getAttachmentFile(user, taskId, attachmentId) {
    if (!isUuid(attachmentId)) throw httpError(400, "Invalid attachment");
    await getTask(user, taskId);
    const { rows: [a] } = await db.query(
        "SELECT filename, content_type, size_bytes, data FROM task_attachments WHERE id = $1 AND task_id = $2", [attachmentId, taskId]);
    if (!a) throw httpError(404, "Attachment not found");
    return { ...a, inline: INLINE_TYPES.has(a.content_type) };
}

export async function deleteAttachment(user, taskId, attachmentId) {
    if (!isUuid(attachmentId)) throw httpError(400, "Invalid attachment");
    const task = await getTask(user, taskId);
    const { rows: [a] } = await db.query("SELECT uploaded_by FROM task_attachments WHERE id = $1 AND task_id = $2", [attachmentId, taskId]);
    if (!a) throw httpError(404, "Attachment not found");
    if (user.role !== "admin" && a.uploaded_by !== user.userId) throw httpError(403, "You can only delete files you uploaded");
    await db.query("DELETE FROM task_attachments WHERE id = $1", [attachmentId]);
    publishTaskEvent(user, task, "task.updated");
    return listAttachments(user, taskId);
}

// ── History ──────────────────────────────────────────────────────────────────
export async function getActivity(user, taskId) {
    await getTask(user, taskId);
    const { rows } = await db.query(
        `SELECT a.id, a.action, a.diff, a.created_at, u.email AS actor_email
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.org_id = $1 AND a.entity_type = 'task' AND a.entity_id = $2
         ORDER BY a.created_at DESC LIMIT 100`, [user.orgId, taskId]);
    return rows;
}
