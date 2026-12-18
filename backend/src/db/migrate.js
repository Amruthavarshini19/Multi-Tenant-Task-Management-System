import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");
const LOCK_ID = 7_310_624; // any constant; makes concurrent starts wait instead of racing

/** Applies every migrations/NNN_name.sql not yet recorded in schema_migrations, in order. */
export async function migrate(pool, { log = console.log } = {}) {
    const client = await pool.connect();
    try {
        await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
            version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
        const { rows } = await client.query("SELECT version FROM schema_migrations");
        const done = new Set(rows.map((r) => r.version));
        const files = (await fs.readdir(dir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();

        for (const file of files) {
            const version = file.replace(/\.sql$/, "");
            if (done.has(version)) continue;
            const sql = await fs.readFile(path.join(dir, file), "utf8");
            try {
                await client.query("BEGIN");
                await client.query(sql);
                await client.query("INSERT INTO schema_migrations(version) VALUES($1)", [version]);
                await client.query("COMMIT");
                log(`Applied migration ${version}`);
            } catch (e) {
                await client.query("ROLLBACK");
                throw Object.assign(new Error(`Migration ${version} failed: ${e.message}`), { cause: e });
            }
        }
    } finally {
        await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]).catch(() => {});
        client.release();
    }
}
