import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, api, db } from "./helpers.js";
import { sentMail } from "../src/utils/email.js";
import { cleanUpDemos } from "../src/modules/demo/demo.service.js";

before(setup);
after(teardown);

async function startDemo() {
    const res = await api().post("/api/auth/demo").expect(201);
    assert.ok(res.body.accessToken);
    assert.match(String(res.headers["set-cookie"]), /tf_refresh=/);
    return { auth: { Authorization: `Bearer ${res.body.accessToken}` }, user: res.body.user };
}

test("the demo gives each visitor their own seeded workspace", async () => {
    const a = await startDemo();
    assert.equal(a.user.isDemo, true);
    assert.equal(a.user.role, "admin");

    const projects = (await api().get("/api/projects").set(a.auth).expect(200)).body;
    assert.deepEqual(projects.map((p) => p.name).sort(), ["General", "Website relaunch"]);
    const tasks = (await api().get("/api/tasks").set(a.auth).expect(200)).body;
    assert.equal(tasks.length, 13);
    assert.ok(tasks.some((t) => t.due_date && t.status !== "done" && t.due_date < new Date().toISOString().slice(0, 10)), "has an overdue task");
    const members = (await api().get("/api/users").set(a.auth).expect(200)).body;
    assert.equal(members.length, 4);
    const notes = (await api().get("/api/notifications").set(a.auth).expect(200)).body;
    assert.equal(notes.unread, 1);

    const b = await startDemo();
    assert.notEqual(b.user.orgId, a.user.orgId);
    const theirs = (await api().get("/api/tasks").set(b.auth).expect(200)).body;
    assert.equal(theirs.filter((t) => tasks.some((x) => x.id === t.id)).length, 0, "workspaces are separate");
});

test("demos can't email people, set a password or make new workspaces", async () => {
    const d = await startDemo();
    const inv = await api().post("/api/invites").set(d.auth).send({ email: "someone@gmail.com", role: "member" });
    assert.equal(inv.status, 403);
    assert.equal(inv.body.code, "DEMO_LIMIT");
    assert.equal((await api().put("/api/users/password").set(d.auth).send({ newPassword: "Password#123" })).status, 403);
    assert.equal((await api().post("/api/orgs").set(d.auth).send({ name: "Another" })).status, 403);

    // Mentioning a teammate notifies them in the app, but no email goes out
    const members = (await api().get("/api/users").set(d.auth)).body;
    const priya = members.find((m) => m.email.startsWith("priya@"));
    const task = (await api().get("/api/tasks").set(d.auth)).body[0];
    const before = sentMail.length;
    await api().post(`/api/tasks/${task.id}/comments`).set(d.auth).send({ body: "@priya hello", mentions: [priya.id] }).expect(201);
    assert.equal(sentMail.length, before);
});

test("expired demo workspaces are deleted with their pretend users", async () => {
    const d = await startDemo();
    await db.query("UPDATE organizations SET created_at = NOW() - interval '25 hours' WHERE id = $1", [d.user.orgId]);
    const { workspaces } = await cleanUpDemos();
    assert.ok(workspaces >= 1);
    const { rows: orgs } = await db.query("SELECT 1 FROM organizations WHERE id = $1", [d.user.orgId]);
    assert.equal(orgs.length, 0);
    const { rows: users } = await db.query("SELECT 1 FROM users WHERE id = $1", [d.user.id]);
    assert.equal(users.length, 0);
    // Their session no longer works
    assert.equal((await api().get("/api/tasks").set(d.auth)).status, 401);
});

test("the demo can be turned off", async () => {
    process.env.DEMO_ENABLED = "false";
    try {
        assert.equal((await api().post("/api/auth/demo")).status, 404);
    } finally {
        delete process.env.DEMO_ENABLED;
    }
});
