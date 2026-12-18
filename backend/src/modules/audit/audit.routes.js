import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { tenantScope } from "../../middlewares/tenantScope.js";
import { authorize } from "../../middlewares/rbac.js";
import { db } from "../../config/db.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";

const auditRouter = Router();
auditRouter.use(authenticate, tenantScope, authorize("admin"));

auditRouter.get("/", asyncWrap(async (req, res) => {
    const { rows } = await db.query(
        `SELECT a.*, u.email AS actor_email, u.role AS actor_role
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.org_id = $1
         ORDER BY a.created_at DESC`,
        [req.tenantId]
    );
    res.json(rows);
}));

export { auditRouter };
