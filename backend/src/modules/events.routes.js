import { Router } from "express";
import { authenticate } from "../middlewares/auth.js";
import { accessTokenState } from "./auth/session.service.js";
import { eventStream } from "../utils/events.js";

const eventsRouter = Router();

eventsRouter.get("/", authenticate, (req, res, next) => {
    eventStream(req, res, { stillValid: async () => (await accessTokenState(req.user)) === "ok" }).catch(next);
});

export { eventsRouter };
