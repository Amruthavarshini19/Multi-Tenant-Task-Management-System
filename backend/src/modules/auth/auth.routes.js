import { Router } from "express";
import crypto from "crypto";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import * as authController from "./auth.controller.js";
import { oauthCallback } from "./auth.service.js";
import { createSession, refreshCookieOptions, REFRESH_COOKIE } from "./session.service.js";
import { authLimiter, strictLimiter, demoLimiter } from "../../middlewares/rateLimits.js";
import { authenticate } from "../../middlewares/auth.js";

const authRouter = Router();

authRouter.post("/register", strictLimiter, authController.register);
authRouter.post("/login", authLimiter, authController.login);
authRouter.post("/demo", demoLimiter, authController.demo);
authRouter.post("/refresh", authController.refresh);
authRouter.post("/logout", authController.logout);
authRouter.post("/switch-org", authenticate, authController.switchOrg);
authRouter.post("/forgot-password", strictLimiter, authController.forgotPassword);
authRouter.post("/reset-password", authLimiter, authController.resetPassword);
authRouter.post("/verify-email", authLimiter, authController.verifyEmail);
authRouter.post("/resend-verification", strictLimiter, authController.resendVerification);

// ── Google sign-in ───────────────────────────────────────────────────────────
const OAUTH_STATE_COOKIE = "tf_oauth_state";
const googleConfigured = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET &&
    !process.env.GOOGLE_CLIENT_ID.startsWith("your-")
);
const frontendUrl = () => process.env.FRONTEND_URL || "http://localhost:5173";

if (googleConfigured) {
    passport.use(new GoogleStrategy({
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: process.env.GOOGLE_CALLBACK_URL,
    }, async (_accessToken, _refreshToken, profile, done) => {
        try {
            done(null, await oauthCallback({ provider: "google", profile }));
        } catch (err) {
            done(err);
        }
    }));
}

authRouter.get("/google", authLimiter, (req, res, next) => {
    if (!googleConfigured) return res.redirect(`${frontendUrl()}/auth?error=google_unavailable`);
    // CSRF protection: a random value in a short-lived cookie must come back in `state`
    const state = crypto.randomBytes(24).toString("base64url");
    res.cookie(OAUTH_STATE_COOKIE, state, {
        ...refreshCookieOptions(), path: "/api/auth/google", maxAge: 10 * 60 * 1000,
    });
    passport.authenticate("google", { scope: ["profile", "email"], state, session: false })(req, res, next);
});

authRouter.get("/google/callback", authLimiter, (req, res, next) => {
    const fail = (reason) => res.redirect(`${frontendUrl()}/auth?error=${reason}`);
    if (!googleConfigured) return fail("google_unavailable");

    const expected = req.cookies?.[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, { path: "/api/auth/google" });
    const got = String(req.query.state || "");
    if (!expected || expected.length !== got.length ||
        !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got))) {
        return fail("google_state");
    }

    passport.authenticate("google", { session: false }, async (err, result) => {
        if (err || !result) {
            if (err) console.error("Google sign-in failed:", err.message);
            return fail(err?.status === 403 ? "google_unverified" : "google_failed");
        }
        try {
            const session = await createSession(result.userId, { userAgent: req.get("user-agent"), ip: req.ip });
            // No tokens in the URL: the frontend exchanges the cookie for an access token
            res.cookie(REFRESH_COOKIE, session.refreshToken, refreshCookieOptions());
            res.redirect(`${frontendUrl()}/auth/callback`);
        } catch (e) {
            next(e);
        }
    })(req, res, next);
});

export { authRouter };
