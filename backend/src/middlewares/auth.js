import jwt from "jsonwebtoken";
import { accessTokenState } from "../modules/auth/session.service.js";

export const authenticate = async (req, res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer "))
        return res.status(401).json({ error: "Missing token", code: "TOKEN_MISSING" });

    let payload;
    try {
        payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    } catch (e) {
        const expired = e.name === "TokenExpiredError";
        return res.status(401).json({
            error: expired ? "Session expired" : "Invalid token",
            code: expired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
        });
    }

    try {
        // Logged-out sessions are rejected immediately; tokens with an outdated
        // role (changed by an admin) must be refreshed first
        const state = await accessTokenState(payload);
        if (state === "revoked")
            return res.status(401).json({ error: "Session ended. Please sign in again.", code: "TOKEN_REVOKED" });
        if (state === "stale")
            return res.status(401).json({ error: "Your access changed. Refreshing…", code: "TOKEN_STALE" });
    } catch (e) {
        // Fail closed: if we can't check revocation, don't let the request through
        console.error("Revocation check failed:", e.message);
        return res.status(503).json({ error: "Service temporarily unavailable. Please try again." });
    }

    req.user = payload; // { userId, orgId, orgName, role, sid }
    next();
};
