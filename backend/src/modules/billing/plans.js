import { db } from "../../config/db.js";
import { httpError } from "../../utils/http.js";

// Prices are for display; the amount actually charged is set on the Razorpay plan.
export const PLANS = {
    free: { id: "free", name: "Free", priceInr: 0, limits: { members: 5, tasks: 100, storageMb: Number(process.env.FREE_STORAGE_MB || 50) } },
    pro: { id: "pro", name: "Pro", priceInr: Number(process.env.PRO_PRICE_INR || 799), limits: { members: null, tasks: null, storageMb: Number(process.env.PRO_STORAGE_MB || 500) } },
};

/**
 * The plan a workspace is on right now. A cancelled Pro subscription stays Pro
 * until the end of the period that was already paid for.
 */
export function effectivePlan(org) {
    if (org.plan !== "pro") return "free";
    const ended = org.current_period_end && new Date(org.current_period_end) < new Date();
    if (org.subscription_status === "cancelled" && ended) return "free";
    return "pro";
}

export async function getOrgBilling(orgId, client = db) {
    const { rows: [org] } = await client.query(
        `SELECT id, name, plan, rzp_subscription_id, subscription_status, current_period_end,
                cancel_at_period_end, billing_admin_id, plan_updated_at, is_demo
         FROM organizations WHERE id = $1`, [orgId]);
    if (!org) throw httpError(404, "Workspace not found");
    return { ...org, effective_plan: effectivePlan(org) };
}

export async function getUsage(orgId) {
    const { rows: [u] } = await db.query(
        `SELECT
            (SELECT count(*)::int FROM memberships WHERE org_id = $1) AS members,
            (SELECT count(*)::int FROM invitations WHERE org_id = $1 AND accepted_at IS NULL
                AND revoked_at IS NULL AND expires_at > NOW()) AS pending_invites,
            (SELECT count(*)::int FROM tasks WHERE org_id = $1) AS tasks,
            (SELECT COALESCE(sum(size_bytes), 0)::bigint FROM task_attachments WHERE org_id = $1) AS storage_bytes`, [orgId]);
    u.storage_bytes = Number(u.storage_bytes);
    return u;
}

const limitError = (what, max) => httpError(402,
    `The Free plan allows up to ${max} ${what}. Upgrade to Pro for unlimited ${what}.`, "PLAN_LIMIT");

/** Members and pending invitations both count toward the member limit. */
export async function assertCanAddMember(orgId) {
    const org = await getOrgBilling(orgId);
    const max = PLANS[org.effective_plan].limits.members;
    if (max === null) return;
    const u = await getUsage(orgId);
    if (u.members + u.pending_invites >= max) throw limitError("members", max);
}

export async function assertCanAddTask(orgId) {
    const org = await getOrgBilling(orgId);
    const max = PLANS[org.effective_plan].limits.tasks;
    if (max === null) return;
    const u = await getUsage(orgId);
    if (u.tasks >= max) throw limitError("tasks", max);
}

export async function assertCanStore(orgId, bytes) {
    const org = await getOrgBilling(orgId);
    if (org.is_demo) {
        const { storage_bytes } = await getUsage(orgId);
        const demoMb = Number(process.env.DEMO_STORAGE_MB || 5);
        if (storage_bytes + bytes > demoMb * 1024 * 1024)
            throw httpError(402, `Demo workspaces can hold ${demoMb} MB of files. Sign up for a free workspace for more.`, "PLAN_LIMIT");
        return;
    }
    const maxMb = PLANS[org.effective_plan].limits.storageMb;
    const u = await getUsage(orgId);
    if (u.storage_bytes + bytes > maxMb * 1024 * 1024) {
        const msg = org.effective_plan === "free"
            ? `The Free plan includes ${maxMb} MB of file storage. Delete some files or upgrade to Pro.`
            : `This workspace has used its ${maxMb >= 1024 ? `${Math.round(maxMb / 1024)} GB` : `${maxMb} MB`} of file storage.`;
        throw httpError(402, msg, "PLAN_LIMIT");
    }
}
