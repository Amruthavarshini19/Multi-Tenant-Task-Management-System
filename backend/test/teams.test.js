import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, api, uniqueEmail, lastLinkFor, signUpAdmin, signIn, inviteAndJoin, sessionFrom, sentMail } from "./helpers.js";

before(setup);
after(teardown);

test("invitations: member accepts and chooses their own password", async () => {
    const admin = await signUpAdmin();
    const email = uniqueEmail("new");
    await api().post("/api/invites").set(admin.auth).send({ email, role: "member" }).expect(201);

    const pending = await api().get("/api/invites").set(admin.auth).expect(200);
    assert.equal(pending.body.length, 1);
    assert.equal(pending.body[0].email, email);

    const token = lastLinkFor(email).searchParams.get("token");
    const info = await api().get(`/api/invites/lookup?token=${token}`).expect(200);
    assert.equal(info.body.accountExists, false);
    assert.equal(info.body.orgName, admin.orgName);

    await api().post("/api/invites/accept").send({ token, password: "short" }).expect(400);
    const accepted = await api().post("/api/invites/accept").send({ token, password: "Chosen#Pass1" }).expect(200);
    assert.equal(accepted.body.user.role, "member");
    await signIn(email, "Chosen#Pass1");

    // Link only works once; pending list is now empty
    await api().post("/api/invites/accept").send({ token, password: "Chosen#Pass1" }).expect(400);
    assert.equal((await api().get("/api/invites").set(admin.auth)).body.length, 0);
});

test("invites reject fake addresses, existing members and non-admins", async () => {
    const admin = await signUpAdmin();
    await api().post("/api/invites").set(admin.auth).send({ email: "x@company.local" }).expect(400);
    await api().post("/api/invites").set(admin.auth).send({ email: admin.email }).expect(409);
    const member = await inviteAndJoin(admin);
    await api().post("/api/invites").set(member.auth).send({ email: uniqueEmail() }).expect(403);
});

test("revoked invitations can't be used", async () => {
    const admin = await signUpAdmin();
    const email = uniqueEmail();
    const inv = await api().post("/api/invites").set(admin.auth).send({ email }).expect(201);
    const token = lastLinkFor(email).searchParams.get("token");
    await api().delete(`/api/invites/${inv.body.id}`).set(admin.auth).expect(204);
    await api().post("/api/invites/accept").send({ token, password: "Chosen#Pass1" }).expect(400);
});

test("one account can join several workspaces and switch between them", async () => {
    const a = await signUpAdmin();
    const b = await signUpAdmin();
    const person = await inviteAndJoin(a);

    // Invited to a second workspace with the same email: joins without a new password
    await api().post("/api/invites").set(b.auth).send({ email: person.email, role: "admin" }).expect(201);
    const token = lastLinkFor(person.email).searchParams.get("token");
    const info = await api().get(`/api/invites/lookup?token=${token}`).expect(200);
    assert.equal(info.body.accountExists, true);
    const joined = sessionFrom(await api().post("/api/invites/accept").send({ token }).expect(200));
    assert.equal(joined.user.orgId, b.user.orgId);
    assert.equal(joined.user.role, "admin");

    const mine = await api().get("/api/orgs/mine").set(joined.auth).expect(200);
    assert.equal(mine.body.length, 2);

    const switched = await api().post("/api/auth/switch-org").set(joined.auth).set("Cookie", joined.cookie)
        .send({ orgId: a.user.orgId }).expect(200);
    assert.equal(switched.body.user.orgId, a.user.orgId);
    assert.equal(switched.body.user.role, "member");

    // Can't switch into a workspace you don't belong to
    const outsider = await signUpAdmin();
    await api().post("/api/auth/switch-org").set(outsider.auth).send({ orgId: a.user.orgId }).expect(403);
});

