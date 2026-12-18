import bcrypt from "bcryptjs";
import crypto from "crypto";
import { db } from "../../config/db.js";
import { redis } from "../../config/redis.js";
import {
    assertDeliverableEmail, normalizeEmail, newVerificationToken, plausibilityProblem,
    sendVerificationEmail, sendPasswordResetEmail,
} from "../../utils/email.js";
import { createSession, revokeSession, revokeAllSessions } from "./session.service.js";
import { loginFailures } from "../../middlewares/rateLimits.js";
import { setUpNewWorkspace } from "../projects/onboarding.js";

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

export async function register({ orgName, email, password }) {
    orgName = String(orgName || "").trim();
    if (!orgName) throw httpError(400, "Organization name is required");
    if (!password || String(password).length < 8)
        throw httpError(400, "Password must be at least 8 characters");

    // Format, domain and MX checks: only real, deliverable addresses
    email = await assertDeliverableEmail(email);

    const { rows: [taken] } = await db.query("SELECT id FROM users WHERE email=$1", [email]);
    if (taken) throw httpError(409, "An account with this email already exists");

    // Create org + first admin user atomically. The account stays inactive until
    // the email link is clicked; if the email can't be sent, nothing is saved.
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        const { rows: [org] } = await client.query(
            "INSERT INTO organizations(name, slug) VALUES($1,$2) RETURNING *",
            [orgName, orgName.toLowerCase().replace(/\s+/g, "-")]
        );
        const hash = await bcrypt.hash(password, 12);
        const { token, expires } = newVerificationToken();
        const { rows: [user] } = await client.query(
            `INSERT INTO users(org_id, email, password, role, email_verified, verify_token, verify_token_expires)
             VALUES($1,$2,$3,'admin',FALSE,$4,$5) RETURNING id`,
            [org.id, email, hash, token, expires]
        );
        await client.query("INSERT INTO memberships(user_id, org_id, role) VALUES($1,$2,'admin')", [user.id, org.id]);
        await setUpNewWorkspace(client, { orgId: org.id, userId: user.id });
        await sendVerificationEmail(email, token);
        await client.query("COMMIT");
        return { message: "Check your inbox to verify your email address.", email };
    } catch (e) {
        await client.query("ROLLBACK");
        if (e.code === "23505") {
            throw httpError(409, e.constraint?.includes("email")
                ? "An account with this email already exists"
                : "An organization with this name already exists. Please choose another name");
        }
        throw e;
    } finally {
        client.release();
    }
}

export async function login({ email, password }, meta) {
    email = normalizeEmail(email);
    if (await loginFailures.isLocked(email))
        throw httpError(429, "Too many failed sign-in attempts for this account. Please wait 15 minutes or reset your password.",
            { code: "ACCOUNT_LOCKED" });
    const { rows: [user] } = await db.query(
        "SELECT * FROM users WHERE email=$1", [email]);
    if (!user || !user.password || !password || !await bcrypt.compare(String(password), user.password)) {
        await loginFailures.record(email);
        throw httpError(401, "Invalid credentials");
    }
    await loginFailures.clear(email);
    // Accounts created before email checks existed may have fake addresses
    if (plausibilityProblem(user.email))
        throw httpError(403, "This account doesn't use a real email address, so it can't sign in. Please sign up again with a real email.");
    if (!user.email_verified)
        throw httpError(403, "Please verify your email address before signing in. Check your inbox for the link.",
            { code: "EMAIL_NOT_VERIFIED" });
    return await createSession(user.id, meta);
}

// ── Email verification ───────────────────────────────────────────────────────
export async function verifyEmail(email, token) {
    email = normalizeEmail(email);
    const { rows: [user] } = await db.query(
        "SELECT id, email_verified, verify_token, verify_token_expires FROM users WHERE email=$1", [email]);
    if (user?.email_verified) return { alreadyVerified: true };
    if (!user || !token || user.verify_token !== token)
        throw httpError(400, "This verification link is invalid. Please request a new one.");
    if (new Date() > new Date(user.verify_token_expires))
        throw httpError(400, "This verification link has expired. Please request a new one.");
    await db.query(
        "UPDATE users SET email_verified=TRUE, verify_token=NULL, verify_token_expires=NULL WHERE id=$1",
        [user.id]);
    return { alreadyVerified: false };
}

export async function resendVerification(email) {
    email = normalizeEmail(email);
    const { rows: [user] } = await db.query(
        "SELECT id, email_verified FROM users WHERE email=$1", [email]);
    // Respond the same way whether or not the account exists (no enumeration)
    if (!user || user.email_verified) return;
    // Throttle: one resend per minute per address
    if (!(await redis.set(`resend:${email}`, "1", { NX: true, EX: 60 }))) return;
    const { token, expires } = newVerificationToken();
    await db.query("UPDATE users SET verify_token=$1, verify_token_expires=$2 WHERE id=$3",
        [token, expires, user.id]);
    await sendVerificationEmail(email, token);
}

