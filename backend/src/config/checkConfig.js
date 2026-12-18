// Refuse to start with missing or placeholder secrets in production.
export function checkConfig() {
    const problems = [];
    const required = ["DATABASE_URL", "REDIS_URL", "JWT_SECRET", "FRONTEND_URL"];
    for (const key of required) if (!process.env[key]) problems.push(`${key} is not set`);

    const secret = process.env.JWT_SECRET || "";
    if (secret && (secret.length < 32 || /super-secret|changeme|your-/i.test(secret)))
        problems.push("JWT_SECRET must be a random value of at least 32 characters");

    if (problems.length === 0) return;
    const msg = `Configuration problems:\n  - ${problems.join("\n  - ")}`;
    if (process.env.NODE_ENV === "production") {
        console.error(msg);
        process.exit(1);
    }
    console.warn(msg);
}