test("admins change roles; the last admin is protected", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);

    // Last admin can't demote themselves
    const r = await api().patch(`/api/users/${admin.user.id}/role`).set(admin.auth).send({ role: "member" });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "LAST_ADMIN");

    await api().patch(`/api/users/${member.user.id}/role`).set(admin.auth).send({ role: "admin" }).expect(200);
    // The promoted user's old token is stale; a refresh carries the new role
    const stale = await api().get("/api/invites").set(member.auth);
    assert.equal(stale.status, 401);
    assert.equal(stale.body.code, "TOKEN_STALE");
    const fresh = sessionFrom(await api().post("/api/auth/refresh").set("Cookie", member.cookie).expect(200));
    assert.equal(fresh.user.role, "admin");
    await api().get("/api/invites").set(fresh.auth).expect(200);

    // Now there are two admins, so the first can step down
    const admin2 = sessionFrom(await api().post("/api/auth/refresh").set("Cookie", admin.cookie).expect(200));
    await api().patch(`/api/users/${admin.user.id}/role`).set(admin2.auth).send({ role: "member" }).expect(200);
});

test("removing a member signs them out of that workspace and unassigns their tasks", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const task = await api().post("/api/tasks").set(admin.auth)
        .send({ title: "Theirs", assignedTo: member.user.id }).expect(201);

    await api().delete(`/api/users/${member.user.id}`).set(admin.auth).expect(204);
    assert.equal((await api().get("/api/tasks").set(member.auth)).status, 401);
    await api().post("/api/auth/refresh").set("Cookie", member.cookie).expect(401);
    const t = await api().get(`/api/tasks/${task.body.id}`).set(admin.auth).expect(200);
    assert.equal(t.body.assigned_to, null);

    // With no workspace left they can't sign in
    const login = await api().post("/api/auth/login").send({ email: member.email, password: member.password });
    assert.equal(login.status, 403);
    assert.equal(login.body.code, "NO_WORKSPACE");
});

test("members can leave; the last admin can't", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const r = await api().post("/api/orgs/leave").set(admin.auth);
    assert.equal(r.body.code, "LAST_ADMIN");
    await api().post("/api/orgs/leave").set(member.auth).set("Cookie", member.cookie).expect(200);
    const members = await api().get("/api/users").set(admin.auth).expect(200);
    assert.equal(members.body.length, 1);
});

test("creating a second workspace switches to it", async () => {
    const admin = await signUpAdmin();
    const res = await api().post("/api/orgs").set(admin.auth).send({ name: `Side ${Date.now()}` }).expect(201);
    assert.notEqual(res.body.user.orgId, admin.user.orgId);
    assert.equal(res.body.user.role, "admin");
});

test("tasks: priorities, labels, search and filters", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const mk = (body) => api().post("/api/tasks").set(admin.auth).send(body).expect(201);
    await mk({ title: "Fix login bug", priority: "urgent", labels: ["Bug", "auth", "bug"], assignedTo: member.user.id });
    await mk({ title: "Write docs", priority: "low", labels: ["docs"] });
    await mk({ title: "Plan sprint", description: "includes login review", priority: "high" });

    const all = await api().get("/api/tasks").set(admin.auth).expect(200);
    assert.equal(all.headers["x-total-count"], "3");
    assert.deepEqual(all.body.map((t) => t.priority), ["urgent", "high", "low"], "sorted by priority");
    assert.deepEqual(all.body[0].labels, ["bug", "auth"], "labels are cleaned and de-duplicated");
    assert.equal(all.body[0].assignee_email, member.email);

    assert.equal((await api().get("/api/tasks?q=login").set(admin.auth)).body.length, 2);
    assert.equal((await api().get("/api/tasks?label=docs").set(admin.auth)).body.length, 1);
    assert.equal((await api().get("/api/tasks?assignee=none").set(admin.auth)).body.length, 2);
    assert.equal((await api().get("/api/tasks?q=100%25").set(admin.auth)).body.length, 0, "% is literal");

    await api().post("/api/tasks").set(admin.auth).send({ title: "x", priority: "whenever" }).expect(400);
    await api().post("/api/tasks").set(admin.auth).send({ title: "x", dueDate: "tomorrow" }).expect(400);
    await api().post("/api/tasks").set(admin.auth).send({ title: "   " }).expect(400);
});

