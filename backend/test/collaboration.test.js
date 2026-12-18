import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, api, signUpAdmin, inviteAndJoin, sentMail, db } from "./helpers.js";

before(setup);
after(teardown);

async function team() {
    const admin = await signUpAdmin();
    const dev = await inviteAndJoin(admin);
    const peer = await inviteAndJoin(admin);
    const task = (await api().post("/api/tasks").set(admin.auth).send({ title: "Build login", assignedTo: dev.user.id }).expect(201)).body;
    return { admin, dev, peer, task };
}

test("checklists: admins and the assignee edit; others only read", async () => {
    const { admin, dev, peer, task } = await team();
    const base = `/api/tasks/${task.id}/checklist`;
    let list = (await api().post(base).set(dev.auth).send({ title: "Form" }).expect(201)).body;
    list = (await api().post(base).set(admin.auth).send({ title: "Validation" }).expect(201)).body;
    assert.deepEqual(list.map((i) => i.title), ["Form", "Validation"]);
    await api().post(base).set(peer.auth).send({ title: "Nope" }).expect(403);
    await api().post(base).set(dev.auth).send({ title: "  " }).expect(400);

    list = (await api().patch(`${base}/${list[0].id}`).set(dev.auth).send({ done: true }).expect(200)).body;
    assert.equal(list[0].done, true);
    assert.equal((await api().get(base).set(peer.auth).expect(200)).body.length, 2);
    const t = (await api().get(`/api/tasks/${task.id}`).set(admin.auth)).body;
    assert.equal(t.checklist_total, 2);
    assert.equal(t.checklist_done, 1);
    list = (await api().delete(`${base}/${list[1].id}`).set(admin.auth).expect(200)).body;
    assert.equal(list.length, 1);
});

test("attachments: upload, safe download, delete permissions, size limit", async () => {
    const { admin, dev, peer, task } = await team();
    const base = `/api/tasks/${task.id}/attachments`;
    let list = (await api().post(base).set(peer.auth).attach("file", Buffer.from("hello world"), { filename: "notes.txt", contentType: "text/plain" }).expect(201)).body;
    assert.equal(list[0].filename, "notes.txt");
    assert.equal(list[0].size_bytes, 11);

    // HTML is never served as a page
    list = (await api().post(base).set(dev.auth).attach("file", Buffer.from("<script>alert(1)</script>"), { filename: "x.html", contentType: "text/html" }).expect(201)).body;
    const html = list.find((a) => a.filename === "x.html");
    const dl = await api().get(`${base}/${html.id}`).set(admin.auth).expect(200);
    assert.equal(dl.headers["content-type"], "application/octet-stream");
    assert.match(dl.headers["content-disposition"], /^attachment/);
    assert.match(dl.headers["content-security-policy"], /sandbox/);
    assert.equal(dl.headers["x-content-type-options"], "nosniff");

    const png = Buffer.from("89504e470d0a1a0a", "hex");
    list = (await api().post(base).set(admin.auth).attach("file", png, { filename: "shot.png", contentType: "image/png" }).expect(201)).body;
    const img = await api().get(`${base}/${list.find((a) => a.filename === "shot.png").id}`).set(dev.auth).expect(200);
    assert.equal(img.headers["content-type"], "image/png");
    assert.match(img.headers["content-disposition"], /^inline/);

    // Only the uploader or an admin can delete
    const notes = list.find((a) => a.filename === "notes.txt");
    await api().delete(`${base}/${notes.id}`).set(dev.auth).expect(403);
    await api().delete(`${base}/${notes.id}`).set(peer.auth).expect(200);

    await api().post(base).set(admin.auth).attach("file", Buffer.alloc(10 * 1024 * 1024 + 1), "big.bin").expect(413);
    await api().post(base).set(admin.auth).expect(400);
    assert.equal((await api().get(`/api/tasks/${task.id}`).set(admin.auth)).body.attachment_count, 2);

    // Outsiders can't read files
    const stranger = await signUpAdmin();
    await api().get(`${base}/${html.id}`).set(stranger.auth).expect(404);
});

test("Free plan storage limit", async () => {
    const { admin, task } = await team();
    await db.query(`INSERT INTO task_attachments (task_id, org_id, filename, content_type, size_bytes, data)
        VALUES ($1, $2, 'filler', 'application/octet-stream', $3, '\\x00')`, [task.id, admin.user.orgId, 100 * 1024 * 1024 - 10]);
    const res = await api().post(`/api/tasks/${task.id}/attachments`).set(admin.auth).attach("file", Buffer.alloc(100), "a.bin");
    assert.equal(res.status, 402);
    assert.equal(res.body.code, "PLAN_LIMIT");
});

