import { createClient } from "redis";

export const redis = createClient({
    url: process.env.REDIS_URL,
    socket: {
        // Reconnect with back-off (max 5s) instead of giving up
        reconnectStrategy: (retries) => Math.min(retries * 200, 5000),
    },
});

let lastErrorLog = 0;
redis.on("error", (err) => {
    // Avoid flooding the log while Redis is down
    if (Date.now() - lastErrorLog > 10_000) {
        console.error("Redis error:", err.message);
        lastErrorLog = Date.now();
    }
});
redis.on("ready", () => console.log("Connected to Redis"));

await redis.connect().catch((e) => {
    console.error("Redis connection error:", e.message);
});
