import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import * as notifications from "./notification.service.js";

const notificationRouter = Router();
notificationRouter.use(authenticate);

notificationRouter.get("/", asyncWrap(async (req, res) => {
    res.json(await notifications.listNotifications(req.user, req.query));
}));

notificationRouter.post("/read", asyncWrap(async (req, res) => {
    await notifications.markRead(req.user, req.body || {});
    res.json(await notifications.listNotifications(req.user, { limit: 30 }));
}));

export { notificationRouter };
