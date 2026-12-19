import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import passport from "passport";
import { authRouter } from "./modules/auth/auth.routes.js";
import { taskRouter } from "./modules/tasks/task.routes.js";
import { orgRouter } from "./modules/organizations/org.routes.js";
import { userRouter } from "./modules/users/user.routes.js";
import { auditRouter } from "./modules/audit/audit.routes.js";
import { inviteRouter } from "./modules/invites/invite.routes.js";
import { billingRouter } from "./modules/billing/billing.routes.js";
import { projectRouter } from "./modules/projects/project.routes.js";
import { notificationRouter } from "./modules/notifications/notification.routes.js";
import { eventsRouter } from "./modules/events.routes.js";
import { errorHandler, requestId } from "./middlewares/errorHandler.js";
import { apiLimiter } from "./middlewares/rateLimits.js";
import { db } from "./config/db.js";
import { redis } from "./config/redis.js";

export const app = express();

// The backend always sits behind nginx (one hop). Trusting exactly that hop
// makes req.ip the visitor's real address instead of nginx's.
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));
app.disable("x-powered-by");

app.use(requestId);
app.use(helmet());
// Query strings on sign-in routes carry one-time codes and tokens; never log them
const logPath = (req) => (req.originalUrl.startsWith("/api/auth") ? req.originalUrl.split("?")[0] : req.originalUrl);
if (process.env.NODE_ENV !== "test") {
    // One line per request. JSON in production so log tools can search by field.
    morgan.token("id", (req) => req.id);
    morgan.token("user", (req) => req.user?.userId || "-");
    morgan.token("org", (req) => req.user?.orgId || "-");
    const json = (tokens, req, res) => JSON.stringify({
        time: new Date().toISOString(), level: res.statusCode >= 500 ? "error" : "info", msg: "request",
        requestId: tokens.id(req), method: req.method, path: logPath(req), status: Number(tokens.status(req, res)),
        durationMs: Number(tokens["response-time"](req, res)), ip: req.ip, fwd: process.env.LOG_FORWARDED_CHAIN === "on" ? req.headers["x-forwarded-for"] : undefined, userId: tokens.user(req), orgId: tokens.org(req),
    });
    app.use(morgan(process.env.NODE_ENV === "production" ? json : (tokens, req, res) => `${tokens.id(req)} ${req.ip} ${req.method} ${logPath(req)} ${tokens.status(req, res)} ${tokens["response-time"](req, res)} ms`, {
        skip: (req) => req.path.startsWith("/health") || req.originalUrl.startsWith("/api/events"),
    }));
}
app.use(cookieParser());
app.use(passport.initialize());

// Exact-match origin list (a prefix match would also allow e.g. http://localhost.evil.com)
const allowedOrigins = new Set(
    [process.env.ALLOWED_ORIGIN, process.env.FRONTEND_URL, "http://localhost:5173", "http://localhost:8080"]
        .filter(Boolean).flatMap((o) => o.split(",")).map((o) => o.trim().replace(/\/$/, ""))
);
app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) return callback(null, true);
        callback(Object.assign(new Error("Origin not allowed"), { status: 403 }));
    },
    credentials: true,
}));

app.use(express.json({
    limit: "100kb",
    // Razorpay webhook signatures are computed over the exact bytes received
    verify: (req, _res, buf) => { if (req.originalUrl === "/api/billing/webhook") req.rawBody = buf; },
}));

// Liveness: the process is up
app.get("/health", (_, res) => res.json({ status: "ok" }));
// Readiness: the database and Redis answer (used by Docker's health check)
app.get("/health/ready", async (_req, res) => {
    const check = async (fn) => { try { await fn(); return "ok"; } catch { return "down"; } };
    const [database, cache] = await Promise.all([
        check(() => db.query("SELECT 1")),
        check(() => redis.ping()),
    ]);
    const ok = database === "ok" && cache === "ok";
    res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "degraded", database, redis: cache });
});

// Live updates stream (one long request; not counted by the rate limiter)
app.use("/api/events", eventsRouter);
app.use("/api", apiLimiter);
app.use("/api/auth", authRouter);
app.use("/api/orgs", orgRouter);
app.use("/api/users", userRouter);
app.use("/api/tasks", taskRouter);
app.use("/api/audit", auditRouter);
app.use("/api/invites", inviteRouter);
app.use("/api/billing", billingRouter);
app.use("/api/projects", projectRouter);
app.use("/api/notifications", notificationRouter);

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use(errorHandler);
