import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, api, signUpAdmin, inviteAndJoin, db } from "./helpers.js";

before(setup);
after(teardown);

const createProject = (s, body) => api().post("/api/projects").set(s.auth).send(body);

test("new workspaces start with a General project and three columns", async () => {
    const admin = await signUpAdmin();
    const list = await api().get("/api/projects").set(admin.auth).expect(200);
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].name, "General");
    const p = await api().get(`/api/projects/${list.body[0].id}`).set(admin.auth).expect(200);
    assert.deepEqual(p.body.columns.map((c) => [c.name, c.category]),
        [["To Do", "todo"], ["In Progress", "in_progress"], ["Done", "done"]]);
    // Tasks created without a project land in it
    const t = await api().post("/api/tasks").set(admin.auth).send({ title: "Hello" }).expect(201);
    assert.equal(t.body.project_id, list.body[0].id);
    assert.equal(t.body.column_name, "To Do");
});

test("admins create projects; members can't", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const p = await createProject(admin, { name: "Website", color: "#0ea5e9", description: "Marketing site" }).expect(201);
    assert.equal(p.body.columns.length, 3);
    await createProject(member, { name: "Nope" }).expect(403);
    await createProject(admin, { name: "" }).expect(400);
    await createProject(admin, { name: "X", color: "red" }).expect(400);
    const seen = await api().get("/api/projects").set(member.auth).expect(200);
    assert.ok(seen.body.some((x) => x.name === "Website"));
});

test("private projects are visible only to their members and admins", async () => {
    const admin = await signUpAdmin();
    const insider = await inviteAndJoin(admin);
    const outsider = await inviteAndJoin(admin);
    const p = (await createProject(admin, { name: "Hiring", isPrivate: true, memberIds: [insider.user.id] }).expect(201)).body;
    assert.deepEqual(p.members.map((m) => m.id).sort(), [admin.user.id, insider.user.id].sort());
    const task = (await api().post("/api/tasks").set(admin.auth).send({ title: "Interview", projectId: p.id }).expect(201)).body;

    assert.ok((await api().get("/api/projects").set(insider.auth)).body.some((x) => x.id === p.id));
    assert.ok(!(await api().get("/api/projects").set(outsider.auth)).body.some((x) => x.id === p.id));
    await api().get(`/api/projects/${p.id}`).set(outsider.auth).expect(404);
    await api().get(`/api/tasks/${task.id}`).set(outsider.auth).expect(404);
    assert.ok(!(await api().get("/api/tasks").set(outsider.auth)).body.some((x) => x.id === task.id));
    await api().post(`/api/tasks/${task.id}/comments`).set(outsider.auth).send({ body: "hi" }).expect(404);

    // Can't assign to someone who can't see the project
    await api().put(`/api/tasks/${task.id}`).set(admin.auth).send({ assignedTo: outsider.user.id }).expect(400);
    await api().put(`/api/tasks/${task.id}`).set(admin.auth).send({ assignedTo: insider.user.id }).expect(200);

    // Removing someone from the workspace removes them from private projects
    await api().delete(`/api/users/${insider.user.id}`).set(admin.auth).expect(204);
    const { rows } = await db.query("SELECT 1 FROM project_members WHERE user_id = $1", [insider.user.id]);
    assert.equal(rows.length, 0);
});

test("custom columns: add, rename, change type, reorder, delete with move", async () => {
    const admin = await signUpAdmin();
    const p = (await createProject(admin, { name: "Product" })).body;
    const [todo, doing, done] = p.columns;

    let res = await api().post(`/api/projects/${p.id}/columns`).set(admin.auth).send({ name: "Review", category: "in_progress" }).expect(201);
    const review = res.body.columns.find((c) => c.name === "Review");
    await api().post(`/api/projects/${p.id}/columns`).set(admin.auth).send({ name: "Bad", category: "later" }).expect(400);

    res = await api().put(`/api/projects/${p.id}/columns/order`).set(admin.auth)
        .send({ columnIds: [todo.id, doing.id, review.id, done.id] }).expect(200);
    assert.deepEqual(res.body.columns.map((c) => c.name), ["To Do", "In Progress", "Review", "Done"]);
    await api().put(`/api/projects/${p.id}/columns/order`).set(admin.auth).send({ columnIds: [todo.id] }).expect(400);

    const t = (await api().post("/api/tasks").set(admin.auth).send({ title: "Spec", projectId: p.id, columnId: review.id }).expect(201)).body;
    assert.equal(t.status, "in_progress");

    // Changing a column's type updates its tasks' status
    await api().patch(`/api/projects/${p.id}/columns/${review.id}`).set(admin.auth).send({ name: "Ready to ship", category: "done" }).expect(200);
    assert.equal((await api().get(`/api/tasks/${t.id}`).set(admin.auth)).body.status, "done");

    // A column with tasks needs somewhere to move them
    const del = await api().delete(`/api/projects/${p.id}/columns/${review.id}`).set(admin.auth).send({});
    assert.equal(del.body.code, "COLUMN_NOT_EMPTY");
    await api().delete(`/api/projects/${p.id}/columns/${review.id}`).set(admin.auth).send({ moveTo: todo.id }).expect(200);
    const moved = (await api().get(`/api/tasks/${t.id}`).set(admin.auth)).body;
    assert.equal(moved.column_id, todo.id);
    assert.equal(moved.status, "todo");
});