export async function logout(sessionId) {
    await revokeSession(sessionId);
}

// ── Forgot Password ─────────────────────────────────────────────────────────
export async function forgotPassword(email) {
    email = normalizeEmail(email);
    const { rows: [user] } = await db.query(
        "SELECT id FROM users WHERE email = $1", [email]
    );
    // Always respond with success to avoid email enumeration attacks
    if (!user) return;

    // Generate a secure random 32-byte token valid for 1 hour
    const token = crypto.randomBytes(32).toString("hex");
    const expires = new Date(Date.now() + 60 * 60 * 1000);

    await db.query(
        "UPDATE users SET reset_token = $1, reset_token_expires = $2 WHERE id = $3",
        [token, expires, user.id]
    );

    try {
        await sendPasswordResetEmail(email, token);
    } catch (e) {
        // Respond the same way as for unknown addresses (no account enumeration);
        // the failure is in the server log for the admin to fix.
        console.error(`Password reset email to an existing account could not be sent: ${e.message}`);
    }
}

// ── Reset Password ───────────────────────────────────────────────────────────
export async function resetPassword(email, token, newPassword) {
    email = normalizeEmail(email);
    const { rows: [user] } = await db.query(
        "SELECT id, reset_token, reset_token_expires FROM users WHERE email = $1",
        [email]
    );

    if (!user || user.reset_token !== token)
        throw Object.assign(new Error("Invalid or expired reset link"), { status: 400 });

    if (new Date() > new Date(user.reset_token_expires))
        throw Object.assign(new Error("Reset link has expired. Please request a new one."), { status: 400 });

    const hash = await bcrypt.hash(newPassword, 12);
    await db.query(
        // Using the emailed reset link also proves the user owns the inbox
        "UPDATE users SET password = $1, reset_token = NULL, reset_token_expires = NULL, email_verified = TRUE WHERE id = $2",
        [hash, user.id]
    );
    // A password reset signs the account out on every device
    await revokeAllSessions(user.id, "password reset");
}

// Google sign-in: signs in an existing account with the same (Google-verified)
// email, or creates a new organization with this user as its admin.
// Joining an existing organization is only possible through an invite.
export async function oauthCallback({ provider, profile }) {
    const { rows: [existing] } = await db.query(
        "SELECT id FROM users WHERE oauth_sub=$1 AND oauth_provider=$2",
        [profile.id, provider]
    );
    if (existing) return { userId: existing.id };

    // Only accept an email that the provider itself has verified
    const emailObj = profile.emails?.[0];
    const providerVerified = emailObj?.verified === true || emailObj?.verified === "true"
        || profile._json?.email_verified === true;
    if (!emailObj?.value || !providerVerified)
        throw httpError(403, "Your Google account has no verified email address");
    const email = normalizeEmail(emailObj.value);

    // Existing password account with the same email: link Google to it
    const { rows: [byEmail] } = await db.query("SELECT id FROM users WHERE email=$1", [email]);
    if (byEmail) {
        await db.query(
            "UPDATE users SET oauth_provider=$1, oauth_sub=$2, email_verified=TRUE WHERE id=$3",
            [provider, profile.id, byEmail.id]);
        return { userId: byEmail.id };
    }

    const client = await db.connect();
    try {
        await client.query("BEGIN");
        const base = `${profile.displayName || profile.name?.givenName || email.split("@")[0]}'s Workspace`;
        const suffix = crypto.randomBytes(3).toString("hex");
        const { rows: [org] } = await client.query(
            "INSERT INTO organizations(name, slug) VALUES($1,$2) RETURNING id",
            [`${base} ${suffix}`, `${base.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${suffix}`]
        );
        const { rows: [user] } = await client.query(
            `INSERT INTO users (org_id, email, role, oauth_provider, oauth_sub, email_verified)
             VALUES ($1, $2, 'admin', $3, $4, TRUE) RETURNING id`,
            [org.id, email, provider, profile.id]
        );
        await client.query("INSERT INTO memberships(user_id, org_id, role) VALUES($1,$2,'admin')", [user.id, org.id]);
        await setUpNewWorkspace(client, { orgId: org.id, userId: user.id });
        await client.query("COMMIT");
        return { userId: user.id };
    } catch (e) {
        await client.query("ROLLBACK");
        throw e;
    } finally {
        client.release();
    }
}
