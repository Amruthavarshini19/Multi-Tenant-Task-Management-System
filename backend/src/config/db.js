import pg from "pg";
import { migrate } from "../db/migrate.js";

const { Pool, types } = pg;

// Return DATE columns (e.g. due_date) as plain "YYYY-MM-DD" strings. The default
// turns them into midnight in the server's time zone, which shifts them by a
// day for users in other time zones.
types.setTypeParser(1082, (v) => v);

export const db = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_SIZE || 10),
});

export async function connectDB({ log = console.log } = {}) {
    try {
        const client = await db.connect();
        client.release();
        log("Connected to PostgreSQL");
        await migrate(db, { log });
        log("Database is up to date");
    } catch (err) {
        console.error("Database connection/migration error:", err);
        process.exit(1);
    }
}
