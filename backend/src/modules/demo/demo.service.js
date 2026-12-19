import crypto from "crypto";
import { db } from "../../config/db.js";
import { httpError } from "../../utils/http.js";
import { createSession, revokeUserAccessTokens } from "../auth/session.service.js";
import { setUpNewWorkspace } from "../projects/onboarding.js";
import { createDefaultProject } from "../projects/project.service.js";
import { cancelForDeletion } from "../billing/billing.service.js";

// Demo accounts use the reserved .invalid domain: they can't sign in with a
// password, and email to them is never sent (see utils/email.js).
// The random tag goes after the @ so people show up as "priya", not "priya.3f9a1c".
export const DEMO_EMAIL_DOMAIN = "demo.taskflow.invalid";
export const isDemoEmail = (email) => String(email || "").toLowerCase().endsWith(`.${DEMO_EMAIL_DOMAIN}`);

const demoEnabled = () => process.env.DEMO_ENABLED !== "false";
const ttlHours = () => Number(process.env.DEMO_TTL_HOURS || 24);
const maxActive = () => Number(process.env.DEMO_MAX_WORKSPACES || 200);

const TEAMMATES = ["priya", "arjun", "meera"];
const day = (offset) => {
    const d = new Date(Date.now() + offset * 86_400_000);
    return d.toISOString().slice(0, 10);
};

/** A believable "Website relaunch" project, with work spread across a small team. */
async function seedTeamProject(client, { orgId, visitorId, mates, emailOf }) {
    const project = await createDefaultProject(client, { orgId, userId: visitorId, name: "Website relaunch" });
    await client.query("UPDATE projects SET color = '#2ec4b6', description = $2 WHERE id = $1",
        [project.id, "New marketing site, launching end of the month"]);
    const { rows: cols } = await client.query(
        "SELECT id, category FROM project_columns WHERE project_id = $1 ORDER BY position", [project.id]);
    const [todo, doing, done] = cols;
    const [priya, arjun, meera] = mates;
    const tasks = [
        { title: "Write homepage copy", col: doing, who: visitorId, by: priya, pr: "high", due: day(1), labels: ["content"],
          desc: "Hero, features and pricing sections. Keep it short and friendly.", checklist: [["Hero headline", true], ["Features section", true], ["Pricing section", false]] },
        { title: "Design new pricing page", col: doing, who: priya, by: visitorId, pr: "medium", due: day(3), labels: ["design"],
          desc: "Two plans, monthly price, FAQ underneath." },
        { title: "Fix contact form on mobile", col: todo, who: arjun, by: meera, pr: "high", due: day(-1), labels: ["bug"],
          desc: "The submit button is hidden behind the keyboard on small phones." },
        { title: "Set up analytics", col: todo, who: arjun, by: visitorId, pr: "low", due: day(6), labels: ["dev"] },
        { title: "Collect customer testimonials", col: todo, who: meera, by: visitorId, pr: "medium", due: day(5), labels: ["content"] },
        { title: "Review launch checklist", col: todo, who: visitorId, by: meera, pr: "medium", due: day(2), labels: ["launch"] },
        { title: "Pick brand colours", col: done, who: priya, by: visitorId, pr: "medium", due: day(-4), labels: ["design"] },
        { title: "Buy domain and set up DNS", col: done, who: arjun, by: visitorId, pr: "high", due: day(-6), labels: ["dev"] },
    ];
    const ids = {};
    let pos = 1;
    for (const t of tasks) {
        const { rows: [row] } = await client.query(
            `INSERT INTO tasks (org_id, project_id, column_id, position, created_by, assigned_to, title, description,
                                status, priority, labels, due_date, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, NOW() - interval '3 days') RETURNING id`,
            [orgId, project.id, t.col.id, pos++, t.by, t.who, t.title, t.desc || null, t.col.category, t.pr, t.labels, t.due]);
        ids[t.title] = row.id;
        let i = 1;
        for (const [title, doneItem] of t.checklist || []) {
            await client.query(
                `INSERT INTO task_checklist_items (task_id, org_id, title, position, created_by, done)
                 VALUES ($1,$2,$3,$4,$5,$6)`,
                [row.id, orgId, title, i++, t.by, doneItem]);
        }
    }

    // Recent team history for the dashboard's activity feed and the audit log
    const audit = async (actor, action, entityId, diff, ago) => client.query(
        `INSERT INTO audit_logs (org_id, actor_id, action, entity_type, entity_id, diff, created_at)
         VALUES ($1,$2,$3,'task',$4,$5, NOW() - $6::interval)`, [orgId, actor, action, entityId, JSON.stringify(diff), ago]);
    let hoursAgo = 72;
    for (const t of tasks) await audit(t.by, "task.created", ids[t.title], { title: t.title, project: "Website relaunch" }, `${hoursAgo--} hours`);
    await audit(arjun, "task.updated", ids["Buy domain and set up DNS"], { title: "Buy domain and set up DNS", changes: { status: ["todo", "done"] } }, "26 hours");
    await audit(priya, "task.updated", ids["Pick brand colours"], { title: "Pick brand colours", changes: { status: ["in_progress", "done"] } }, "5 hours");
    await audit(priya, "comment.added", ids["Write homepage copy"], { title: "Write homepage copy" }, "2 hours");
    await audit(arjun, "comment.added", ids["Write homepage copy"], { title: "Write homepage copy" }, "40 minutes");

    // A short conversation, including an @mention of the visitor
    const copyTask = ids["Write homepage copy"];
    const comments = [
        [priya, "First draft of the hero looks great! Can we make the headline a bit shorter?", [], "2 hours"],
        [arjun, "@you once the copy is final, ping me and I'll put it on the staging site.", [visitorId], "40 minutes"],
    ];
    for (const [author, body, mentions, ago] of comments) {
        await client.query(
            `INSERT INTO task_comments (task_id, org_id, author_id, body, mentions, created_at)
             VALUES ($1,$2,$3,$4,$5, NOW() - $6::interval)`, [copyTask, orgId, author, body, mentions, ago]);
    }
    await client.query(
        `INSERT INTO notifications (user_id, org_id, type, task_id, actor_id, data, created_at)
         VALUES ($1,$2,'task.mentioned',$3,$4,$5, NOW() - interval '40 minutes')`,
        [visitorId, orgId, copyTask, arjun, JSON.stringify({
            title: "Write homepage copy", projectName: "Website relaunch", actorEmail: emailOf(arjun),
            excerpt: comments[1][1] })]);
    return project;
}

