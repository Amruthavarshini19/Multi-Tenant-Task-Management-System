import crypto from "crypto";
import { httpError } from "../../utils/http.js";

// Thin Razorpay REST client (https://razorpay.com/docs/api/). RAZORPAY_API_BASE
// is only overridden in automated tests.
const apiBase = () => process.env.RAZORPAY_API_BASE || "https://api.razorpay.com/v1";

export const isConfigured = () => Boolean(
    process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAY_PRO_PLAN_ID
);

async function call(method, path, body) {
    if (!isConfigured()) throw httpError(503, "Billing isn't set up on this server yet", "BILLING_UNAVAILABLE");
    const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
    let res;
    try {
        res = await fetch(`${apiBase()}${path}`, {
            method,
            headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(15_000),
        });
    } catch (e) {
        console.error(`Razorpay ${method} ${path} failed:`, e.message);
        throw httpError(502, "Couldn't reach the payment provider. Please try again.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        console.error(`Razorpay ${method} ${path} → ${res.status}:`, JSON.stringify(data).slice(0, 500));
        throw httpError(502, data?.error?.description || "The payment provider rejected the request");
    }
    return data;
}

export const createSubscription = ({ orgId, email }) => call("POST", "/subscriptions", {
    plan_id: process.env.RAZORPAY_PRO_PLAN_ID,
    total_count: 120,          // up to 10 years of monthly renewals
    quantity: 1,
    customer_notify: 1,        // Razorpay emails receipts and payment reminders
    notes: { org_id: orgId, admin_email: email },
});

export const fetchSubscription = (id) => call("GET", `/subscriptions/${encodeURIComponent(id)}`);

export const cancelSubscription = (id, { atCycleEnd }) =>
    call("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd });

const safeEqualHex = (a, b) => {
    const x = Buffer.from(String(a || ""), "utf8");
    const y = Buffer.from(String(b || ""), "utf8");
    return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Checkout success callback: hmac_sha256(payment_id + "|" + subscription_id, key_secret). */
export function verifyCheckoutSignature({ paymentId, subscriptionId, signature }) {
    const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "")
        .update(`${paymentId}|${subscriptionId}`).digest("hex");
    return safeEqualHex(expected, signature);
}

/** Webhooks: hmac_sha256(raw request body, webhook secret). */
export function verifyWebhookSignature(rawBody, signature) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret || !rawBody) return false;
    const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    return safeEqualHex(expected, signature);
}
