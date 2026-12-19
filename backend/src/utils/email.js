import dns from "dns/promises";
import crypto from "crypto";
import nodemailer from "nodemailer";

// ── Validation ───────────────────────────────────────────────────────────────
// Practical RFC-5322 subset: local@domain.tld
const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

// Domains/TLDs that can never receive real mail
const RESERVED_TLDS = new Set(["local", "localhost", "test", "example", "invalid", "internal", "lan", "home", "corp"]);
const RESERVED_DOMAINS = new Set(["example.com", "example.net", "example.org"]);

// Common throwaway-inbox providers
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "sharklasers.com",
  "10minutemail.com", "10minutemail.net", "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmail.net",
  "tempmailo.com", "throwawaymail.com", "yopmail.com", "yopmail.fr", "yopmail.net", "trashmail.com",
  "trashmail.de", "getnada.com", "nada.email", "dispostable.com", "maildrop.cc", "mailnesia.com",
  "mintemail.com", "fakeinbox.com", "emailondeck.com", "mohmal.com", "mailcatch.com", "spamgourmet.com",
  "tempinbox.com", "burnermail.io", "33mail.com", "inboxkitten.com", "mail.tm", "mailsac.com",
  "moakt.com", "tmail.ws", "tmpmail.org", "tmpmail.net", "1secmail.com", "1secmail.org", "1secmail.net",
  "emailfake.com", "fakemail.net", "spambox.us", "discard.email", "mailpoof.com", "byom.de",
  "luxusmail.org", "getairmail.com", "anonaddy.me", "minuteinbox.com", "tempr.email", "harakirimail.com"
]);

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), ms)),
  ]);
}

async function domainAcceptsMail(domain) {
  try {
    const mx = await withTimeout(dns.resolveMx(domain), 5000);
    // RFC 7505 "null MX" (single record with exchange ".") means the domain refuses mail
    const usable = mx.filter((r) => r.exchange && r.exchange !== ".");
    if (usable.length > 0) return true;
    if (mx.length > 0) return false;
  } catch (e) {
    if (e.code === "ETIMEOUT" || e.code === "ESERVFAIL" || e.code === "ECONNREFUSED") {
      throw Object.assign(new Error("Could not verify the email domain right now. Please try again."), { status: 503 });
    }
    // ENOTFOUND / ENODATA → fall through to A-record fallback
  }
  // RFC 5321: with no MX, mail goes to the domain's A/AAAA record
  try {
    const a = await withTimeout(dns.resolve(domain), 5000);
    return a.length > 0;
  } catch {
    return false;
  }
}

/**
 * Fast, offline check (no DNS): format, reserved domains, disposable providers.
 * Returns an error message, or null if the address looks plausible.
 */
export function plausibilityProblem(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) return "Email is required";
  if (email.length > 254 || !EMAIL_RE.test(email)) return "Please enter a valid email address";
  const [local, domain] = email.split("@");
  if (local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes(".."))
    return "Please enter a valid email address";
  const tld = domain.split(".").pop();
  if (RESERVED_TLDS.has(tld) || RESERVED_DOMAINS.has(domain))
    return "This email domain can't receive mail. Please use a real email address";
  if (DISPOSABLE_DOMAINS.has(domain) || [...DISPOSABLE_DOMAINS].some((d) => domain.endsWith("." + d)))
    return "Temporary or disposable email addresses aren't allowed";
  return null;
}

/**
 * Throws a 400 error if the address is malformed, uses a reserved/disposable
 * domain, or the domain cannot receive email. Returns the normalized email.
 */
export async function assertDeliverableEmail(rawEmail) {
  const email = normalizeEmail(rawEmail);
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

  const problem = plausibilityProblem(email);
  if (problem) throw bad(problem);

  const domain = email.split("@")[1];
  // Tests and offline development can skip the DNS lookup; production always checks
  const skipDns = process.env.EMAIL_DNS_CHECK === "false" && process.env.NODE_ENV !== "production";
  if (!skipDns && !(await domainAcceptsMail(domain)))
    throw bad(`The domain "${domain}" doesn't accept email. Please check the address`);

  return email;
}