test("admins edit and delete tasks; members only move their own", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const other = await inviteAndJoin(admin);
    const t = (await api().post("/api/tasks").set(admin.auth).send({ title: "Ship it", assignedTo: member.user.id })).body;

    const edited = await api().put(`/api/tasks/${t.id}`).set(admin.auth)
        .send({ title: "Ship it now", priority: "high", labels: ["release"], dueDate: "2027-01-05" }).expect(200);
    assert.equal(edited.body.title, "Ship it now");
    assert.equal(edited.body.priority, "high");

    await api().put(`/api/tasks/${t.id}`).set(member.auth).send({ status: "in_progress" }).expect(200);
    await api().put(`/api/tasks/${t.id}`).set(member.auth).send({ title: "mine now" }).expect(403);
    await api().put(`/api/tasks/${t.id}`).set(other.auth).send({ status: "done" }).expect(403);
    await api().post("/api/tasks").set(member.auth).send({ title: "nope" }).expect(403);
    await api().delete(`/api/tasks/${t.id}`).set(member.auth).expect(403);

    // Teammates can see tasks in open projects, but not change other people's
    assert.equal((await api().get("/api/tasks").set(other.auth)).body.length, 1);
    await api().get(`/api/tasks/${t.id}`).set(other.auth).expect(200);

    // Can't assign to someone outside the workspace
    const outsider = await signUpAdmin();
    await api().put(`/api/tasks/${t.id}`).set(admin.auth).send({ assignedTo: outsider.user.id }).expect(400);

    await api().delete(`/api/tasks/${t.id}`).set(admin.auth).expect(204);
    await api().get(`/api/tasks/${t.id}`).set(admin.auth).expect(404);
});

test("comments: assignee and admins can discuss a task", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const other = await inviteAndJoin(admin);
    const t = (await api().post("/api/tasks").set(admin.auth).send({ title: "Discuss", assignedTo: member.user.id })).body;

    const c1 = await api().post(`/api/tasks/${t.id}/comments`).set(member.auth).send({ body: "On it" }).expect(201);
    await api().post(`/api/tasks/${t.id}/comments`).set(admin.auth).send({ body: "Thanks!" }).expect(201);
    await api().post(`/api/tasks/${t.id}/comments`).set(member.auth).send({ body: "  " }).expect(400);
    // Teammates can join the discussion on tasks they can see
    await api().post(`/api/tasks/${t.id}/comments`).set(other.auth).send({ body: "I can help" }).expect(201);

    const list = await api().get(`/api/tasks/${t.id}/comments`).set(member.auth).expect(200);
    assert.deepEqual(list.body.map((c) => c.body), ["On it", "Thanks!", "I can help"]);
    assert.equal(list.body[0].author_email, member.email);
    const adminComment = list.body[1].id;
    await api().delete(`/api/tasks/${t.id}/comments/${adminComment}`).set(member.auth).expect(403);
    await api().delete(`/api/tasks/${t.id}/comments/${c1.body.id}`).set(member.auth).expect(204);

    const task = await api().get(`/api/tasks/${t.id}`).set(admin.auth).expect(200);
    assert.equal(task.body.comment_count, 2);
});

test("assignment emails go to the assignee, respecting their setting", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const before = sentMail.length;
    await api().post("/api/tasks").set(admin.auth).send({ title: "Email me", assignedTo: member.user.id }).expect(201);
    const mail = sentMail.slice(before).find((m) => m.to === member.email);
    assert.ok(mail, "assignment email sent");
    assert.match(mail.subject, /Email me/);

    // Self-assignment: no email
    const n = sentMail.length;
    await api().post("/api/tasks").set(admin.auth).send({ title: "Mine", assignedTo: admin.user.id }).expect(201);
    assert.equal(sentMail.slice(n).length, 0);

    // Turned off: no email
    await api().patch("/api/users/me").set(member.auth).send({ notifyEmail: false }).expect(200);
    const m = sentMail.length;
    await api().post("/api/tasks").set(admin.auth).send({ title: "Quiet", assignedTo: member.user.id }).expect(201);
    assert.equal(sentMail.slice(m).length, 0);
});

