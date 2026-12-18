import { db } from "../../config/db.js";
import { httpError } from "../../utils/http.js";
import { createAuditEntry } from "../audit/audit.service.js";
import { revokeOrgSessions, revokeUserAccessTokens } from "../auth/session.service.js";

export async function getMembership(orgId, userId, client = db) {
    const { rows: [m] } = await client.query(
        "SELECT user_id, org_id, role FROM memberships WHERE org_id = $1 AND user_id = $2", [orgId, userId]);
    return m || null;
}

export async function listMembers(orgId) {
    const { rows } = await db.query(
        `SELECT u.id, u.email, u.email_verified, m.role, m.created_at AS joined_at, u.created_at
         FROM memberships m JOIN users u ON u.id = m.user_id
         WHERE m.org_id = $1 ORDER BY m.created_at`, [orgId]);
    return rows;
}

// Locks the org's admin rows so two concurrent demotions can't remove the last two admins
async function lockAdmins(client, orgId) {
    const { rows } = await client.query(
        "SELECT user_id FROM memberships WHERE org_id = $1 AND role = 'admin' FOR UPDATE", [orgId]);
    return rows.map((r) => r.user_id);
}

export async function changeRole({ orgId, actorId, userId, role }) {
    if (!["admin", "member"].includes(role)) throw httpError(400, "Role must be admin or member");
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        const admins = await lockAdmins(client, orgId);
        const target = await getMembership(orgId, userId, client);
        if (!target) throw httpError(404, "That person isn't in this workspace");
        if (target.role === role) { await client.query("ROLLBACK"); return target; }
        if (target.role === "admin" && admins.length <= 1)
            throw httpError(400, "A workspace needs at least one admin. Make someone else an admin first.", "LAST_ADMIN");
        await client.query("UPDATE memberships SET role = $3 WHERE org_id = $1 AND user_id = $2", [orgId, userId, role]);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    // Their current tokens carry the old role: force a refresh
    await revokeUserAccessTokens(userId);
    await createAuditEntry({ orgId, actorId, action: "member.role_changed", entityType: "user", entityId: userId,
        diff: { role } });
    return { user_id: userId, org_id: orgId, role };
}

/** Removes someone from a workspace (or lets them leave). Their tasks there become unassigned. */
export async function removeMember({ orgId, actorId, userId }) {
    const client = await db.connect();
    let email;
    try {
        await client.query("BEGIN");
        const admins = await lockAdmins(client, orgId);
        const target = await getMembership(orgId, userId, client);
        if (!target) throw httpError(404, "That person isn't in this workspace");
        if (target.role === "admin" && admins.length <= 1)
            throw httpError(400, "The last admin can't leave or be removed. Make someone else an admin first.", "LAST_ADMIN");
        ({ rows: [{ email }] } = await client.query("SELECT email FROM users WHERE id = $1", [userId]));
        await client.query("DELETE FROM memberships WHERE org_id = $1 AND user_id = $2", [orgId, userId]);
        await client.query("UPDATE tasks SET assigned_to = NULL, updated_at = NOW() WHERE org_id = $1 AND assigned_to = $2",
            [orgId, userId]);
        await client.query("UPDATE users SET org_id = NULL WHERE id = $1 AND org_id = $2", [userId, orgId]);
        await client.query(
            "DELETE FROM project_members WHERE user_id = $1 AND project_id IN (SELECT id FROM projects WHERE org_id = $2)",
            [userId, orgId]);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    await revokeOrgSessions(userId, orgId);
    await createAuditEntry({ orgId, actorId, action: actorId === userId ? "member.left" : "member.removed",
        entityType: "user", entityId: userId, diff: { email } });
}
