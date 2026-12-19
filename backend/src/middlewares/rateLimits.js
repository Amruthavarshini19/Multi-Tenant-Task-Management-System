import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { redis } from "../config/redis.js";

// Counters live in Redis so they survive restarts and are shared if you run
// more than one backend container.
const store = (prefix) => new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (...args) => redis.sendCommand(args),
});

const tooMany = (message) => (_req, res) =>
    res.status(429).json({ error: message, code: "RATE_LIMITED" });

const isTest = process.env.NODE_ENV === "test";
const limiter = (opts) => isTest ? (_req, _res, next) => next() : rateLimit({
    standardHeaders: "draft-7",
    legacyHeaders: false,
    passOnStoreError: true, // if Redis hiccups, don't block every request
    ...opts,
});

// Everything under /api: generous, per signed-in user (or per IP when signed out)
export const apiLimiter = limiter({
    windowMs: 15 * 60 * 1000,
    limit: 1500,
    store: store("api"),
    keyGenerator: (req) => req.user?.userId || ipKeyGenerator(req.ip),
    handler: tooMany("Too many requests. Please slow down and try again shortly."),
});

// Login, password reset, email verification, Google sign-in: per IP
export const authLimiter = limiter({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    store: store("auth"),
    handler: tooMany("Too many attempts. Please wait a few minutes and try again."),
});

// Actions that send email (sign-up, forgot password, resend link): per IP
// New demo workspaces: generous for a shared office network, but bounded
export const demoLimiter = limiter({
    windowMs: 60 * 60 * 1000,
    limit: 20,
    store: store("demo"),
    handler: tooMany("Too many demo workspaces from your network. Please try again in an hour."),
});

export const strictLimiter = limiter({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    store: store("mail"),
    handler: tooMany("Too many requests from your network. Please try again in an hour."),
});

// Failed logins per email address, so one account can't be brute-forced from many IPs
export const loginFailures = {
    key: (email) => `lf:${String(email || "").toLowerCase()}`,
    max: 10,
    windowSec: 15 * 60,
    async isLocked(email) {
        const n = Number(await redis.get(this.key(email)) || 0);
        return n >= this.max;
    },
    async record(email) {
        const k = this.key(email);
        const n = await redis.incr(k);
        if (n === 1) await redis.expire(k, this.windowSec);
    },
    async clear(email) {
        await redis.del(this.key(email));
    },
};
