import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { tenantScope } from "../../middlewares/tenantScope.js";
import { authorize } from "../../middlewares/rbac.js";
import { db } from "../../config/db.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { httpError } from "../../utils/http.js";

const auditRouter = Router();
auditRouter.use(authenticate, tenantScope, authorize("admin"));

/** Builds the WHERE clause shared by the list and the CSV export. */
function filters(req) {
    const params = [req.tenantId];
    const where = ["a.org_id = $1"];
    const { action, q, from, to } = req.query;
    if (action) {
        // "task" matches task.created/updated/deleted; "task.created" matches exactly
        params.push(String(action).includes(".") ? String(action) : `${action}.%`);
        where.push(`a.action LIKE $${params.length}`);
    }
    if (q) {
        params.push(`%${String(q).slice(0, 100).replace(/[\\%_]/g, (c) => "\\" + c)}%`);
        where.push(`(u.email ILIKE $${params.length} OR a.action ILIKE $${params.length} OR a.diff::text ILIKE $${params.length})`);
    }
    for (const [val, op] of [[from, ">="], [to, "<"]]) {
        if (!val) continue;
        const d = new Date(val);
        if (isNaN(d)) throw httpError(400, "Invalid date filter");
        // "to" is inclusive of that whole day
        if (op === "<" && /^\d{4}-\d{2}-\d{2}$/.test(val)) d.setUTCDate(d.getUTCDate() + 1);
        params.push(d.toISOString());
        where.push(`a.created_at ${op} $${params.length}`);
    }
    return { params, where };
}

const SELECT = `
    SELECT a.id, a.action, a.entity_type, a.entity_id, a.diff, a.created_at,
           a.actor_id, u.email AS actor_email, m.role AS actor_role,
           t.title AS task_title
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_id
    LEFT JOIN memberships m ON m.user_id = a.actor_id AND m.org_id = a.org_id
    LEFT JOIN tasks t ON a.entity_type = 'task' AND t.id = a.entity_id`;

// Newest first, 50 at a time. Pass ?cursor= from the previous page for the next one.
auditRouter.get("/", asyncWrap(async (req, res) => {
    const { params, where } = filters(req);
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    if (req.query.cursor) {
        const [ts, id] = Buffer.from(String(req.query.cursor), "base64url").toString().split("|");
        if (!ts || !id || isNaN(new Date(ts))) throw httpError(400, "Invalid cursor");
        params.push(ts, id);
        where.push(`(a.created_at, a.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    const { rows } = await db.query(
        `${SELECT} WHERE ${where.join(" AND ")} ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit + 1}`, params);
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    const nextCursor = rows.length > limit
        ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString("base64url") : null;
    res.json({ items, nextCursor });
}));

const csvCell = (v) => {
    if (v === null || v === undefined) return "";
    let s = typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : v instanceof Date ? v.toISOString() : String(v);
    // Stop spreadsheet apps from running cell contents as formulas
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Same filters as the list, as a CSV download (up to 10,000 rows)
auditRouter.get("/export.csv", asyncWrap(async (req, res) => {
    const { params, where } = filters(req);
    const { rows } = await db.query(
        `${SELECT} WHERE ${where.join(" AND ")} ORDER BY a.created_at DESC, a.id DESC LIMIT 10000`, params);
    const header = ["time", "actor", "actor_role", "action", "entity_type", "entity_id", "task_title", "details"];
    const lines = rows.map((r) => [r.created_at, r.actor_email, r.actor_role, r.action, r.entity_type,
        r.entity_id, r.task_title, r.diff].map(csvCell).join(","));
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send("\uFEFF" + [header.join(","), ...lines].join("\r\n"));
}));

export { auditRouter };
