import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { authorize } from "../../middlewares/rbac.js";
import { db } from "../../config/db.js";
import bcrypt from "bcryptjs";
import { assertDeliverableEmail, newVerificationToken, sendInviteEmail } from "../../utils/email.js";
import { createAuditEntry } from "../audit/audit.service.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { revokeAllSessions } from "../auth/session.service.js";

const userRouter = Router();
userRouter.use(authenticate);

// Get current user profile
userRouter.get("/me", async (req, res, next) => {
    try {
        const { rows } = await db.query(
            "SELECT id, email, role, org_id, created_at FROM users WHERE id = $1",
            [req.user.userId]
        );
        if (!rows[0]) return res.status(404).json({ error: "User not found" });
        res.json(rows[0]);
    } catch (e) {
        next(e);
    }
});

// List users in org
userRouter.get("/", asyncWrap(async (req, res) => {
    const { rows } = await db.query("SELECT id, email, role, email_verified, created_at FROM users WHERE org_id = $1 ORDER BY created_at", [req.user.orgId]);
    res.json(rows);
}));

// Admin ONLY: create new user (invite). The member must confirm their email
// via the link we send before they can sign in.
userRouter.post("/invite", authorize("admin"), async (req, res, next) => {
    const client = await db.connect();
    try {
        const { role, password } = req.body;
        if (!password || String(password).length < 8)
            return res.status(400).json({ error: "Temporary password must be at least 8 characters" });
        if (role && !["admin", "member"].includes(role))
            return res.status(400).json({ error: "Role must be admin or member" });

        const email = await assertDeliverableEmail(req.body.email);
        const hash = await bcrypt.hash(String(password), 12);
        const { token, expires } = newVerificationToken();

        await client.query("BEGIN");
        const { rows: [user] } = await client.query(
            `INSERT INTO users (org_id, email, password, role, email_verified, verify_token, verify_token_expires)
             VALUES ($1, $2, $3, $4, FALSE, $5, $6) RETURNING id, email, role, email_verified`,
            [req.user.orgId, email, hash, role || "member", token, expires]
        );
        // If the invite email can't be delivered, the member isn't created
        await sendInviteEmail(email, token, req.user.orgName || "your organization");
        await client.query("COMMIT");

        await createAuditEntry({
            orgId: req.user.orgId, actorId: req.user.userId, action: "user.invited",
            entityType: "user", entityId: user.id, diff: { email: user.email, role: user.role }
        });
        res.status(201).json(user);
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        if (e.code === '23505') {
            res.status(409).json({ error: "User with this email already exists" });
        } else {
            next(e);
        }
    } finally {
        client.release();
    }
});

// Any Authenticated User: Update Password
userRouter.put("/password", async (req, res, next) => {
    try {
        const { currentPassword, newPassword } = req.body;
        
        // Ensure user is not an OAuth only user (they don't have passwords initialized)
        const { rows } = await db.query("SELECT password FROM users WHERE id = $1", [req.user.userId]);
        const user = rows[0];
        
        if (!user) return res.status(404).json({ error: "User not found" });
        
        if (user.password) {
            const isValid = await bcrypt.compare(currentPassword, user.password);
            if (!isValid) return res.status(401).json({ error: "Incorrect current password" });
        }

        if (!newPassword || String(newPassword).length < 8)
            return res.status(400).json({ error: "New password must be at least 8 characters" });
        const hash = await bcrypt.hash(String(newPassword), 12);

        await db.query("UPDATE users SET password = $1 WHERE id = $2", [hash, req.user.userId]);
        // Sign out every other device; this one stays signed in
        await revokeAllSessions(req.user.userId, "password change", { exceptSessionId: req.user.sid });

        res.json({ message: "Password updated. Other devices have been signed out." });
    } catch (e) {
        next(e);
    }
});

export { userRouter };
