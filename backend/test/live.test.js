import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { setup, teardown, api, signUpAdmin, inviteAndJoin } from "./helpers.js";

let server, port;
before(async () => {
    await setup();
    const { app } = await import("../src/app.js");
    server = app.listen(0);
    port = server.address().port;
});
after(async () => { server.close(); await teardown(); });

/** Opens the live stream for a session and collects events. */
function listen(session) {
    const events = [];
    const req = http.get({ port, path: "/api/events", headers: { Authorization: `Bearer ${session.token}` } });
    const ready = new Promise((resolve, reject) => {
        req.on("response", (res) => {
            assert.match(res.headers["content-type"], /^text\/event-stream/);
            res.setEncoding("utf8");
            let buf = "";
            res.on("data", (chunk) => {
                buf += chunk;
                let i;
                while ((i = buf.indexOf("\n\n")) !== -1) {
                    const block = buf.slice(0, i); buf = buf.slice(i + 2);
                    const data = block.split("\n").find((l) => l.startsWith("data: "));
                    if (data) events.push(JSON.parse(data.slice(6)));
                }
            });
            resolve();
        });
        req.on("error", reject);
    });
    return { events, ready, close: () => req.destroy() };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("live stream: teammates hear about task changes; private projects stay private", async () => {
    const admin = await signUpAdmin();
    const insider = await inviteAndJoin(admin);
    const outsider = await inviteAndJoin(admin);
    const secret = (await api().post("/api/projects").set(admin.auth).send({ name: "Secret", isPrivate: true, memberIds: [insider.user.id] })).body;

    const a = listen(insider), b = listen(outsider);
    await Promise.all([a.ready, b.ready]);
    await wait(150);

    const open = (await api().post("/api/tasks").set(admin.auth).send({ title: "Public work" }).expect(201)).body;
    const hidden = (await api().post("/api/tasks").set(admin.auth).send({ title: "Hidden", projectId: secret.id }).expect(201)).body;
    await api().post(`/api/tasks/${open.id}/comments`).set(admin.auth).send({ body: `@x`, mentions: [insider.user.id] }).expect(201);
    await wait(400);

    assert.ok(a.events.some((e) => e.type === "task.created" && e.taskId === open.id));
    assert.ok(a.events.some((e) => e.type === "task.created" && e.taskId === hidden.id));
    assert.ok(b.events.some((e) => e.type === "task.created" && e.taskId === open.id));
    assert.ok(!b.events.some((e) => e.taskId === hidden.id), "outsider must not hear about the private project");
    assert.ok(a.events.some((e) => e.type === "notification"), "mention notification is pushed");
    assert.ok(!b.events.some((e) => e.type === "notification"));
    // Events carry IDs only, never task content
    assert.ok(a.events.every((e) => !("title" in e)));
    a.close(); b.close();
});

test("live stream needs a valid session and other workspaces hear nothing", async () => {
    const res = await new Promise((resolve) => http.get({ port, path: "/api/events" }, resolve));
    assert.equal(res.statusCode, 401);
    res.resume();

    const one = await signUpAdmin();
    const two = await signUpAdmin();
    const s = listen(two);
    await s.ready; await wait(150);
    await api().post("/api/tasks").set(one.auth).send({ title: "Not yours" }).expect(201);
    await wait(300);
    assert.equal(s.events.length, 0);
    s.close();
});
