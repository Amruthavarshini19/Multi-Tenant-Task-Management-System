import { initMonitoring, captureError } from "./utils/monitoring.js";
await initMonitoring();
const { app } = await import("./app.js");
import { connectDB } from "./config/db.js";
import { checkConfig } from "./config/checkConfig.js";
import { startDueReminderJob } from "./jobs/dueReminders.js";
import { startDemoCleanupJob } from "./jobs/demoCleanup.js";

checkConfig();
await connectDB();

const port = Number(process.env.PORT || 4000);
const server = app.listen(port, () => console.log(`Server running on :${port}`));
if (process.env.DISABLE_JOBS !== "true") {
    startDueReminderJob();
    startDemoCleanupJob();
}

// Let in-flight requests finish when Docker stops the container
const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    // Open live-update streams would keep the server from closing
    server.closeAllConnections?.();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (err) => { console.error("Unhandled rejection:", err); captureError(err); });
