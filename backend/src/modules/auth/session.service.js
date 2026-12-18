import crypto from "crypto";
import jwt from "jsonwebtoken";
import { db } from "../../config/db.js";
import { redis } from "../../config/redis.js";

export const ACCESS_TOKEN_TTL_SEC = 15 * 60;            // 15 minutes
export const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 60 * 60;  // 30 days
export const REFRESH_COOKIE = "tf_refresh";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

// Redis keys used by the auth middleware to reject access tokens early:
//   rs:<sessionId>  → session revoked
//   ra:<userId>     → every token issued before this unix time is revoked
const revokedSessionKey = (sid) => `rs:${sid}`;
const revokedAfterKey = (uid) => `ra:${uid}`;

function signAccessToken({ user, org, sessionId }) {
    return jwt.sign(
        { userId: user.id, orgId: org.id, orgName: org.name, role: user.role, sid: sessionId },
        process.env.JWT_SECRET,
        { expiresIn: ACCESS_TOKEN_TTL_SEC }
    );
}

function publicUser(user, org) {
    return { id: user.id, role: user.role, email: user.email, orgId: org.id, orgName: org.name };
}

async function loadUserAndOrg(userId) {
    const { rows: [row] } = await db.query(
        `SELECT u.id, u.email, u.role, u.org_id, u.email_verified, o.name AS org_name
         FROM users u JOIN organizations o ON o.id = u.org_id WHERE u.id = $1`, [userId]);
    if (!row) return null;
    return { user: { id: row.id, email: row.email, role: row.role, email_verified: row.email_verified },
             org: { id: row.org_id, name: row.org_name } };
}

/** Creates a new device session. Returns the access token, the raw refresh token and the user. */
export async function createSession(userId, { userAgent, ip } = {}) {
    const loaded = await loadUserAndOrg(userId);
    if (!loaded) throw httpError(401, "Account not found");
    const secret = crypto.randomBytes(32).toString("base64url");
    const { rows: [session] } = await db.query(
        `INSERT INTO sessions (user_id, org_id, token_hash, user_agent, ip, expires_at)
         VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(secs => $6)) RETURNING id`,
        [loaded.user.id, loaded.org.id, sha256(secret), (userAgent || "").slice(0, 300), ip || null, REFRESH_TOKEN_TTL_SEC]
    );
    return {
        accessToken: signAccessToken({ ...loaded, sessionId: session.id }),
        refreshToken: `${session.id}.${secret}`,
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

    const loaded = await loadUserAndOrg(session.user_id);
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
        accessToken: signAccessToken({ ...loaded, sessionId: session.id }),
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

/** Used by the auth middleware on every request. */
export async function isAccessTokenRevoked(payload) {
    if (!payload.sid) return true; // tokens from before sessions existed
    const [sessionRevoked, revokedAfter] = await redis.mGet([revokedSessionKey(payload.sid), revokedAfterKey(payload.userId)]);
    if (sessionRevoked) return true;
    if (revokedAfter && payload.iat < Number(revokedAfter)) return true;
    return false;
}

/** Invalidates all of a user's current access tokens right now (role change, removal). */
export async function revokeUserAccessTokens(userId) {
    await redis.set(revokedAfterKey(userId), String(Math.floor(Date.now() / 1000)), { EX: ACCESS_TOKEN_TTL_SEC });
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