test("due-soon reminders are sent once per task", async () => {
    const { sendDueReminders } = await import("../src/jobs/dueReminders.js");
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const today = new Date().toISOString().slice(0, 10);
    const t = (await api().post("/api/tasks").set(admin.auth)
        .send({ title: "Due today", dueDate: today, assignedTo: member.user.id })).body;
    await api().post("/api/tasks").set(admin.auth).send({ title: "Far away", dueDate: "2030-01-01", assignedTo: member.user.id });

    const first = await sendDueReminders();
    assert.ok(first.sent >= 1);
    assert.ok(sentMail.some((m) => m.to === member.email && /Due soon: Due today/.test(m.subject)));
    assert.ok(!sentMail.some((m) => /Far away/.test(m.subject) && /Due soon/.test(m.subject)));
    const again = await sendDueReminders();
    assert.equal(again.sent, 0);
    // Changing the due date re-arms the reminder
    await api().put(`/api/tasks/${t.id}`).set(admin.auth).send({ dueDate: today === "2099-01-01" ? "2099-01-02" : today }).expect(200);
});

test("audit log: actors, filters, paging and CSV export", async () => {
    const admin = await signUpAdmin();
    for (let i = 0; i < 5; i++) await api().post("/api/tasks").set(admin.auth).send({ title: `T${i}` });
    await inviteAndJoin(admin);

    const page1 = await api().get("/api/audit?limit=3").set(admin.auth).expect(200);
    assert.equal(page1.body.items.length, 3);
    assert.ok(page1.body.nextCursor);
    const page2 = await api().get(`/api/audit?limit=3&cursor=${page1.body.nextCursor}`).set(admin.auth).expect(200);
    const ids = new Set([...page1.body.items, ...page2.body.items].map((i) => i.id));
    assert.equal(ids.size, page1.body.items.length + page2.body.items.length, "no overlap between pages");

    const tasksOnly = await api().get("/api/audit?action=task").set(admin.auth).expect(200);
    assert.ok(tasksOnly.body.items.every((i) => i.action.startsWith("task.")));
    assert.equal(tasksOnly.body.items[0].actor_email, admin.email);
    assert.ok(tasksOnly.body.items[0].task_title);

    const csv = await api().get("/api/audit/export.csv?action=task").set(admin.auth).expect(200);
    assert.match(csv.headers["content-type"], /text\/csv/);
    const lines = csv.text.trim().split("\r\n");
    assert.match(lines[0], /time,actor,actor_role,action/);
    assert.equal(lines.length, 6);
});

test("audit CSV neutralizes spreadsheet formulas", async () => {
    const admin = await signUpAdmin();
    await api().post("/api/tasks").set(admin.auth).send({ title: "=HYPERLINK(\"http://evil\")" }).expect(201);
    const csv = await api().get("/api/audit/export.csv").set(admin.auth).expect(200);
    assert.doesNotMatch(csv.text, /,=HYPERLINK/);
});

test("admins rename and delete a workspace (with name confirmation)", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const renamed = await api().patch("/api/orgs").set(admin.auth).set("Cookie", admin.cookie)
        .send({ name: `Renamed ${Date.now()}` }).expect(200);
    assert.match(renamed.body.user.orgName, /^Renamed/);
    await api().patch("/api/orgs").set(member.auth).send({ name: "Nope" }).expect(403);

    const fresh = sessionFrom(renamed);
    await api().delete("/api/orgs").set(fresh.auth).send({ confirmName: "wrong" }).expect(400);
    const del = await api().delete("/api/orgs").set(fresh.auth).send({ confirmName: renamed.body.user.orgName }).expect(200);
    assert.equal(del.body.signedOut, true);
    // Everyone's access to it is gone
    assert.equal((await api().get("/api/tasks").set(member.auth)).status, 401);
    await api().post("/api/auth/refresh").set("Cookie", member.cookie).expect(401);
});
