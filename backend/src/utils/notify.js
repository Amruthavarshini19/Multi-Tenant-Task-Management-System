import { db } from "../config/db.js";
import { sendTaskAssignedEmail } from "./email.js";

/**
 * Emails the assignee about a new assignment. Never fails the request:
 * a notification that can't be sent is logged, not shown as an error.
 */
export async function notifyTaskAssigned({ task, actorId, orgName }) {
    if (!task.assigned_to || task.assigned_to === actorId) return;
    try {
        const { rows: [u] } = await db.query(
            `SELECT a.email, a.notify_email, actor.email AS actor_email
             FROM users a LEFT JOIN users actor ON actor.id = $2 WHERE a.id = $1`, [task.assigned_to, actorId]);
        if (!u || !u.notify_email) return;
        await sendTaskAssignedEmail({ to: u.email, task, orgName, assignedBy: u.actor_email });
    } catch (e) {
        console.error(`Assignment email for task ${task.id} failed:`, e.message);
    }
}
