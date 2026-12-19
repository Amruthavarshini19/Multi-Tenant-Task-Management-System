import { redis } from "../config/redis.js";
import { cleanUpDemos } from "../modules/demo/demo.service.js";

/** Hourly: deletes expired demo workspaces. A Redis lock keeps it to one instance. */
export function startDemoCleanupJob({ everyMs = 60 * 60 * 1000 } = {}) {
    const run = async () => {
        const lock = await redis.set("job:demo-cleanup", String(process.pid), { NX: true, EX: 900 }).catch(() => null);
        if (!lock) return;
        try {
            const { workspaces } = await cleanUpDemos();
            if (workspaces) console.log(`Expired demo workspaces deleted: ${workspaces}`);
        } catch (e) {
            console.error("Demo cleanup failed:", e.message);
        } finally {
            await redis.del("job:demo-cleanup").catch(() => {});
        }
    };
    setTimeout(run, 60_000).unref();
    return setInterval(run, everyMs).unref();
}
