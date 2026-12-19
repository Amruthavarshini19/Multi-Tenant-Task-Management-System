import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { sendMail } from "../src/utils/email.js";

// Brevo is called over HTTPS; check the request we build without hitting the network.
let calls = [];
const realFetch = globalThis.fetch;
const env = { ...process.env };

before(() => {
    globalThis.fetch = async (url, opts) => {
        calls.push({ url, opts });
        return new Response(JSON.stringify({ messageId: "x" }), { status: 201 });
    };
    Object.assign(process.env, { MAIL_PROVIDER: "brevo", BREVO_API_KEY: "test-key", MAIL_FROM: "team@taskflow.example", MAIL_FROM_NAME: "TaskFlow" });
});
after(() => { globalThis.fetch = realFetch; process.env = env; });

test("Brevo: sends through the HTTP API with the API key header", async () => {
    await sendMail({ to: "someone@gmail.com", subject: "Hello", html: "<p>Hi</p>" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(calls[0].opts.headers["api-key"], "test-key");
    const body = JSON.parse(calls[0].opts.body);
    assert.deepEqual(body.sender, { email: "team@taskflow.example", name: "TaskFlow" });
    assert.deepEqual(body.to, [{ email: "someone@gmail.com" }]);
    assert.equal(body.htmlContent, "<p>Hi</p>");
});

test("Brevo: a rejected send becomes a friendly 502", async () => {
    globalThis.fetch = async () => new Response('{"code":"unauthorized"}', { status: 401 });
    await assert.rejects(sendMail({ to: "someone@gmail.com", subject: "x", html: "x" }), (e) => e.status === 502);
});
