import { Router } from "express";
import * as taskController from "./task.controller.js";
import { authenticate } from "../../middlewares/auth.js";
import { tenantScope } from "../../middlewares/tenantScope.js";
import { authorize } from "../../middlewares/rbac.js";
import { taskExtrasRouter } from "./task.extras.routes.js";

const taskRouter = Router();

taskRouter.use(authenticate, tenantScope);

taskRouter.get("/", taskController.getTasks);
taskRouter.get("/stats", taskController.getStats);
taskRouter.get("/:id", taskController.getTask);
// Only admins create and delete tasks; members can update status on tasks assigned to them
taskRouter.post("/", authorize("admin"), taskController.createTask);
taskRouter.put("/:id", taskController.updateTask);
taskRouter.put("/:id/move", taskController.moveTask);
taskRouter.delete("/:id", authorize("admin"), taskController.deleteTask);

// Comments: anyone who can see the task
taskRouter.get("/:id/comments", taskController.listComments);
taskRouter.post("/:id/comments", taskController.addComment);
taskRouter.delete("/:id/comments/:commentId", taskController.deleteComment);

// Checklist, attachments and history
taskRouter.use("/:id", taskExtrasRouter);

export { taskRouter };
