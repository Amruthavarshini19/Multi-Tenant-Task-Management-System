import crypto from "crypto";
import { captureError } from "../utils/monitoring.js";

// Gives every request an ID that appears in logs and in 5xx responses,
// so a user's bug report can be matched to the server log line.
export const requestId = (req, res, next) => {
    req.id = req.headers["x-request-id"]?.toString().slice(0, 64) || crypto.randomUUID();
    res.setHeader("X-Request-Id", req.id);
    next();
};

// Postgres errors that are really bad input, not server faults
const PG_CLIENT_ERRORS = {
    "22P02": [400, "Invalid ID or value"],         // invalid_text_representation (bad uuid etc.)
    "22007": [400, "Invalid date"],                 // invalid_datetime_format
    "22008": [400, "Invalid date"],                 // datetime_field_overflow
    "23502": [400, "A required field is missing"],  // not_null_violation
    "23503": [400, "Referenced record does not exist"], // foreign_key_violation
    "23505": [409, "That already exists"],          // unique_violation
    "23514": [400, "Invalid value"],                // check_violation
};

export const errorHandler = (err, req, res, _next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.message;

    const pg = typeof err.code === "string" && PG_CLIENT_ERRORS[err.code];
    if (pg && !err.status) [status, message] = pg;
    if (err.type === "entity.parse.failed") [status, message] = [400, "Request body is not valid JSON"];

    if (status >= 500) {
        console.error(`[${req.id}] ${req.method} ${req.originalUrl} →`, err);
        captureError(err, { req });
        // Never send internal details (SQL, stack traces, hostnames) to the browser
        return res.status(status).json({ error: "Something went wrong. Please try again.", requestId: req.id });
    }

    res.status(status).json({
        error: message || "Request failed",
        // App-defined codes like EMAIL_NOT_VERIFIED (never database error codes)
        code: typeof err.code === "string" && /^[A-Z][A-Z_]+$/.test(err.code) ? err.code : undefined,
    });
};

// Async route wrapper to catch promise rejections and pass to errorHandler
export const asyncWrap = (fn) => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
};
