import { db } from "../../config/db.js";
import { httpError } from "../../utils/http.js";
import { createAuditEntry } from "../audit/audit.service.js";
import * as rzp from "./razorpay.js";
import { PLANS, getOrgBilling, getUsage } from "./plans.js";

const PRO_STATUSES = new Set(["active", "authenticated", "pending"]); // pending = payment retrying, keep access
const ENDED_STATUSES = new Set(["halted", "completed", "expired"]);
const LIVE_STATUSES = new Set(["created", "authenticated", "active", "pending"]);

export async function getBillingStatus(orgId) {
    const [org, usage] = await Promise.all([getOrgBilling(orgId), getUsage(orgId)]);
    return {
        plan: org.effective_plan,
        plans: PLANS,
        usage,
        subscription: org.rzp_subscription_id ? {
            status: org.subscription_status,
            currentPeriodEnd: org.current_period_end,
            cancelAtPeriodEnd: org.cancel_at_period_end,
        } : null,
        billingConfigured: rzp.isConfigured(),
        keyId: rzp.isConfigured() ? process.env.RAZORPAY_KEY_ID : null,
        // Test keys: no real money moves, so the page can say so and show a test card
        testMode: rzp.isConfigured() && String(process.env.RAZORPAY_KEY_ID).startsWith("rzp_test_"),
    };
}

/**
 * Brings our copy of a workspace's plan in line with a Razorpay subscription.
 * Safe to call repeatedly with the same data (webhook retries, checkout + webhook).
 */
export async function applySubscription(sub, { orgId } = {}) {
    orgId ||= sub.notes?.org_id;
    const status = sub.status;
    const periodEnd = sub.current_end ? new Date(sub.current_end * 1000) : null;

    let plan;
    if (PRO_STATUSES.has(status)) plan = "pro";
    else if (ENDED_STATUSES.has(status)) plan = "free";
    else if (status === "cancelled") plan = periodEnd && periodEnd > new Date() ? "pro" : "free";
    else plan = null; // "created": nothing paid yet

    const { rows: [org] } = await db.query(
        `UPDATE organizations SET
            subscription_status = $3,
            current_period_end = COALESCE($4, current_period_end),
            cancel_at_period_end = CASE WHEN $3 = 'cancelled' THEN TRUE ELSE cancel_at_period_end END,
            plan = COALESCE($5, plan),
            plan_updated_at = CASE WHEN $5 IS NOT NULL AND $5 <> plan THEN NOW() ELSE plan_updated_at END
         WHERE rzp_subscription_id = $1 AND ($2::uuid IS NULL OR id = $2::uuid)
         RETURNING id, plan`, [sub.id, orgId || null, status, periodEnd, plan]);
    return org || null;
}

/** Starts (or resumes) an upgrade. Returns what the Razorpay Checkout needs. */
export async function startCheckout(user) {
    const org = await getOrgBilling(user.orgId);
    if (org.effective_plan === "pro" && !org.cancel_at_period_end)
        throw httpError(409, "This workspace is already on Pro");

    // Reuse a subscription that was created but never paid, if it's still usable
    let subId = null;
    if (org.rzp_subscription_id && org.subscription_status === "created") {
        try {
            const existing = await rzp.fetchSubscription(org.rzp_subscription_id);
            if (existing.status === "created") subId = existing.id;
        } catch { /* create a new one below */ }
    }
    if (!subId) {
        if (org.rzp_subscription_id && LIVE_STATUSES.has(org.subscription_status) && org.subscription_status !== "created")
            throw httpError(409, "This workspace already has an active subscription");
        const sub = await rzp.createSubscription({ orgId: user.orgId, email: user.email });
        subId = sub.id;
        await db.query(
            `UPDATE organizations SET rzp_subscription_id = $2, subscription_status = $3,
                    cancel_at_period_end = FALSE, billing_admin_id = $4 WHERE id = $1`,
            [user.orgId, sub.id, sub.status, user.userId]);
    }
    return {
        keyId: process.env.RAZORPAY_KEY_ID,
        subscriptionId: subId,
        orgName: org.name,
        planName: PLANS.pro.name,
        priceInr: PLANS.pro.priceInr,
    };
}

