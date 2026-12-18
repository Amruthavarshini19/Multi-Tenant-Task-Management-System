import { db } from "../../config/db.js";
import { createDefaultProject } from "./project.service.js";

export const SAMPLE_LABEL = "getting-started";

const SAMPLES = [
    { title: "Welcome to TaskFlow 👋", column: 0, priority: "high",
      description: "This is a task. Click it to see details, comments, a checklist, files and its history.\n\nThese example tasks are labelled #getting-started. Delete them whenever you like.",
      checklist: ["Open this task", "Tick off a checklist item", "Leave a comment"] },
    { title: "Drag me to another column", column: 1, priority: "medium",
      description: "Drag cards between columns to change their status, or up and down to reorder them. Your order is saved.",
      checklist: [] },
    { title: "Invite your team", column: 0, priority: "medium",
      description: "Go to Members → Invite Member. Each person chooses their own password. Type @ in a comment to mention someone.",
      checklist: ["Invite one teammate", "Assign them a task"] },
    { title: "Set up your first real project", column: 0, priority: "low",
      description: "Use the + next to Projects in the sidebar. Each project has its own columns; rename them or add more in Project settings.",
      checklist: [] },
    { title: "Explore the example", column: 2, priority: "low",
      description: "Finished tasks live in Done and count toward your completion rate on the dashboard.",
      checklist: [] },
];

/** Everything a brand-new workspace starts with. Runs inside the caller's transaction. */
export async function setUpNewWorkspace(client, { orgId, userId }) {
    const project = await createDefaultProject(client, { orgId, userId, name: "General" });
    const { rows: columns } = await client.query(
        "SELECT id, category FROM project_columns WHERE project_id = $1 ORDER BY position", [project.id]);
    let pos = 1;
    for (const s of SAMPLES) {
        const col = columns[s.column];
        const { rows: [task] } = await client.query(
            `INSERT INTO tasks (org_id, project_id, column_id, position, created_by, assigned_to, title, description, status, priority, labels)
             VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $10) RETURNING id`,
            [orgId, project.id, col.id, pos++, userId, s.title, s.description, col.category, s.priority, [SAMPLE_LABEL]]);
        let i = 1;
        for (const item of s.checklist) {
            await client.query(
                "INSERT INTO task_checklist_items (task_id, org_id, title, position, created_by) VALUES ($1, $2, $3, $4, $5)",
                [task.id, orgId, item, i++, userId]);
        }
    }
    return project;
}

/** Progress for the "Get started" checklist on the dashboard. */
export async function getOnboarding(user) {
    const { rows: [r] } = await db.query(
        `SELECT m.onboarding_dismissed_at,
                (SELECT count(*)::int FROM projects WHERE org_id = $2) AS projects,
                (SELECT count(*)::int FROM memberships WHERE org_id = $2)
                  + (SELECT count(*)::int FROM invitations WHERE org_id = $2 AND accepted_at IS NULL AND revoked_at IS NULL) AS people,
                (SELECT count(*)::int FROM tasks WHERE org_id = $2 AND NOT ($3 = ANY(labels))) AS own_tasks,
                (SELECT count(*)::int FROM tasks WHERE org_id = $2 AND status = 'done' AND NOT ($3 = ANY(labels))) AS own_done
         FROM memberships m WHERE m.user_id = $1 AND m.org_id = $2`, [user.userId, user.orgId, SAMPLE_LABEL]);
    const steps = [
        { key: "project", done: r.projects > 1 },
        { key: "invite", done: r.people > 1 },
        { key: "task", done: r.own_tasks > 0 },
        { key: "finish", done: r.own_done > 0 },
    ];
    return { dismissed: Boolean(r.onboarding_dismissed_at), steps, complete: steps.every((s) => s.done) };
}

export async function dismissOnboarding(user) {
    await db.query("UPDATE memberships SET onboarding_dismissed_at = NOW() WHERE user_id = $1 AND org_id = $2",
        [user.userId, user.orgId]);
}
