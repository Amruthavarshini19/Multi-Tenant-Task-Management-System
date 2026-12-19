import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { authorize } from "../../middlewares/rbac.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { authLimiter, strictLimiter } from "../../middlewares/rateLimits.js";
import { isUuid, httpError } from "../../utils/http.js";
import { createSession } from "../auth/session.service.js";
import { sendSession, meta } from "../auth/auth.controller.js";
import * as invites from "./invite.service.js";
import { assertCanAddMember } from "../billing/plans.js";
import { assertNotDemo } from "../demo/demo.service.js";

const inviteRouter = Router();

// Public: the accept-invite page
inviteRouter.get("/lookup", authLimiter, asyncWrap(async (req, res) => {
    res.json(await invites.describeInvite(req.query.token));
}));

inviteRouter.post("/accept", authLimiter, asyncWrap(async (req, res) => {
    const { userId, orgId } = await invites.acceptInvite({ token: req.body.token, password: req.body.password });
    sendSession(res, await createSession(userId, meta(req), { orgId }));
}));

// Admin only below
inviteRouter.use(authenticate, authorize("admin"));

inviteRouter.get("/", asyncWrap(async (req, res) => {
    res.json(await invites.listInvites(req.user.orgId));
}));

inviteRouter.post("/", strictLimiter, asyncWrap(async (req, res) => {
    await assertNotDemo(req.user.userId, "Inviting people by email");
    const invite = await invites.createInvite({
        orgId: req.user.orgId, orgName: req.user.orgName, actorId: req.user.userId,
        email: req.body.email, role: req.body.role,
        beforeCreate: () => assertCanAddMember(req.user.orgId),
    });
    res.status(201).json(invite);
}));

inviteRouter.delete("/:id", asyncWrap(async (req, res) => {
    if (!isUuid(req.params.id)) throw httpError(400, "Invalid invitation ID");
    await invites.revokeInvite({ orgId: req.user.orgId, actorId: req.user.userId, inviteId: req.params.id });
    res.status(204).send();
}));

export { inviteRouter };
