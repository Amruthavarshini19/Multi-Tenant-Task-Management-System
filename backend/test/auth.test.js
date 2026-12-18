import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, api, uniqueEmail, lastLinkFor, signUpAdmin, signIn, db } from "./helpers.js";

before(setup);
after(teardown);

test("sign-up needs a verified email before sign-in", async () => {
    const email = uniqueEmail();
    const reg = await api().post("/api/auth/register").send({ orgName: `V ${email}`, email, password: "Password#123" });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.accessToken, undefined, "sign-up must not log in");

    const blocked = await api().post("/api/auth/login").send({ email, password: "Password#123" });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, "EMAIL_NOT_VERIFIED");

    const token = lastLinkFor(email).searchParams.get("token");
    await api().post("/api/auth/verify-email").send({ email, token: "wrong" }).expect(400);
    await api().post("/api/auth/verify-email").send({ email, token }).expect(200);
    await api().post("/api/auth/login").send({ email, password: "Password#123" }).expect(200);
});

test("fake and disposable addresses are rejected", async () => {
    for (const email of ["a@company.local", "b@example.com", "c@mailinator.com", "not-an-email"]) {
        const res = await api().post("/api/auth/register").send({ orgName: `X ${email}`, email, password: "Password#123" });
        assert.equal(res.status, 400, email);
    }
});

test("refresh token is an httpOnly cookie and is never in the body", async () => {
    const s = await signUpAdmin();
    assert.ok(s.token);
    const res = await api().post("/api/auth/login").send({ email: s.email, password: s.password });
    const cookie = res.headers["set-cookie"].find((c) => c.startsWith("tf_refresh="));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Path=\/api\/auth/);
    assert.equal(res.body.refreshToken, undefined);
});

test("refresh rotates the token, and re-using an old one signs out everywhere", async () => {
    const s = await signUpAdmin();
    const r1 = await api().post("/api/auth/refresh").set("Cookie", s.cookie).expect(200);
    const newCookie = r1.headers["set-cookie"][0].split(";")[0];
    assert.notEqual(newCookie, s.cookie);
    assert.ok(r1.body.accessToken);

    // Old token replayed → rejected, and the new one is revoked too (theft protection)
    await api().post("/api/auth/refresh").set("Cookie", s.cookie).expect(401);
    await api().post("/api/auth/refresh").set("Cookie", newCookie).expect(401);
    const me = await api().get("/api/users/me").set("Authorization", `Bearer ${r1.body.accessToken}`);
    assert.equal(me.status, 401);
    assert.equal(me.body.code, "TOKEN_REVOKED");
});

test("logout ends the session immediately", async () => {
    const s = await signUpAdmin();
    await api().get("/api/users/me").set(s.auth).expect(200);
    await api().post("/api/auth/logout").set("Cookie", s.cookie).expect(200);
    const after = await api().get("/api/users/me").set(s.auth);
    assert.equal(after.status, 401);
    assert.equal(after.body.code, "TOKEN_REVOKED");
    await api().post("/api/auth/refresh").set("Cookie", s.cookie).expect(401);
});

test("changing password signs out other devices but keeps this one", async () => {
    const s = await signUpAdmin();
    const other = await signIn(s.email, s.password);
    await api().put("/api/users/password").set(s.auth)
        .send({ currentPassword: s.password, newPassword: "NewPassword#456" }).expect(200);
    await api().get("/api/users/me").set(s.auth).expect(200);
    assert.equal((await api().get("/api/users/me").set(other.auth)).status, 401);
    await api().post("/api/auth/refresh").set("Cookie", other.cookie).expect(401);
});

test("password reset signs out every device", async () => {
    const s = await signUpAdmin();
    await api().post("/api/auth/forgot-password").send({ email: s.email }).expect(200);
    const link = lastLinkFor(s.email);
    await api().post("/api/auth/reset-password")
        .send({ email: s.email, token: link.searchParams.get("token"), newPassword: "Reset#Password1" }).expect(200);
    assert.equal((await api().get("/api/users/me").set(s.auth)).status, 401);
    await signIn(s.email, "Reset#Password1");
});

test("an account locks after 10 failed sign-ins", async () => {
    const s = await signUpAdmin();
    for (let i = 0; i < 10; i++)
        await api().post("/api/auth/login").send({ email: s.email, password: "wrong" }).expect(401);
    const locked = await api().post("/api/auth/login").send({ email: s.email, password: s.password });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.code, "ACCOUNT_LOCKED");
});

test("expired or invalid access tokens say so, for the frontend to refresh", async () => {
    const bad = await api().get("/api/users/me").set("Authorization", "Bearer nonsense");
    assert.equal(bad.body.code, "TOKEN_INVALID");
    const none = await api().get("/api/users/me");
    assert.equal(none.body.code, "TOKEN_MISSING");
});

test("bad IDs are a 400, and server errors never leak internals", async () => {
    const s = await signUpAdmin();
    const res = await api().put("/api/tasks/not-a-uuid").set(s.auth).send({ status: "done" });
    assert.equal(res.status, 400);
    assert.doesNotMatch(JSON.stringify(res.body), /syntax|uuid|postgres/i);
});

test("CORS only allows exact configured origins", async () => {
    const ok = await api().get("/health").set("Origin", "http://localhost:8080");
    assert.equal(ok.headers["access-control-allow-origin"], "http://localhost:8080");
    const evil = await api().get("/health").set("Origin", "http://localhost.evil.com");
    assert.equal(evil.status, 403);
});

test("Google sign-in can't be used to join someone else's organization", async () => {
    // Not configured in tests → a friendly redirect, never a 500
    const start = await api().get("/api/auth/google?orgId=00000000-0000-0000-0000-000000000000");
    assert.equal(start.status, 302);
    assert.match(start.headers.location, /error=google_unavailable/);
    const cb = await api().get("/api/auth/google/callback?state=forged&code=x");
    assert.equal(cb.status, 302);
    assert.match(cb.headers.location, /\/auth\?error=/);
    assert.doesNotMatch(cb.headers.location, /token=/);
});

test("old-style tokens without a session are rejected", async () => {
    const jwt = (await import("jsonwebtoken")).default;
    const s = await signUpAdmin();
    const legacy = jwt.sign({ userId: s.user.id, orgId: s.user.orgId, role: "admin" }, process.env.JWT_SECRET, { expiresIn: 900 });
    const res = await api().get("/api/users/me").set("Authorization", `Bearer ${legacy}`);
    assert.equal(res.status, 401);
    const { rows } = await db.query("SELECT count(*)::int AS n FROM sessions WHERE user_id=$1", [s.user.id]);
    assert.ok(rows[0].n >= 1);
});

test("intentional 5xx messages are shown; unexpected ones are hidden", async () => {
    const { errorHandler } = await import("../src/middlewares/errorHandler.js");
    const run = (err) => {
        let out;
        const res = { status(c) { out = { code: c }; return this; }, json(b) { out.body = b; } };
        errorHandler(err, { id: "r1", method: "GET", originalUrl: "/x" }, res, () => {});
        return out;
    };
    const intentional = run(Object.assign(new Error("We couldn't send an email"), { status: 502 }));
    assert.equal(intentional.body.error, "We couldn't send an email");
    const unexpected = run(new Error('relation "secret_table" does not exist'));
    assert.equal(unexpected.code, 500);
    assert.doesNotMatch(unexpected.body.error, /secret_table/);
    assert.equal(unexpected.body.requestId, "r1");
});
