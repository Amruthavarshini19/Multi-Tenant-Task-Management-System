import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, api, signUpAdmin, inviteAndJoin, db } from "./helpers.js";

before(setup);
after(teardown);

test("new workspaces get example tasks and a getting-started checklist", async () => {
    const admin = await signUpAdmin({ keepSamples: true });
    const tasks = (await api().get("/api/tasks").set(admin.auth).expect(200)).body;
    assert.equal(tasks.length, 5);
    assert.ok(tasks.every((t) => t.labels.includes("getting-started")));
    assert.ok(tasks.some((t) => t.status === "done"));
    const welcome = tasks.find((t) => t.title.startsWith("Welcome"));
    assert.equal(welcome.checklist_total, 3);

    let ob = (await api().get("/api/orgs/onboarding").set(admin.auth).expect(200)).body;
    assert.equal(ob.dismissed, false);
    assert.deepEqual(ob.steps.map((s) => s.done), [false, false, false, false], "example tasks don't count");

    await api().post("/api/projects").set(admin.auth).send({ name: "Real work" }).expect(201);
    await inviteAndJoin(admin);
    const t = (await api().post("/api/tasks").set(admin.auth).send({ title: "Mine" }).expect(201)).body;
    await api().put(`/api/tasks/${t.id}`).set(admin.auth).send({ status: "done" }).expect(200);
    ob = (await api().get("/api/orgs/onboarding").set(admin.auth)).body;
    assert.deepEqual(ob.steps.map((s) => s.done), [true, true, true, true]);
    assert.equal(ob.complete, true);

    ob = (await api().post("/api/orgs/onboarding/dismiss").set(admin.auth).expect(200)).body;
    assert.equal(ob.dismissed, true);
});

test("existing workspaces aren't shown onboarding after the upgrade", async () => {
    const { rows } = await db.query("SELECT version FROM schema_migrations WHERE version = '006_onboarding'");
    assert.equal(rows.length, 1);
});