test("drag and drop keeps the order you set", async () => {
    const admin = await signUpAdmin();
    const member = await inviteAndJoin(admin);
    const p = (await createProject(admin, { name: "Ordering" })).body;
    const [todo, doing] = p.columns;
    const mk = (title, extra = {}) => api().post("/api/tasks").set(admin.auth).send({ title, projectId: p.id, ...extra });
    const a = (await mk("A")).body, b = (await mk("B")).body, c = (await mk("C", { assignedTo: member.user.id })).body;
    const order = async (col) => (await api().get(`/api/tasks?projectId=${p.id}`).set(admin.auth)).body
        .filter((t) => t.column_id === col).map((t) => t.title);

    assert.deepEqual(await order(todo.id), ["A", "B", "C"]);
    await api().put(`/api/tasks/${c.id}/move`).set(admin.auth).send({ columnId: todo.id, index: 0 }).expect(200);
    assert.deepEqual(await order(todo.id), ["C", "A", "B"]);
    await api().put(`/api/tasks/${a.id}/move`).set(admin.auth).send({ columnId: doing.id, index: 0 }).expect(200);
    assert.deepEqual(await order(todo.id), ["C", "B"]);
    assert.deepEqual(await order(doing.id), ["A"]);
    // Many moves into the same gap still keep a stable order
    for (let i = 0; i < 60; i++) await api().put(`/api/tasks/${(i % 2 ? b : c).id}/move`).set(admin.auth).send({ columnId: todo.id, index: 1 });
    assert.equal((await order(todo.id)).length, 2);

    // Members move only their own tasks, and can't move into another project's column
    await api().put(`/api/tasks/${c.id}/move`).set(member.auth).send({ columnId: doing.id, index: 0 }).expect(200);
    await api().put(`/api/tasks/${b.id}/move`).set(member.auth).send({ columnId: doing.id, index: 0 }).expect(403);
    const other = (await createProject(admin, { name: "Other" })).body;
    await api().put(`/api/tasks/${b.id}/move`).set(admin.auth).send({ columnId: other.columns[0].id }).expect(400);
});

test("moving a task to another project, archiving and deleting projects", async () => {
    const admin = await signUpAdmin();
    const p1 = (await createProject(admin, { name: "One" })).body;
    const p2 = (await createProject(admin, { name: "Two" })).body;
    const t = (await api().post("/api/tasks").set(admin.auth).send({ title: "Wander", projectId: p1.id, status: "in_progress" })).body;
    const moved = (await api().put(`/api/tasks/${t.id}`).set(admin.auth).send({ projectId: p2.id }).expect(200)).body;
    assert.equal(moved.project_id, p2.id);
    assert.equal(moved.column_name, "In Progress");

    await api().patch(`/api/projects/${p2.id}`).set(admin.auth).send({ archived: true }).expect(200);
    assert.ok(!(await api().get("/api/projects").set(admin.auth)).body.some((x) => x.id === p2.id));
    await api().post("/api/tasks").set(admin.auth).send({ title: "x", projectId: p2.id }).expect(400);

    await api().delete(`/api/projects/${p2.id}`).set(admin.auth).send({ confirmName: "wrong" }).expect(400);
    await api().delete(`/api/projects/${p2.id}`).set(admin.auth).send({ confirmName: "Two" }).expect(204);
    await api().get(`/api/tasks/${t.id}`).set(admin.auth).expect(404);
});
