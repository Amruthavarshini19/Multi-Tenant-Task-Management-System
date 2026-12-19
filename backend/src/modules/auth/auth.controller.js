import * as authService from "./auth.service.js";
import { refreshSession, switchSessionOrg, refreshCookieOptions, REFRESH_COOKIE } from "./session.service.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { startDemo } from "../demo/demo.service.js";

const meta = (req) => ({ userAgent: req.get("user-agent"), ip: req.ip });

// The refresh token lives only in an httpOnly cookie that page scripts can't read.
// The access token is returned in the body and kept in memory by the frontend.
const sendSession = (res, { accessToken, refreshToken, user }, status = 200) => {
    res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions());
    res.status(status).json({ accessToken, user });
};

const clearRefreshCookie = (res) => {
    const { maxAge, ...opts } = refreshCookieOptions();
    res.clearCookie(REFRESH_COOKIE, opts);
};

export const register = asyncWrap(async (req, res) => {
    const result = await authService.register(req.body);
    res.status(201).json(result);
});

export const verifyEmail = asyncWrap(async (req, res) => {
    const { email, token } = req.body;
    if (!email || !token) return res.status(400).json({ error: "Email and token are required" });
    const { alreadyVerified } = await authService.verifyEmail(email, token);
    res.json({ message: alreadyVerified ? "Your email is already verified." : "Email verified. You can now sign in." });
});

export const resendVerification = asyncWrap(async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email is required" });
    await authService.resendVerification(email);
    res.json({ message: "If that account needs verifying, a new link has been sent." });
});

// One click: a fresh, private demo workspace (deleted after a day)
export const demo = asyncWrap(async (req, res) => {
    sendSession(res, await startDemo(meta(req)), 201);
});

export const login = asyncWrap(async (req, res) => {
    const session = await authService.login(req.body, meta(req));
    sendSession(res, session);
});

export const refresh = asyncWrap(async (req, res) => {
    try {
        const session = await refreshSession(req.cookies?.[REFRESH_COOKIE], meta(req));
        sendSession(res, session);
    } catch (e) {
        if (e.status === 401) clearRefreshCookie(res);
        throw e;
    }
});

export const logout = asyncWrap(async (req, res) => {
    // Works with either the refresh cookie or a still-valid access token
    const fromCookie = String(req.cookies?.[REFRESH_COOKIE] || "").split(".")[0];
    const sessionId = /^[0-9a-f-]{36}$/i.test(fromCookie) ? fromCookie : req.user?.sid;
    if (sessionId) await authService.logout(sessionId);
    clearRefreshCookie(res);
    res.json({ message: "Logged out" });
});

export const switchOrg = asyncWrap(async (req, res) => {
    const { orgId } = req.body;
    if (!orgId) return res.status(400).json({ error: "orgId is required" });
    const session = await switchSessionOrg({ sessionId: req.user.sid, userId: req.user.userId, orgId });
    sendSession(res, session);
});

export const forgotPassword = asyncWrap(async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email is required" });
    await authService.forgotPassword(email);
    // Always return success to prevent email enumeration
    res.json({ message: "If that email exists, a reset link has been sent." });
});

export const resetPassword = asyncWrap(async (req, res) => {
    const { email, token, newPassword } = req.body;
    if (!email || !token || !newPassword)
        return res.status(400).json({ error: "Email, token, and newPassword are required" });
    if (newPassword.length < 8)
        return res.status(400).json({ error: "Password must be at least 8 characters" });
    await authService.resetPassword(email, token, newPassword);
    res.json({ message: "Password reset successfully. You can now log in." });
});

export { sendSession, meta };
