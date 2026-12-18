import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import crypto from "crypto";
import { setup, teardown, api, uniqueEmail, signUpAdmin, inviteAndJoin, sessionFrom, db } from "./helpers.js";

// ── A small stand-in for the Razorpay API ────────────────────────────────────
const subs = new Map();
let stub;
const now = () => Math.floor(Date.now() / 1000);

before(async () => {
    stub = http.createServer((req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
            const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
            const auth = Buffer.from(String(req.headers.authorization || "").replace("Basic ", ""), "base64").toString();
            if (auth !== "rzp_test_key:rzp_test_secret") return send(401, { error: { description: "Authentication failed" } });
            const json = body ? JSON.parse(body) : {};
            if (req.method === "POST" && req.url === "/subscriptions") {
                const sub = { id: `sub_${crypto.randomBytes(6).toString("hex")}`, entity: "subscription", plan_id: json.plan_id,
                    status: "created", notes: json.notes, current_end: null };
                subs.set(sub.id, sub);
                return send(200, sub);
            }
            const m = req.url.match(/^\/subscriptions\/([^/]+)(\/cancel)?$/);
            const sub = m && subs.get(m[1]);
            if (!sub) return send(400, { error: { description: "not found" } });
            if (req.method === "GET") return send(200, sub);
            if (m[2]) {
                if (!json.cancel_at_cycle_end) sub.status = "cancelled";
                return send(200, sub);
            }
            send(404, {});
        });
    });
    await new Promise((r) => stub.listen(0, r));
    process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${stub.address().port}`;
    await setup();
});
after(async () => { stub.close(); await teardown(); });

const configure = () => Object.assign(process.env, {
    RAZORPAY_KEY_ID: "rzp_test_key", RAZORPAY_KEY_SECRET: "rzp_test_secret",
    RAZORPAY_PRO_PLAN_ID: "plan_test_pro", RAZORPAY_WEBHOOK_SECRET: "whsec_test",
});
const unconfigure = () => ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_PRO_PLAN_ID"].forEach((k) => delete process.env[k]);

const checkoutSignature = (paymentId, subId) =>
    crypto.createHmac("sha256", "rzp_test_secret").update(`${paymentId}|${subId}`).digest("hex");

const sendWebhook = (event, sub, { secret = "whsec_test", eventId = crypto.randomUUID() } = {}) => {
    const raw = JSON.stringify({ entity: "event", event, contains: ["subscription"], payload: { subscription: { entity: sub } }, created_at: now() });
    const sig = crypto.createHmac("sha256", secret).update(raw).digest("hex");
    return api().post("/api/billing/webhook").set("Content-Type", "application/json")
        .set("X-Razorpay-Signature", sig).set("X-Razorpay-Event-Id", eventId).send(raw);
};

/** Admin upgrades through checkout; the stub marks the subscription as paid. */
async function upgrade(admin) {
    const co = await api().post("/api/billing/checkout").set(admin.auth).expect(200);
    const sub = subs.get(co.body.subscriptionId);
    Object.assign(sub, { status: "active", current_end: now() + 30 * 86400 });
    const paymentId = `pay_${crypto.randomBytes(5).toString("hex")}`;
    await api().post("/api/billing/verify").set(admin.auth)
        .send({ razorpay_payment_id: paymentId, razorpay_subscription_id: sub.id, razorpay_signature: checkoutSignature(paymentId, sub.id) })
        .expect(200);
    return sub;
}

test("Free plan: 5 members (pending invites count) and 100 tasks", async () => {
    unconfigure();
    const admin = await signUpAdmin();
    const status = await api().get("/api/billing").set(admin.auth).expect(200);
    assert.equal(status.body.plan, "free");
    assert.equal(status.body.plans.free.limits.members, 5);
    assert.equal(status.body.billingConfigured, false);

    for (let i = 0; i < 3; i++) await inviteAndJoin(admin);
    await api().post("/api/invites").set(admin.auth).send({ email: uniqueEmail() }).expect(201); // 5th (pending)
    const blocked = await api().post("/api/invites").set(admin.auth).send({ email: uniqueEmail() });
    assert.equal(blocked.status, 402);
    assert.equal(blocked.body.code, "PLAN_LIMIT");

    await db.query(`INSERT INTO tasks (org_id, project_id, column_id, created_by, title)
        SELECT $1, p.id, pc.id, $2, 'bulk ' || g
        FROM generate_series(1, 100) g
        CROSS JOIN LATERAL (SELECT id FROM projects WHERE org_id = $1 LIMIT 1) p
        CROSS JOIN LATERAL (SELECT id FROM project_columns WHERE project_id = p.id ORDER BY position LIMIT 1) pc`,
        [admin.user.orgId, admin.user.id]);
    const t = await api().post("/api/tasks").set(admin.auth).send({ title: "one too many" });
    assert.equal(t.status, 402);
    assert.match(t.body.error, /100 tasks/);
});

test("checkout explains when billing isn't set up", async () => {
    unconfigure();
    const admin = await signUpAdmin();
    const res = await api().post("/api/billing/checkout").set(admin.auth);
    assert.equal(res.status, 503);
    assert.equal(res.body.code, "BILLING_UNAVAILABLE");
});

test("upgrading to Pro: signature is verified, limits are lifted", async () => {
    configure();
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    await api().post("/api/billing/checkout").set(member.auth).expect(403);

    const co = await api().post("/api/billing/checkout").set(admin.auth).expect(200);
    assert.equal(co.body.keyId, "rzp_test_key");
    assert.equal(subs.get(co.body.subscriptionId).notes.org_id, admin.user.orgId);
    // Opening checkout twice reuses the unpaid subscription
    const again = await api().post("/api/billing/checkout").set(admin.auth).expect(200);
    assert.equal(again.body.subscriptionId, co.body.subscriptionId);

    // Forged signature is rejected
    await api().post("/api/billing/verify").set(admin.auth)
        .send({ razorpay_payment_id: "pay_x", razorpay_subscription_id: co.body.subscriptionId, razorpay_signature: "deadbeef" })
        .expect(400);
    // A signature for a different subscription id doesn't help either
    await api().post("/api/billing/verify").set(admin.auth)
        .send({ razorpay_payment_id: "pay_x", razorpay_signature: checkoutSignature("pay_x", "sub_other") }).expect(400);

    Object.assign(subs.get(co.body.subscriptionId), { status: "active", current_end: now() + 30 * 86400 });
    const ok = await api().post("/api/billing/verify").set(admin.auth)
        .send({ razorpay_payment_id: "pay_ok", razorpay_signature: checkoutSignature("pay_ok", co.body.subscriptionId) }).expect(200);
    assert.equal(ok.body.plan, "pro");
    assert.equal(ok.body.subscription.status, "active");

    for (let i = 0; i < 6; i++) await api().post("/api/invites").set(admin.auth).send({ email: uniqueEmail() }).expect(201);
    await api().post("/api/billing/checkout").set(admin.auth).expect(409);

    const audit = await api().get("/api/audit?action=billing").set(admin.auth).expect(200);
    assert.equal(audit.body.items[0].action, "billing.upgraded");
});

test("cancelling keeps Pro until the paid period ends", async () => {
    configure();
    const admin = await signUpAdmin();
    const sub = await upgrade(admin);
    const res = await api().post("/api/billing/cancel").set(admin.auth).expect(200);
    assert.equal(res.body.plan, "pro");
    assert.equal(res.body.subscription.cancelAtPeriodEnd, true);

    // At the end of the period Razorpay sends subscription.cancelled
    Object.assign(sub, { status: "cancelled", current_end: now() - 60 });
    await sendWebhook("subscription.cancelled", sub).expect(200);
    const after = await api().get("/api/billing").set(admin.auth).expect(200);
    assert.equal(after.body.plan, "free");
});

test("webhooks: signatures checked, duplicates ignored, failed payments downgrade", async () => {
    configure();
    const admin = await signUpAdmin();
    const sub = await upgrade(admin);

    await sendWebhook("subscription.halted", { ...sub, status: "halted" }, { secret: "wrong" }).expect(400);
    assert.equal((await api().get("/api/billing").set(admin.auth)).body.plan, "pro");

    sub.status = "halted";
    const eventId = crypto.randomUUID();
    const first = await sendWebhook("subscription.halted", sub, { eventId }).expect(200);
    assert.equal(first.body.duplicate, false);
    const dup = await sendWebhook("subscription.halted", sub, { eventId }).expect(200);
    assert.equal(dup.body.duplicate, true);
    assert.equal((await api().get("/api/billing").set(admin.auth)).body.plan, "free");

    // The customer fixes their card; Razorpay re-activates and charges
    Object.assign(sub, { status: "active", current_end: now() + 30 * 86400 });
    await sendWebhook("subscription.charged", sub).expect(200);
    assert.equal((await api().get("/api/billing").set(admin.auth)).body.plan, "pro");
});

test("members see the plan but not subscription details", async () => {
    configure();
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    await upgrade(admin);
    const fresh = sessionFrom(await api().post("/api/auth/refresh").set("Cookie", member.cookie).expect(200));
    const res = await api().get("/api/billing").set(fresh.auth).expect(200);
    assert.equal(res.body.plan, "pro");
    assert.equal(res.body.subscription, undefined);
    await api().post("/api/billing/cancel").set(fresh.auth).expect(403);
});

test("deleting a workspace cancels its subscription immediately", async () => {
    configure();
    const admin = await signUpAdmin();
    const sub = await upgrade(admin);
    await api().delete("/api/orgs").set(admin.auth).send({ confirmName: admin.orgName }).expect(200);
    assert.equal(sub.status, "cancelled");
});
