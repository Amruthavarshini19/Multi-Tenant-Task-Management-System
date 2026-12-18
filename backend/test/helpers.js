// Shared setup for the API tests. Uses a real Postgres + Redis
// (DATABASE_URL / REDIS_URL), mail in "log" mode and no DNS lookups.
process.env.NODE_ENV = "test";
process.env.MAIL_PROVIDER = "log";
process.env.EMAIL_DNS_CHECK = "false";
process.env.JWT_SECRET ||= "test-secret-0123456789abcdef0123456789abcdef";
process.env.FRONTEND_URL ||= "http://localhost:8080";

const { default: request } = await import("supertest");
const { app } = await import("../src/app.js");
const { connectDB, db } = await import("../src/config/db.js");
const { redis } = await import("../src/config/redis.js");
const { sentMail } = await import("../src/utils/email.js");

let ready;
export async function setup() {
    ready ??= (async () => {
        await connectDB();
        await db.query("TRUNCATE organizations CASCADE");
        await db.query("TRUNCATE audit_logs");
        await redis.flushDb();
    })();
    return ready;
}

export async function teardown() {
    const { closeEvents } = await import("../src/utils/events.js");
    await closeEvents();
    await db.end();
    await redis.quit();
}

export const api = () => request(app);

let counter = 0;
export const uniqueEmail = (prefix = "user") => `${prefix}.${Date.now()}.${++counter}@gmail.com`;

/** Pulls the token out of the most recent mail sent to `email`. */
export function lastLinkFor(email) {
    const mail = [...sentMail].reverse().find((m) => m.to === email);
    if (!mail) throw new Error(`No mail sent to ${email}`);
    const href = mail.html.match(/href="([^"]+)"/)[1];
    return new URL(href.replace(/&amp;/g, "&"));
}

/** Registers an org admin, verifies the email and signs in. */
export async function signUpAdmin({ orgName, email, password = "Password#123", keepSamples = false } = {}) {
    email ||= uniqueEmail("admin");
    orgName ||= `Org ${Date.now()} ${++counter}`;
    const reg = await api().post("/api/auth/register").send({ orgName, email, password });
    if (reg.status !== 201) throw new Error(`register failed: ${reg.status} ${JSON.stringify(reg.body)}`);
    const link = lastLinkFor(email);
    await api().post("/api/auth/verify-email").send({ email, token: link.searchParams.get("token") }).expect(200);
    const session = await signIn(email, password, { orgName });
    // Most tests want an empty workspace; onboarding tests keep the examples
    if (!keepSamples) await db.query("DELETE FROM tasks WHERE org_id = $1 AND 'getting-started' = ANY(labels)", [session.user.orgId]);
    return session;
}

export async function signIn(email, password, extra = {}) {
    const res = await api().post("/api/auth/login").send({ email, password });
    if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
    const cookie = res.headers["set-cookie"].find((c) => c.startsWith("tf_refresh="));
    return {
        email, password, ...extra,
        token: res.body.accessToken,
        user: res.body.user,
        cookie: cookie.split(";")[0],
        auth: { Authorization: `Bearer ${res.body.accessToken}` },
    };
}

export { db, redis, sentMail };

/** Admin invites a new person; they accept with their own password and are signed in. */
export async function inviteAndJoin(admin, { role = "member", email, password = "Member#Pass1" } = {}) {
    email ||= uniqueEmail(role);
    await api().post("/api/invites").set(admin.auth).send({ email, role }).expect(201);
    const token = lastLinkFor(email).searchParams.get("token");
    const res = await api().post("/api/invites/accept").send({ token, password });
    if (res.status !== 200) throw new Error(`accept failed: ${res.status} ${JSON.stringify(res.body)}`);
    return sessionFrom(res, { email, password });
}

export function sessionFrom(res, extra = {}) {
    const cookie = res.headers["set-cookie"].find((c) => c.startsWith("tf_refresh="));
    return {
        ...extra,
        token: res.body.accessToken,
        user: res.body.user,
        cookie: cookie.split(";")[0],
        auth: { Authorization: `Bearer ${res.body.accessToken}` },
    };
}
