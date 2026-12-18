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
import { errorHandler, requestId } from "./middlewares/errorHandler.js";
import { apiLimiter } from "./middlewares/rateLimits.js";

export const app = express();

// The backend always sits behind nginx (one hop). Trusting exactly that hop
// makes req.ip the visitor's real address instead of nginx's.
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));
app.disable("x-powered-by");

app.use(requestId);
app.use(helmet());
if (process.env.NODE_ENV !== "test") {
    morgan.token("id", (req) => req.id);
    app.use(morgan(":id :remote-addr :method :url :status :response-time ms"));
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

app.use(express.json({ limit: "100kb" }));

app.get("/health", (_, res) => res.json({ status: "ok" }));

app.use("/api", apiLimiter);
app.use("/api/auth", authRouter);
app.use("/api/orgs", orgRouter);
app.use("/api/users", userRouter);
app.use("/api/tasks", taskRouter);
app.use("/api/audit", auditRouter);
app.use("/api/invites", inviteRouter);

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use(errorHandler);
