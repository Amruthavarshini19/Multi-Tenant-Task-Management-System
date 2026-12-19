import { Router } from "express";
import bcrypt from "bcryptjs";
import { authenticate } from "../../middlewares/auth.js";
import { authorize } from "../../middlewares/rbac.js";
import { db } from "../../config/db.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { revokeAllSessions } from "../auth/session.service.js";
import { listMembers, changeRole, removeMember } from "./members.service.js";
import { httpError, isUuid } from "../../utils/http.js";
import { assertNotDemo } from "../demo/demo.service.js";

const userRouter = Router();
userRouter.use(authenticate);

// Current user's profile, in the current workspace
userRouter.get("/me", asyncWrap(async (req, res) => {
    const { rows: [me] } = await db.query(
        `SELECT u.id, u.email, u.notify_email, u.created_at, (u.password IS NOT NULL) AS has_password,
                m.role, m.org_id
         FROM users u JOIN memberships m ON m.user_id = u.id AND m.org_id = $2
         WHERE u.id = $1`, [req.user.userId, req.user.orgId]);
    if (!me) throw httpError(404, "User not found");
    res.json(me);
}));

// Personal settings
userRouter.patch("/me", asyncWrap(async (req, res) => {
    const { notifyEmail } = req.body;
    if (typeof notifyEmail !== "boolean") throw httpError(400, "notifyEmail must be true or false");
    await db.query("UPDATE users SET notify_email = $2 WHERE id = $1", [req.user.userId, notifyEmail]);
    res.json({ notify_email: notifyEmail });
}));

// Members of the current workspace
userRouter.get("/", asyncWrap(async (req, res) => {
    res.json(await listMembers(req.user.orgId));
}));

// Admin: change someone's role
userRouter.patch("/:id/role", authorize("admin"), asyncWrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpError(400, "Invalid user ID");
    res.json(await changeRole({ orgId: req.user.orgId, actorId: req.user.userId, userId: req.params.id, role: req.body.role }));
}));

// Admin: remove someone from the workspace
userRouter.delete("/:id", authorize("admin"), asyncWrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpError(400, "Invalid user ID");
    if (req.params.id === req.user.userId)
        throw httpError(400, "To leave the workspace yourself, use Leave workspace in Settings");
    await removeMember({ orgId: req.user.orgId, actorId: req.user.userId, userId: req.params.id });
    res.status(204).send();
}));

// Any signed-in user: change password (other devices are signed out)
userRouter.put("/password", asyncWrap(async (req, res) => {
    await assertNotDemo(req.user.userId, "Setting a password");
    const { currentPassword, newPassword } = req.body;
    const { rows: [user] } = await db.query("SELECT password FROM users WHERE id = $1", [req.user.userId]);
    if (!user) throw httpError(404, "User not found");

    // Google-only accounts have no password yet and can set one
    if (user.password && !(currentPassword && await bcrypt.compare(String(currentPassword), user.password)))
        throw httpError(401, "Incorrect current password");
    if (!newPassword || String(newPassword).length < 8)
        throw httpError(400, "New password must be at least 8 characters");

    const hash = await bcrypt.hash(String(newPassword), 12);
    await db.query("UPDATE users SET password = $1 WHERE id = $2", [hash, req.user.userId]);
    await revokeAllSessions(req.user.userId, "password change", { exceptSessionId: req.user.sid });
    res.json({ message: "Password updated. Other devices have been signed out." });
}));

export { userRouter };