// ── Verification tokens ──────────────────────────────────────────────────────
export function newVerificationToken() {
  return {
    token: crypto.randomBytes(32).toString("hex"),
    expires: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
  };
}

// ── Mail sending ─────────────────────────────────────────────────────────────
// MAIL_PROVIDER picks how mail goes out:
//   brevo    → Brevo HTTP API (needs BREVO_API_KEY and a sender MAIL_FROM verified in Brevo).
//              Works on hosts that block SMTP ports, like Render's free plan.
//   sendgrid → SendGrid Web API (needs SENDGRID_API_KEY and a verified MAIL_FROM)
//   gmail    → Gmail SMTP (needs MAIL_USER and a Gmail App Password in MAIL_PASS)
//   log      → print to the server log instead of sending (local testing only)
// Left unset, it uses SendGrid if a key is present, then Gmail, then log (never in production).
export const sentMail = []; // last few "log" mails, used by automated tests

function provider() {
  const p = (process.env.MAIL_PROVIDER || "").toLowerCase();
  if (p) return p;
  if (process.env.BREVO_API_KEY) return "brevo";
  if (process.env.SENDGRID_API_KEY) return "sendgrid";
  if (process.env.MAIL_USER && process.env.MAIL_PASS) return "gmail";
  return process.env.NODE_ENV === "production" ? "none" : "log";
}

function fromAddress() {
  const email = process.env.MAIL_FROM || process.env.MAIL_USER;
  const name = process.env.MAIL_FROM_NAME || "TaskFlow";
  return { email, name };
}

let gmailTransport;
async function sendViaGmail({ to, subject, html }) {
  gmailTransport ??= nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
  });
  const from = fromAddress();
  await gmailTransport.sendMail({ from: `"${from.name}" <${from.email}>`, to, subject, html });
}

async function sendViaSendGrid({ to, subject, html }) {
  const from = fromAddress();
  if (!process.env.SENDGRID_API_KEY || !from.email)
    throw Object.assign(new Error("SendGrid needs SENDGRID_API_KEY and MAIL_FROM"), { status: 503, expose: true });
  const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from,
      subject,
      content: [{ type: "text/html", value: html }],
      tracking_settings: { click_tracking: { enable: false } }, // keep verification links untouched
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`SendGrid ${res.status}: ${body.slice(0, 300)}`);
  }
}

async function sendViaBrevo({ to, subject, html }) {
  const from = fromAddress();
  if (!process.env.BREVO_API_KEY || !from.email)
    throw Object.assign(new Error("Brevo needs BREVO_API_KEY and MAIL_FROM"), { status: 503, expose: true });
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ sender: from, to: [{ email: to }], subject, htmlContent: html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Brevo ${res.status}: ${body.slice(0, 300)}`);
  }
}

export async function sendMail({ to, subject, html }) {
  // Demo accounts use the reserved .invalid domain: there's no inbox to send to
  if (/\.demo\.taskflow\.invalid$/i.test(String(to))) return;
  const p = provider();
  try {
    if (p === "brevo") return await sendViaBrevo({ to, subject, html });
    if (p === "sendgrid") return await sendViaSendGrid({ to, subject, html });
    if (p === "gmail") return await sendViaGmail({ to, subject, html });
    if (p === "log") {
      sentMail.push({ to, subject, html, at: new Date() });
      if (sentMail.length > 50) sentMail.shift();
      if (process.env.NODE_ENV !== "test") console.log(`[mail:log] to=${to} subject="${subject}"\n${html.match(/href="([^"]+)"/)?.[1] || ""}`);
      return;
    }
    throw Object.assign(new Error("Email service is not configured on the server"), { status: 503 });
  } catch (e) {
    if (e.status) throw e;
    console.error(`Mail send failed (${p}):`, e.message);
    throw Object.assign(new Error("We couldn't send an email to that address. Please check it and try again."), { status: 502 });
  }
}

function frontendUrl() {
  return process.env.FRONTEND_URL || "http://localhost:5173";
}

