import { notify } from "../modules/notifications/notification.service.js";

/** In-app notification + email (if enabled) when a task is assigned to someone else. */
export async function notifyTaskAssigned({ task, actorId, orgName }) {
    if (!task.assigned_to) return;
    await notify({ userIds: [task.assigned_to], orgId: task.org_id, type: "task.assigned", task, actorId, orgName });
}