/** Called after Checkout succeeds in the browser. Verifies it really came from Razorpay. */
export async function confirmCheckout(user, { paymentId, signature }) {
    const org = await getOrgBilling(user.orgId);
    if (!org.rzp_subscription_id) throw httpError(400, "No upgrade in progress");
    // Use OUR stored subscription id, never one sent by the browser
    if (!paymentId || !rzp.verifyCheckoutSignature({ paymentId, subscriptionId: org.rzp_subscription_id, signature }))
        throw httpError(400, "Payment verification failed. If you were charged, it will be refunded or applied automatically.");
    const sub = await rzp.fetchSubscription(org.rzp_subscription_id);
    const updated = await applySubscription(sub, { orgId: user.orgId });
    // Checkout succeeded, so the mandate is authorised even if Razorpay hasn't moved it to active yet
    if (updated?.plan !== "pro" && sub.status !== "halted") {
        await db.query("UPDATE organizations SET plan = 'pro', plan_updated_at = NOW() WHERE id = $1", [user.orgId]);
    }
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "billing.upgraded",
        entityType: "organization", entityId: user.orgId, diff: { plan: "pro", subscription: org.rzp_subscription_id, paymentId } });
    return getBillingStatus(user.orgId);
}

/** Cancels at the end of the paid period; the workspace keeps Pro until then. */
export async function cancelAtPeriodEnd(user) {
    const org = await getOrgBilling(user.orgId);
    if (!org.rzp_subscription_id || !["active", "authenticated", "pending"].includes(org.subscription_status))
        throw httpError(400, "There's no active subscription to cancel");
    if (org.cancel_at_period_end) return getBillingStatus(user.orgId);
    // Not yet charged ("authenticated") or payment failing: cancel right away
    const atCycleEnd = org.subscription_status === "active";
    const sub = await rzp.cancelSubscription(org.rzp_subscription_id, { atCycleEnd });
    await db.query("UPDATE organizations SET cancel_at_period_end = TRUE WHERE id = $1", [user.orgId]);
    await applySubscription(sub, { orgId: user.orgId });
    await createAuditEntry({ orgId: user.orgId, actorId: user.userId, action: "billing.cancelled",
        entityType: "organization", entityId: user.orgId,
        diff: { plan: "pro", endsAt: org.current_period_end, immediate: !atCycleEnd } });
    return getBillingStatus(user.orgId);
}

/** Before a workspace is deleted: stop billing it immediately. */
export async function cancelForDeletion(orgId) {
    const org = await getOrgBilling(orgId);
    if (!org.rzp_subscription_id || !LIVE_STATUSES.has(org.subscription_status)) return;
    if (!rzp.isConfigured()) return;
    await rzp.cancelSubscription(org.rzp_subscription_id, { atCycleEnd: false });
}

/**
 * Razorpay webhook. Returns quickly; duplicates (same event id) are ignored.
 * The signature must already have been verified by the caller.
 */
export async function handleWebhook({ eventId, body }) {
    const sub = body?.payload?.subscription?.entity;
    const { rows: [org] } = sub ? await db.query(
        "SELECT id FROM organizations WHERE rzp_subscription_id = $1", [sub.id]) : { rows: [] };

    const { rowCount } = await db.query(
        `INSERT INTO billing_events (event_id, event, subscription_id, org_id, payload)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (event_id) DO NOTHING`,
        [eventId, body?.event || "unknown", sub?.id || null, org?.id || null, body]);
    if (rowCount === 0) return { duplicate: true };

    if (sub && body.event?.startsWith("subscription.")) {
        // Events can arrive out of order: always apply the latest state from Razorpay
        let latest = sub;
        try { latest = await rzp.fetchSubscription(sub.id); } catch { /* fall back to the payload */ }
        const updated = await applySubscription(latest);
        if (!updated) console.warn(`Webhook ${eventId}: no workspace for subscription ${sub.id}`);
    }
    return { duplicate: false };
}
