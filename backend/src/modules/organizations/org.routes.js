import { Router } from "express";
import crypto from "crypto";
import { authenticate } from "../../middlewares/auth.js";
import { authorize } from "../../middlewares/rbac.js";
import { db } from "../../config/db.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { httpError } from "../../utils/http.js";
import { removeMember } from "../users/members.service.js";
import { switchSessionOrg, revokeUserAccessTokens } from "../auth/session.service.js";

// Sessions of a deleted workspace are gone with it (cascade); make their access tokens stale
const revokeOrgSessionsAfterDelete = (userId) => revokeUserAccessTokens(userId);
import { sendSession } from "../auth/auth.controller.js";
import { createAuditEntry } from "../audit/audit.service.js";
import { setUpNewWorkspace, getOnboarding, dismissOnboarding } from "../projects/onboarding.js";
import { assertNotDemo } from "../demo/demo.service.js";

const orgRouter = Router();
orgRouter.use(authenticate);

const cleanName = (name) => {
    const n = String(name || "").trim().replace(/\s+/g, " ");
    if (n.length < 2 || n.length > 80) throw httpError(400, "Workspace name must be 2–80 characters");
    return n;
};
const slugify = (n) => `${n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${crypto.randomBytes(3).toString("hex")}`;

// Current workspace
orgRouter.get("/", asyncWrap(async (req, res) => {
    const { rows: [org] } = await db.query(
        `SELECT o.id, o.name, o.slug, o.created_at,
                (SELECT count(*)::int FROM memberships WHERE org_id = o.id) AS member_count,
                (SELECT count(*)::int FROM tasks WHERE org_id = o.id) AS task_count
         FROM organizations o WHERE o.id = $1`, [req.user.orgId]);
    res.json(org);
}));

// "Get started" checklist
orgRouter.get("/onboarding", asyncWrap(async (req, res) => res.json(await getOnboarding(req.user))));
orgRouter.post("/onboarding/dismiss", asyncWrap(async (req, res) => {
    await dismissOnboarding(req.user);
    res.json(await getOnboarding(req.user));
}));

// Every workspace the user belongs to (for the switcher)
orgRouter.get("/mine", asyncWrap(async (req, res) => {
    const { rows } = await db.query(
        `SELECT o.id, o.name, m.role, (o.id = $2) AS current
         FROM memberships m JOIN organizations o ON o.id = m.org_id
         WHERE m.user_id = $1 ORDER BY o.name`, [req.user.userId, req.user.orgId]);
    res.json(rows);
}));

// Create another workspace and switch to it
orgRouter.post("/", asyncWrap(async (req, res) => {
    await assertNotDemo(req.user.userId, "Creating more workspaces");
    const name = cleanName(req.body.name);
    const client = await db.connect();
    let org;
    try {
        await client.query("BEGIN");
        ({ rows: [org] } = await client.query(
            "INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id, name", [name, slugify(name)]));
        await client.query("INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'admin')", [req.user.userId, org.id]);
        await setUpNewWorkspace(client, { orgId: org.id, userId: req.user.userId });
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        if (e.code === "23505") throw httpError(409, "A workspace with this name already exists. Please choose another name");
        throw e;
    } finally {
        client.release();
    }
    sendSession(res, await switchSessionOrg({ sessionId: req.user.sid, userId: req.user.userId, orgId: org.id }), 201);
}));

// Admin: rename the workspace
orgRouter.patch("/", authorize("admin"), asyncWrap(async (req, res) => {
    const name = cleanName(req.body.name);
    try {
        await db.query("UPDATE organizations SET name = $2 WHERE id = $1", [req.user.orgId, name]);
    } catch (e) {
        if (e.code === "23505") throw httpError(409, "A workspace with this name already exists");
        throw e;
    }
    await createAuditEntry({ orgId: req.user.orgId, actorId: req.user.userId, action: "workspace.renamed",
        entityType: "organization", entityId: req.user.orgId, diff: { name } });
    // Names are inside access tokens: hand back a fresh one
    sendSession(res, await switchSessionOrg({ sessionId: req.user.sid, userId: req.user.userId, orgId: req.user.orgId }));
}));

// Leave the current workspace; signs in to another one if there is one
orgRouter.post("/leave", asyncWrap(async (req, res) => {
    const { userId, orgId, sid } = req.user;
    if (req.user.role === "admin") {
        const { rows: [{ n }] } = await db.query(
            "SELECT count(*)::int AS n FROM memberships WHERE org_id = $1 AND role = 'admin'", [orgId]);
        if (n <= 1) throw httpError(400, "The last admin can't leave. Make someone else an admin first.", "LAST_ADMIN");
    }
    const { rows: [next] } = await db.query(
        "SELECT org_id FROM memberships WHERE user_id = $1 AND org_id <> $2 ORDER BY created_at LIMIT 1", [userId, orgId]);
    // Move this session first: removeMember revokes sessions still pointing at the old workspace
    const session = next ? await switchSessionOrg({ sessionId: sid, userId, orgId: next.org_id }) : null;
    await removeMember({ orgId, actorId: userId, userId });
    if (session) return sendSession(res, session);
    res.json({ left: true, signedOut: true });
}));

// Admin: permanently delete the workspace and everything in it.
// The caller must type the workspace's exact name to confirm.
orgRouter.delete("/", authorize("admin"), asyncWrap(async (req, res) => {
    const { orgId, userId, sid } = req.user;
    const { rows: [org] } = await db.query("SELECT name FROM organizations WHERE id = $1", [orgId]);
    if (!org) throw httpError(404, "Workspace not found");
    if (String(req.body?.confirmName || "").trim() !== org.name)
        throw httpError(400, "Type the workspace name exactly to confirm deletion");
    if (beforeDeleteHooks.length) for (const hook of beforeDeleteHooks) await hook(orgId);

    // Members' sessions in this workspace must end
    const { rows: affected } = await db.query(
        "SELECT DISTINCT user_id FROM sessions WHERE org_id = $1 AND revoked_at IS NULL", [orgId]);
    const { rows: [next] } = await db.query(
        "SELECT org_id FROM memberships WHERE user_id = $1 AND org_id <> $2 ORDER BY created_at LIMIT 1", [userId, orgId]);
    const session = next ? await switchSessionOrg({ sessionId: sid, userId, orgId: next.org_id }) : null;

    const client = await db.connect();
    try {
        await client.query("BEGIN");
        await client.query("DELETE FROM audit_logs WHERE org_id = $1", [orgId]);
        await client.query("DELETE FROM organizations WHERE id = $1", [orgId]); // cascades
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    for (const { user_id } of affected) await revokeOrgSessionsAfterDelete(user_id);
    console.log(`Workspace ${orgId} deleted by ${userId}`);
    if (session) return sendSession(res, session);
    res.json({ deleted: true, signedOut: true });
}));

// Billing registers a hook here to cancel subscriptions before deletion
const beforeDeleteHooks = [];
export const onBeforeWorkspaceDelete = (fn) => beforeDeleteHooks.push(fn);

export { orgRouter };
