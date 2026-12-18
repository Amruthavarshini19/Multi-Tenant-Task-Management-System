import { db } from "../config/db.js";
import { redis } from "../config/redis.js";
import { sendTaskDueSoonEmail } from "../utils/email.js";
import { notify } from "../modules/notifications/notification.service.js";

/**
 * Emails assignees about unfinished tasks due today or tomorrow, once per task
 * (reset when the due date changes). A Redis lock makes sure only one backend
 * instance runs it at a time.
 */
export async function sendDueReminders({ limit = 200 } = {}) {
    const lock = await redis.set("job:due-reminders", String(process.pid), { NX: true, EX: 600 });
    if (!lock) return { sent: 0, skipped: "locked" };
    let sent = 0;
    try {
        const { rows } = await db.query(
            `SELECT t.*, u.email AS assignee_email, u.notify_email, o.name AS org_name, p.name AS project_name
             FROM tasks t
             JOIN users u ON u.id = t.assigned_to
             JOIN memberships m ON m.user_id = t.assigned_to AND m.org_id = t.org_id
             JOIN organizations o ON o.id = t.org_id
             JOIN projects p ON p.id = t.project_id
             WHERE t.status <> 'done' AND t.reminder_sent_at IS NULL
               AND t.due_date IS NOT NULL AND t.due_date <= CURRENT_DATE + 1 AND t.due_date >= CURRENT_DATE
             ORDER BY t.due_date LIMIT $1`, [limit]);
        for (const task of rows) {
            try {
                if (task.notify_email) await sendTaskDueSoonEmail({ to: task.assignee_email, task, orgName: task.org_name });
                await notify({ userIds: [task.assigned_to], orgId: task.org_id, type: "task.due_soon", task, orgName: task.org_name });
                await db.query("UPDATE tasks SET reminder_sent_at = NOW() WHERE id = $1", [task.id]);
                sent++;
            } catch (e) {
                console.error(`Due reminder for task ${task.id} failed:`, e.message);
            }
        }
    } finally {
        await redis.del("job:due-reminders");
    }
    return { sent };
}

export function startDueReminderJob({ everyMs = 15 * 60 * 1000 } = {}) {
    const run = () => sendDueReminders()
        .then(({ sent }) => sent && console.log(`Due reminders sent: ${sent}`))
        .catch((e) => console.error("Due reminder job failed:", e.message));
    setTimeout(run, 30_000).unref();
    return setInterval(run, everyMs).unref();
}
