import crypto from "crypto";
import bcrypt from "bcryptjs";
import { db } from "../../config/db.js";
import { httpError } from "../../utils/http.js";
import { assertDeliverableEmail, sendInviteEmail } from "../../utils/email.js";
import { createAuditEntry } from "../audit/audit.service.js";

const INVITE_TTL_DAYS = 7;
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export async function listInvites(orgId) {
    const { rows } = await db.query(
        `SELECT i.id, i.email, i.role, i.created_at, i.expires_at, u.email AS invited_by_email
         FROM invitations i LEFT JOIN users u ON u.id = i.invited_by
         WHERE i.org_id = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL
         ORDER BY i.created_at DESC`, [orgId]);
    return rows.map((r) => ({ ...r, expired: new Date(r.expires_at) < new Date() }));
}

/**
 * Invites someone by email. Sending again to the same address replaces the old
 * link. The invitation (and audit entry) are only saved if the email goes out.
 */
export async function createInvite({ orgId, orgName, actorId, email, role = "member", beforeCreate }) {
    if (!["admin", "member"].includes(role)) throw httpError(400, "Role must be admin or member");
    email = await assertDeliverableEmail(email);

    const { rows: [existing] } = await db.query(
        `SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND u.email = $2`,
        [orgId, email]);
    if (existing) throw httpError(409, "That person is already in this workspace");

    if (beforeCreate) await beforeCreate(); // e.g. plan limits

    const token = crypto.randomBytes(32).toString("base64url");
    const client = await db.connect();
    let invite;
    try {
        await client.query("BEGIN");
        await client.query(
            `UPDATE invitations SET revoked_at = NOW()
             WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL`, [orgId, email]);
        ({ rows: [invite] } = await client.query(
            `INSERT INTO invitations (org_id, email, role, token_hash, invited_by, expires_at)
             VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(days => $6))
             RETURNING id, email, role, created_at, expires_at`,
            [orgId, email, role, sha256(token), actorId, INVITE_TTL_DAYS]));
        await sendInviteEmail(email, token, orgName);
        await client.query("COMMIT");
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
    await createAuditEntry({ orgId, actorId, action: "invite.sent", entityType: "invitation", entityId: invite.id,
        diff: { email, role } });
    return invite;
}

export async function revokeInvite({ orgId, actorId, inviteId }) {
    const { rows: [inv] } = await db.query(
        `UPDATE invitations SET revoked_at = NOW()
         WHERE id = $1 AND org_id = $2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id, email`,
        [inviteId, orgId]);
    if (!inv) throw httpError(404, "Invitation not found");
    await createAuditEntry({ orgId, actorId, action: "invite.revoked", entityType: "invitation", entityId: inv.id,
        diff: { email: inv.email } });
}

async function findOpenInvite(token, client = db) {
    if (!token) throw httpError(400, "This invitation link is invalid");
    const { rows: [inv] } = await client.query(
        `SELECT i.*, o.name AS org_name FROM invitations i JOIN organizations o ON o.id = i.org_id
         WHERE i.token_hash = $1`, [sha256(String(token))]);
    if (!inv || inv.revoked_at) throw httpError(400, "This invitation is no longer valid. Ask your admin for a new one.");
    if (inv.accepted_at) throw httpError(400, "This invitation has already been used. You can sign in.", "INVITE_USED");
    if (new Date(inv.expires_at) < new Date())
        throw httpError(400, "This invitation has expired. Ask your admin to send a new one.");
    return inv;
}

/** Public: what the accept page needs to show. */
export async function describeInvite(token) {
    const inv = await findOpenInvite(token);
    const { rows: [user] } = await db.query("SELECT id, password IS NOT NULL AS has_password FROM users WHERE email = $1", [inv.email]);
    return { email: inv.email, role: inv.role, orgName: inv.org_name, accountExists: Boolean(user) };
}

/**
 * Accepts an invitation. New people choose their password here. Anyone who
 * already has an account just joins (the emailed link proves the inbox is theirs).
 * Returns the user id and org id to sign them straight in.
 */
export async function acceptInvite({ token, password }) {
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        const inv = await findOpenInvite(token, client);
        await client.query("SELECT 1 FROM invitations WHERE id = $1 FOR UPDATE", [inv.id]);

        let { rows: [user] } = await client.query("SELECT id, email_verified FROM users WHERE email = $1", [inv.email]);
        if (!user) {
            if (!password || String(password).length < 8)
                throw httpError(400, "Choose a password of at least 8 characters");
            const hash = await bcrypt.hash(String(password), 12);
            ({ rows: [user] } = await client.query(
                `INSERT INTO users (org_id, email, password, role, email_verified)
                 VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
                [inv.org_id, inv.email, hash, inv.role]));
        } else if (!user.email_verified) {
            await client.query("UPDATE users SET email_verified = TRUE, verify_token = NULL WHERE id = $1", [user.id]);
        }

        await client.query(
            `INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)
             ON CONFLICT (user_id, org_id) DO NOTHING`, [user.id, inv.org_id, inv.role]);
        await client.query("UPDATE invitations SET accepted_at = NOW() WHERE id = $1", [inv.id]);
        await client.query("COMMIT");

        await createAuditEntry({ orgId: inv.org_id, actorId: user.id, action: "member.joined", entityType: "user",
            entityId: user.id, diff: { email: inv.email, role: inv.role } });
        return { userId: user.id, orgId: inv.org_id };
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
}