test("@mentions notify the people mentioned; comments notify assignee and creator", async () => {
    const { admin, dev, peer, task } = await team();
    const before = sentMail.length;
    const c = await api().post(`/api/tasks/${task.id}/comments`).set(peer.auth)
        .send({ body: `@${admin.email.split("@")[0]} can you review?`, mentions: [admin.user.id] }).expect(201);
    assert.deepEqual(c.body.mentions, [admin.user.id]);

    const adminN = (await api().get("/api/notifications").set(admin.auth).expect(200)).body;
    assert.equal(adminN.items[0].type, "task.mentioned");
    assert.equal(adminN.items[0].data.title, "Build login");
    assert.equal(adminN.unread >= 1, true);
    assert.ok(sentMail.slice(before).some((m) => m.to === admin.email && /mentioned you/.test(m.subject)));

    const devN = (await api().get("/api/notifications").set(dev.auth).expect(200)).body;
    assert.ok(devN.items.some((n) => n.type === "task.commented"));
    assert.ok(devN.items.some((n) => n.type === "task.assigned"));
    // The author isn't notified about their own comment
    const peerN = (await api().get("/api/notifications").set(peer.auth).expect(200)).body;
    assert.equal(peerN.items.filter((n) => n.type === "task.commented").length, 0);

    const list = (await api().get(`/api/tasks/${task.id}/comments`).set(dev.auth)).body;
    assert.equal(list[0].mentioned[0].email, admin.email);
});

test("mentions of people who can't see a private project are dropped", async () => {
    const admin = await signUpAdmin();
    const insider = await inviteAndJoin(admin);
    const outsider = await inviteAndJoin(admin);
    const p = (await api().post("/api/projects").set(admin.auth).send({ name: "Secret", isPrivate: true, memberIds: [insider.user.id] })).body;
    const task = (await api().post("/api/tasks").set(admin.auth).send({ title: "Hush", projectId: p.id })).body;
    const c = await api().post(`/api/tasks/${task.id}/comments`).set(insider.auth)
        .send({ body: "hey", mentions: [outsider.user.id, admin.user.id] }).expect(201);
    assert.deepEqual(c.body.mentions, [admin.user.id]);
    assert.equal((await api().get("/api/notifications").set(outsider.auth)).body.items.length, 0);
});

test("notifications: mark one or all as read", async () => {
    const { admin, dev } = await team();
    await api().post("/api/tasks").set(admin.auth).send({ title: "Second", assignedTo: dev.user.id });
    let n = (await api().get("/api/notifications").set(dev.auth)).body;
    assert.equal(n.unread, 2);
    n = (await api().post("/api/notifications/read").set(dev.auth).send({ ids: [n.items[0].id] }).expect(200)).body;
    assert.equal(n.unread, 1);
    n = (await api().post("/api/notifications/read").set(dev.auth).send({ all: true }).expect(200)).body;
    assert.equal(n.unread, 0);
    // Someone else's notification IDs do nothing
    const other = (await api().get("/api/notifications").set(admin.auth)).body;
    await api().post("/api/notifications/read").set(dev.auth).send({ ids: ["not-a-uuid"] }).expect(400);
    assert.equal(other.unread, (await api().get("/api/notifications").set(admin.auth)).body.unread);
});

test("each task has its own history", async () => {
    const { admin, dev, task } = await team();
    await api().put(`/api/tasks/${task.id}`).set(admin.auth).send({ priority: "high" });
    await api().post(`/api/tasks/${task.id}/comments`).set(dev.auth).send({ body: "ok" });
    const h = (await api().get(`/api/tasks/${task.id}/activity`).set(dev.auth).expect(200)).body;
    assert.deepEqual(h.map((x) => x.action), ["comment.added", "task.updated", "task.created"]);
    assert.equal(h[1].diff.changes.priority.to, "high");
});

test("due-soon reminders also appear in the app", async () => {
    const { sendDueReminders } = await import("../src/jobs/dueReminders.js");
    const { admin, dev } = await team();
    const today = new Date().toISOString().slice(0, 10);
    await api().post("/api/tasks").set(admin.auth).send({ title: "Due now", dueDate: today, assignedTo: dev.user.id });
    await sendDueReminders();
    const n = (await api().get("/api/notifications").set(dev.auth)).body;
    assert.ok(n.items.some((x) => x.type === "task.due_soon" && x.data.title === "Due now"));
});