/** Creates a fresh demo workspace and signs the visitor into it. */
export async function startDemo(meta) {
    if (!demoEnabled()) throw httpError(404, "The demo isn't available on this server");
    const { rows: [{ count }] } = await db.query(
        "SELECT count(*)::int AS count FROM organizations WHERE is_demo AND created_at > NOW() - make_interval(hours => $1)", [ttlHours()]);
    if (count >= maxActive())
        throw httpError(503, "The demo is very busy right now. Please try again in a little while, or sign up for free.");

    const tag = crypto.randomBytes(3).toString("hex");
    const client = await db.connect();
    let visitorId;
    try {
        await client.query("BEGIN");
        const { rows: [org] } = await client.query(
            "INSERT INTO organizations (name, slug, is_demo) VALUES ($1, $2, TRUE) RETURNING id",
            [`Demo workspace ${tag}`, `demo-${tag}-${crypto.randomBytes(2).toString("hex")}`]);
        const addUser = async (local, role) => {
            const { rows: [u] } = await client.query(
                `INSERT INTO users (org_id, email, password, role, email_verified, notify_email, is_demo)
                 VALUES ($1, $2, NULL, $3, TRUE, FALSE, TRUE) RETURNING id`,
                [org.id, `${local}@${tag}.${DEMO_EMAIL_DOMAIN}`, role]);
            await client.query("INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)", [u.id, org.id, role]);
            return u.id;
        };
        const names = new Map();
        visitorId = await addUser("you", "admin");
        names.set(visitorId, "you");
        const emailOf = (id) => `${names.get(id)}@${tag}.${DEMO_EMAIL_DOMAIN}`;
        const mates = [];
        for (const name of TEAMMATES) { const id = await addUser(name, "member"); names.set(id, name); mates.push(id); }

        await setUpNewWorkspace(client, { orgId: org.id, userId: visitorId });
        await seedTeamProject(client, { orgId: org.id, visitorId, mates, emailOf });
        // The onboarding checklist asks for things the demo can't do (like inviting by email)
        await client.query("UPDATE memberships SET onboarding_dismissed_at = NOW() WHERE org_id = $1", [org.id]);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    return createSession(visitorId, meta);
}

/** True if the signed-in user is a demo visitor. */
export async function isDemoUser(userId) {
    const { rows: [u] } = await db.query("SELECT is_demo FROM users WHERE id = $1", [userId]);
    return Boolean(u?.is_demo);
}

/** Throws a friendly 403 for actions that make no sense in a throwaway demo. */
export async function assertNotDemo(userId, what) {
    if (await isDemoUser(userId))
        throw httpError(403, `${what} is turned off in the demo. Sign up for a free workspace to use it.`, "DEMO_LIMIT");
}

/** Deletes demo workspaces (and their pretend users) older than the time limit. */
export async function cleanUpDemos({ limit = 100 } = {}) {
    const { rows } = await db.query(
        `SELECT id FROM organizations WHERE is_demo AND created_at < NOW() - make_interval(hours => $1)
         ORDER BY created_at LIMIT $2`, [ttlHours(), limit]);
    for (const { id } of rows) {
        await cancelForDeletion(id).catch((e) => console.error(`Demo ${id}: could not cancel subscription:`, e.message));
        const { rows: people } = await db.query("SELECT user_id FROM memberships WHERE org_id = $1", [id]);
        const client = await db.connect();
        try {
            await client.query("BEGIN");
            await client.query("DELETE FROM audit_logs WHERE org_id = $1", [id]);
            await client.query("DELETE FROM organizations WHERE id = $1", [id]); // cascades to projects, tasks, memberships…
            await client.query("COMMIT");
            // Sessions went with the workspace; make any access token still in a browser stop working now
            for (const { user_id } of people) await revokeUserAccessTokens(user_id).catch(() => {});
        } catch (e) {
            await client.query("ROLLBACK").catch(() => {});
            console.error(`Demo ${id}: cleanup failed:`, e.message);
        } finally {
            client.release();
        }
    }
    // Demo users left with no workspace (their tasks went with it)
    const { rowCount } = await db.query(
        `DELETE FROM users u WHERE u.is_demo AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
           AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.created_by = u.id OR t.assigned_to = u.id)`);
    return { workspaces: rows.length, users: rowCount };
}
