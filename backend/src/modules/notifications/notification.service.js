import { db } from "../../config/db.js";
import { httpError, isUuid } from "../../utils/http.js";
import { sendTaskAssignedEmail, sendMentionEmail } from "../../utils/email.js";
import { publishUserEvent } from "../../utils/events.js";

const EMAIL_FOR = { "task.assigned": sendTaskAssignedEmail, "task.mentioned": sendMentionEmail };

/**
 * Creates in-app notifications (and, for some types, emails) for `userIds`.
 * Never notifies the actor about their own action, and only people who can
 * still see the task's project. Never throws: a failed notification must not
 * fail the request that caused it.
 */
export async function notify({ userIds, orgId, type, task, actorId, data = {}, orgName }) {
    try {
        const ids = [...new Set((userIds || []).filter((id) => id && id !== actorId))];
        if (!ids.length) return;
        // Recipients must be in the workspace and able to see the project
        const { rows: recipients } = await db.query(
            `SELECT u.id, u.email, u.notify_email
             FROM users u
             JOIN memberships m ON m.user_id = u.id AND m.org_id = $2
             JOIN projects p ON p.id = $3
             WHERE u.id = ANY($1::uuid[])
               AND (m.role = 'admin' OR p.is_private = FALSE OR EXISTS (
                    SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = u.id))`,
            [ids, orgId, task.project_id]);
        if (!recipients.length) return;
        const { rows: [actor] } = actorId ? await db.query("SELECT email FROM users WHERE id = $1", [actorId]) : { rows: [] };
        const payload = { title: task.title, projectName: task.project_name, actorEmail: actor?.email, ...data };
        for (const r of recipients) {
            await db.query(
                `INSERT INTO notifications (user_id, org_id, type, task_id, actor_id, data) VALUES ($1, $2, $3, $4, $5, $6)`,
                [r.id, orgId, type, task.id, actorId || null, payload]);
            publishUserEvent(r.id, { type: "notification", orgId });
            const send = EMAIL_FOR[type];
            if (send && r.notify_email) {
                await send({ to: r.email, task, orgName, assignedBy: actor?.email, mentionedBy: actor?.email, excerpt: data.excerpt })
                    .catch((e) => console.error(`${type} email failed:`, e.message));
            }
        }
    } catch (e) {
        console.error(`Notification ${type} failed:`, e.message);
    }
}

export async function listNotifications(user, { limit = 30, before } = {}) {
    const params = [user.userId, user.orgId];
    let extra = "";
    if (before) {
        const d = new Date(before);
        if (isNaN(d)) throw httpError(400, "Invalid cursor");
        params.push(d.toISOString());
        extra = `AND n.created_at < $${params.length}`;
    }
    const n = Math.min(Math.max(Number(limit) || 30, 1), 100);
    const [{ rows: items }, { rows: [{ unread }] }] = await Promise.all([
        db.query(
            `SELECT n.id, n.type, n.task_id, n.data, n.read_at, n.created_at, t.project_id
             FROM notifications n LEFT JOIN tasks t ON t.id = n.task_id
             WHERE n.user_id = $1 AND n.org_id = $2 ${extra}
             ORDER BY n.created_at DESC LIMIT ${n}`, params),
        db.query("SELECT count(*)::int AS unread FROM notifications WHERE user_id = $1 AND org_id = $2 AND read_at IS NULL",
            [user.userId, user.orgId]),
    ]);
    return { items, unread };
}

export async function markRead(user, { ids, all }) {
    if (all) {
        await db.query("UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND org_id = $2 AND read_at IS NULL",
            [user.userId, user.orgId]);
        return;
    }
    if (!Array.isArray(ids) || !ids.every(isUuid)) throw httpError(400, "ids must be a list of notification IDs");
    await db.query("UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL",
        [user.userId, ids]);
}
