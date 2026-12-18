// Refuse to start with missing or placeholder secrets in production.
export function checkConfig() {
    const problems = [];
    const required = ["DATABASE_URL", "REDIS_URL", "JWT_SECRET", "FRONTEND_URL"];
    for (const key of required) if (!process.env[key]) problems.push(`${key} is not set`);

    const secret = process.env.JWT_SECRET || "";
    if (secret && (secret.length < 32 || /super-secret|changeme|your-/i.test(secret)))
        problems.push("JWT_SECRET must be a random value of at least 32 characters");

    const mail = (process.env.MAIL_PROVIDER || "").toLowerCase();
    if (process.env.NODE_ENV === "production") {
        if (mail === "log") problems.push("MAIL_PROVIDER=log only prints emails; use sendgrid or gmail in production");
        if ((mail === "sendgrid" || (!mail && process.env.SENDGRID_API_KEY)) && !process.env.MAIL_FROM)
            problems.push("MAIL_FROM must be set to a sender address verified in SendGrid");
        if (!mail && !process.env.SENDGRID_API_KEY && !(process.env.MAIL_USER && process.env.MAIL_PASS))
            console.warn("No email provider configured: sign-up, invites and password resets will fail");
    }

    if (problems.length === 0) return;
    const msg = `Configuration problems:\n  - ${problems.join("\n  - ")}`;
    if (process.env.NODE_ENV === "production") {
        console.error(msg);
        process.exit(1);
    }
    console.warn(msg);
}
