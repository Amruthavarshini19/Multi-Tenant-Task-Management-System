import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { authorize } from "../../middlewares/rbac.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { verifyWebhookSignature } from "./razorpay.js";
import * as billing from "./billing.service.js";
import { onBeforeWorkspaceDelete } from "../organizations/org.routes.js";
import { assertNotDemo } from "../demo/demo.service.js";

const billingRouter = Router();

// Deleting a workspace stops its subscription first
onBeforeWorkspaceDelete(billing.cancelForDeletion);

// Razorpay → us. Public, but every request must carry a valid signature.
billingRouter.post("/webhook", asyncWrap(async (req, res) => {
    const signature = req.get("x-razorpay-signature");
    if (!verifyWebhookSignature(req.rawBody, signature)) {
        console.warn("Rejected Razorpay webhook with an invalid signature");
        return res.status(400).json({ error: "Invalid signature" });
    }
    const eventId = req.get("x-razorpay-event-id") || `${req.body?.event}:${req.body?.created_at}:${req.body?.payload?.subscription?.entity?.id}`;
    const result = await billing.handleWebhook({ eventId, body: req.body });
    res.json({ ok: true, ...result });
}));

billingRouter.use(authenticate);

// Plan, limits and usage: visible to everyone in the workspace
billingRouter.get("/", asyncWrap(async (req, res) => {
    const status = await billing.getBillingStatus(req.user.orgId);
    if (req.user.role !== "admin") delete status.subscription;
    res.json(status);
}));

billingRouter.post("/checkout", authorize("admin"), asyncWrap(async (req, res) => {
    if (!String(process.env.RAZORPAY_KEY_ID || "").startsWith("rzp_test_"))
        await assertNotDemo(req.user.userId, "Paying for Pro");
    res.json(await billing.startCheckout(req.user));
}));

billingRouter.post("/verify", authorize("admin"), asyncWrap(async (req, res) => {
    res.json(await billing.confirmCheckout(req.user, {
        paymentId: req.body.razorpay_payment_id,
        signature: req.body.razorpay_signature,
    }));
}));

billingRouter.post("/cancel", authorize("admin"), asyncWrap(async (req, res) => {
    res.json(await billing.cancelAtPeriodEnd(req.user));
}));

export { billingRouter };
