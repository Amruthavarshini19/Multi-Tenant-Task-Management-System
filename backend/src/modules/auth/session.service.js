import crypto from "crypto";
import jwt from "jsonwebtoken";
import { db } from "../../config/db.js";
import { redis } from "../../config/redis.js";

export const ACCESS_TOKEN_TTL_SEC = 15 * 60;            // 15 minutes
export const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 60 * 60;  // 30 days
export const REFRESH_COOKIE = "tf_refresh";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

// Redis keys used by the auth middleware to check access tokens:
//   rs:<sessionId>  → session revoked
//   av:<userId>     → access version; bumped when the user's role or memberships
//                     change, so older tokens must be refreshed
const revokedSessionKey = (sid) => `rs:${sid}`;
const accessVersionKey = (uid) => `av:${uid}`;

async function signAccessToken({ user, org, sessionId }) {
    const av = Number(await redis.get(accessVersionKey(user.id))) || 0;
    return jwt.sign(
        { userId: user.id, orgId: org.id, orgName: org.name, role: user.role, sid: sessionId, av },
        process.env.JWT_SECRET,
        { expiresIn: ACCESS_TOKEN_TTL_SEC }
    );
}

function publicUser(user, org) {
    return { id: user.id, role: user.role, email: user.email, orgId: org.id, orgName: org.name, isDemo: Boolean(user.is_demo) };
}

/**
 * Loads a user with their role in one organization (from memberships).
 * Without orgId: the workspace they used last, else their oldest membership.
 */
export async function loadUserAndOrg(userId, orgId = null) {
    const { rows: [row] } = await db.query(
        `SELECT u.id, u.email, u.email_verified, u.is_demo, m.role, o.id AS org_id, o.name AS org_name
         FROM users u
         JOIN memberships m ON m.user_id = u.id
         JOIN organizations o ON o.id = m.org_id
         WHERE u.id = $1 AND ($2::uuid IS NULL OR m.org_id = $2::uuid)
         ORDER BY (m.org_id = u.org_id) DESC NULLS LAST, m.created_at ASC
         LIMIT 1`, [userId, orgId]);
    if (!row) return null;
    return { user: { id: row.id, email: row.email, role: row.role, email_verified: row.email_verified, is_demo: row.is_demo },
             org: { id: row.org_id, name: row.org_name } };
}

/** Creates a new device session. Returns the access token, the raw refresh token and the user. */
export async function createSession(userId, { userAgent, ip } = {}, { orgId = null } = {}) {
    const loaded = await loadUserAndOrg(userId, orgId);
    if (!loaded) throw httpError(403, "You're not a member of any workspace. Ask an admin for an invite.", "NO_WORKSPACE");
    const secret = crypto.randomBytes(32).toString("base64url");
    const { rows: [session] } = await db.query(
        `INSERT INTO sessions (user_id, org_id, token_hash, user_agent, ip, expires_at)
         VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(secs => $6)) RETURNING id`,
        [loaded.user.id, loaded.org.id, sha256(secret), (userAgent || "").slice(0, 300), ip || null, REFRESH_TOKEN_TTL_SEC]
    );
    await db.query("UPDATE users SET org_id = $2 WHERE id = $1", [loaded.user.id, loaded.org.id]);
    return {
        accessToken: await signAccessToken({ ...loaded, sessionId: session.id }),
        refreshToken: `${session.id}.${secret}`,
        user: publicUser(loaded.user, loaded.org),
    };
}

