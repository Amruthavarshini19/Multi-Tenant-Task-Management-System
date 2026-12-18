import { db } from "../config/db.js";
import { redis } from "../config/redis.js";

// Live updates. Events are tiny "something changed" signals (no task content):
// browsers refetch with their own permissions. Redis pub/sub carries them
// between backend instances.
const CHANNEL = "taskflow:events";
const connections = new Set(); // { userId, orgId, role, send(event) }
let subscriber = null;

async function ensureSubscriber() {
    if (subscriber) return;
    subscriber = redis.duplicate();
    subscriber.on("error", (e) => console.error("Event subscriber error:", e.message));
    await subscriber.connect();
    await subscriber.subscribe(CHANNEL, (message) => {
        let evt;
        try { evt = JSON.parse(message); } catch { return; }
        for (const c of connections) {
            if (evt.userId && c.userId !== evt.userId) continue;
            if (evt.orgId && c.orgId !== evt.orgId) continue;
            // Private projects: only the people who can see them
            if (evt.allowed && c.role !== "admin" && !evt.allowed.includes(c.userId)) continue;
            c.send(evt.payload);
        }
    });
}

function publish(evt) {
    redis.publish(CHANNEL, JSON.stringify(evt)).catch((e) => console.error("Event publish failed:", e.message));
}

/** Something about a task changed: tell everyone in the workspace who can see its project. */
export function publishTaskEvent(user, task, type) {
    (async () => {
        const { rows: [p] } = await db.query("SELECT is_private FROM projects WHERE id = $1", [task.project_id]);
        let allowed;
        if (p?.is_private) {
            const { rows } = await db.query("SELECT user_id FROM project_members WHERE project_id = $1", [task.project_id]);
            allowed = rows.map((r) => r.user_id);
        }
        publish({ orgId: task.org_id || user.orgId, allowed,
            payload: { type, projectId: task.project_id, taskId: task.id, by: user.userId } });
    })().catch((e) => console.error("Task event failed:", e.message));
}

/** A notification for one person. */
export function publishUserEvent(userId, payload) {
    publish({ userId, payload });
}

/** Structural changes (projects, columns, members): everyone in the workspace refetches. */
export function publishOrgEvent(orgId, payload) {
    publish({ orgId, payload });
}

/** GET /api/events: a Server-Sent Events stream for the signed-in user. */
export async function eventStream(req, res, { stillValid }) {
    await ensureSubscriber();
    res.set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no", // tell nginx not to buffer
    });
    res.flushHeaders();
    res.write("retry: 5000\n\n");

    const conn = {
        userId: req.user.userId, orgId: req.user.orgId, role: req.user.role,
        send: (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`),
    };
    connections.add(conn);

    // Heartbeat keeps proxies from closing an idle stream; it also ends the
    // stream once the session is revoked or the access token expires, so the
    // browser reconnects with a fresh token.
    const expiresAt = (req.user.exp || 0) * 1000;
    const timer = setInterval(async () => {
        if (Date.now() >= expiresAt || !(await stillValid().catch(() => false))) return res.end();
        res.write(": ping\n\n");
    }, 25_000);

    req.on("close", () => {
        clearInterval(timer);
        connections.delete(conn);
    });
}

export const liveConnectionCount = () => connections.size;

/** Closes the Redis subscriber (shutdown and tests). */
export async function closeEvents() {
    const s = subscriber;
    subscriber = null;
    if (s) await s.quit().catch(() => {});
}