function shell(title, body, buttonText, link, footer) {
  return `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#0f1117;border-radius:16px;color:#e2e8f0">
      <h1 style="font-size:24px;font-weight:700;margin-bottom:8px">${title}</h1>
      <p style="color:#94a3b8;margin-bottom:24px">${body}</p>
      <a href="${link}" style="display:inline-block;padding:14px 28px;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;border-radius:10px;text-decoration:none;font-weight:600;font-size:15px">${buttonText}</a>
      <p style="color:#64748b;font-size:12px;margin-top:24px">${footer}</p>
    </div>`;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function verifyLink(email, token) {
  return `${frontendUrl()}/verify-email?token=${token}&email=${encodeURIComponent(email)}`;
}

export async function sendVerificationEmail(email, token) {
  await sendMail({
    to: email,
    subject: "Verify your TaskFlow email",
    html: shell(
      "✉️ Confirm your email",
      "Thanks for signing up for TaskFlow. Please confirm this is your email address. This link expires in <strong>24 hours</strong>.",
      "Verify Email",
      verifyLink(email, token),
      "If you didn't create a TaskFlow account, you can safely ignore this email."
    ),
  });
}

export async function sendInviteEmail(email, token, orgName) {
  await sendMail({
    to: email,
    subject: `You've been invited to ${orgName} on TaskFlow`,
    html: shell(
      "👋 You're invited",
      `You've been invited to join <strong>${escapeHtml(orgName)}</strong> on TaskFlow. Click below to accept. If you're new to TaskFlow you'll choose your own password. This link expires in <strong>7 days</strong>.`,
      "Accept Invitation",
      `${frontendUrl()}/accept-invite?token=${token}`,
      "If you weren't expecting this invitation, you can ignore this email."
    ),
  });
}

export async function sendPasswordResetEmail(email, token) {
  const link = `${frontendUrl()}/reset-password?token=${token}&email=${encodeURIComponent(email)}`;
  await sendMail({
    to: email,
    subject: "Reset your TaskFlow password",
    html: shell(
      "🔐 Reset your password",
      "We received a request to reset the password for your TaskFlow account. Click the button below — this link expires in <strong>1 hour</strong>.",
      "Reset Password",
      link,
      "If you didn't request this, you can safely ignore this email. Your password will not change."
    ),
  });
}

function taskSummary(task) {
  const due = task.due_date ? new Date(task.due_date).toISOString().slice(0, 10) : "No due date";
  return `<strong>${escapeHtml(task.title)}</strong><br><span style="color:#64748b">Priority: ${escapeHtml(task.priority || "medium")} · Due: ${due}</span>`;
}

export async function sendTaskAssignedEmail({ to, task, orgName, assignedBy }) {
  await sendMail({
    to,
    subject: `New task in ${orgName}: ${task.title}`.slice(0, 150),
    html: shell(
      "📋 A task was assigned to you",
      `${escapeHtml(assignedBy || "Someone")} assigned you a task in <strong>${escapeHtml(orgName)}</strong>:<br><br>${taskSummary(task)}`,
      "Open TaskFlow",
      `${frontendUrl()}/my-tasks`,
      "You can turn off these emails in TaskFlow under Settings → Notifications."
    ),
  });
}

export async function sendTaskDueSoonEmail({ to, task, orgName }) {
  await sendMail({
    to,
    subject: `Due soon: ${task.title}`.slice(0, 150),
    html: shell(
      "⏰ A task is due soon",
      `This task in <strong>${escapeHtml(orgName)}</strong> is due within a day and isn't done yet:<br><br>${taskSummary(task)}`,
      "Open TaskFlow",
      `${frontendUrl()}/my-tasks`,
      "You can turn off these emails in TaskFlow under Settings → Notifications."
    ),
  });
}

export async function sendMentionEmail({ to, task, orgName, mentionedBy, excerpt }) {
  await sendMail({
    to,
    subject: `${mentionedBy || "Someone"} mentioned you: ${task.title}`.slice(0, 150),
    html: shell(
      "💬 You were mentioned",
      `${escapeHtml(mentionedBy || "Someone")} mentioned you on a task in <strong>${escapeHtml(orgName || "your workspace")}</strong>:<br><br>${taskSummary(task)}${excerpt ? `<br><br><em>“${escapeHtml(excerpt)}”</em>` : ""}`,
      "Open TaskFlow",
      `${frontendUrl()}/my-work`,
      "You can turn off these emails in TaskFlow under Settings → Notifications."
    ),
  });
}