/** Moves an existing session to another workspace the user belongs to. */
export async function switchSessionOrg({ sessionId, userId, orgId }) {
    const loaded = await loadUserAndOrg(userId, orgId);
    if (!loaded) throw httpError(403, "You're not a member of that workspace");
    const secret = crypto.randomBytes(32).toString("base64url");
    const { rowCount } = await db.query(
        `UPDATE sessions SET org_id = $3, token_hash = $4, last_used_at = NOW()
         WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [sessionId, userId, orgId, sha256(secret)]);
    if (!rowCount) throw httpError(401, "Session expired. Please sign in again.", "SESSION_INVALID");
    await db.query("UPDATE users SET org_id = $2 WHERE id = $1", [userId, orgId]);
    return {
        accessToken: await signAccessToken({ ...loaded, sessionId }),
        refreshToken: `${sessionId}.${secret}`,
        user: publicUser(loaded.user, loaded.org),
    };
}

/**
 * Exchanges a refresh token for a new access token and a new refresh token
 * (rotation). Re-using an old refresh token is treated as theft: every
 * session of that user is revoked.
 */
export async function refreshSession(rawToken, { userAgent, ip } = {}) {
    const [sessionId, secret] = String(rawToken || "").split(".");
    if (!sessionId || !secret || !/^[0-9a-f-]{36}$/i.test(sessionId))
        throw httpError(401, "Session expired. Please sign in again.", "SESSION_INVALID");

    const { rows: [session] } = await db.query("SELECT * FROM sessions WHERE id = $1", [sessionId]);
    if (!session) throw httpError(401, "Session expired. Please sign in again.", "SESSION_INVALID");

    const hash = sha256(secret);
    if (session.token_hash !== hash) {
        // Either an old (already rotated) token or a forged one
        if (!session.revoked_at) {
            await revokeAllSessions(session.user_id, "refresh token reuse");
            console.warn(`Refresh token reuse detected for user ${session.user_id}; all sessions revoked`);
        }
        throw httpError(401, "Session expired. Please sign in again.", "SESSION_INVALID");
    }
    if (session.revoked_at || new Date(session.expires_at) < new Date())
        throw httpError(401, "Session expired. Please sign in again.", "SESSION_INVALID");

    // The workspace may have removed this user since the session started
    const loaded = await loadUserAndOrg(session.user_id, session.org_id);
    if (!loaded || !loaded.user.email_verified)
        throw httpError(401, "Session expired. Please sign in again.", "SESSION_INVALID");

    // Rotate: same session row, new secret
    const newSecret = crypto.randomBytes(32).toString("base64url");
    const { rowCount } = await db.query(
        `UPDATE sessions SET token_hash = $2, last_used_at = NOW(), user_agent = COALESCE($3, user_agent), ip = COALESCE($4, ip)
         WHERE id = $1 AND token_hash = $5 AND revoked_at IS NULL`,
        [session.id, sha256(newSecret), userAgent ? userAgent.slice(0, 300) : null, ip || null, hash]
    );
    // Two refreshes raced with the same token: the loser just signs in again
    if (rowCount === 0) throw httpError(401, "Session expired. Please sign in again.", "SESSION_INVALID");

    return {
        accessToken: await signAccessToken({ ...loaded, sessionId: session.id }),
        refreshToken: `${session.id}.${newSecret}`,
        user: publicUser(loaded.user, loaded.org),
    };
}

export async function revokeSession(sessionId) {
    if (!sessionId) return;
    await db.query("UPDATE sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL", [sessionId]);
    await redis.set(revokedSessionKey(sessionId), "1", { EX: ACCESS_TOKEN_TTL_SEC });
}

/** Signs a user out everywhere, optionally keeping one session (e.g. the one changing the password). */
export async function revokeAllSessions(userId, _reason, { exceptSessionId } = {}) {
    const { rows } = await db.query(
        `UPDATE sessions SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2::uuid) RETURNING id`,
        [userId, exceptSessionId || null]);
    const multi = redis.multi();
    for (const r of rows) multi.set(revokedSessionKey(r.id), "1", { EX: ACCESS_TOKEN_TTL_SEC });
    await multi.exec();
}

/**
 * Used by the auth middleware on every request.
 * "revoked": the session is over (sign in again).
 * "stale":   the session is fine but the token's role/workspace is out of date (refresh it).
 */
export async function accessTokenState(payload) {
    if (!payload.sid) return "revoked"; // tokens from before sessions existed
    const [sessionRevoked, av] = await redis.mGet([revokedSessionKey(payload.sid), accessVersionKey(payload.userId)]);
    if (sessionRevoked) return "revoked";
    if ((Number(av) || 0) !== (payload.av || 0)) return "stale";
    return "ok";
}

/** Revokes this user's sessions that are signed in to one workspace (they were removed from it). */
export async function revokeOrgSessions(userId, orgId) {
    const { rows } = await db.query(
        `UPDATE sessions SET revoked_at = NOW()
         WHERE user_id = $1 AND org_id = $2 AND revoked_at IS NULL RETURNING id`, [userId, orgId]);
    const multi = redis.multi();
    for (const r of rows) multi.set(revokedSessionKey(r.id), "1", { EX: ACCESS_TOKEN_TTL_SEC });
    await multi.exec();
}

/** Makes all of a user's current access tokens stale right now, so their next request picks up a new role. */
export async function revokeUserAccessTokens(userId) {
    await redis.incr(accessVersionKey(userId));
}

export function refreshCookieOptions() {
    const secure = process.env.COOKIE_SECURE
        ? process.env.COOKIE_SECURE === "true"
        : process.env.NODE_ENV === "production";
    return {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/api/auth",
        maxAge: REFRESH_TOKEN_TTL_SEC * 1000,
    };
}
