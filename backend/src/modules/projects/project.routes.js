import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { authorize } from "../../middlewares/rbac.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import * as projects from "./project.service.js";

const projectRouter = Router();
projectRouter.use(authenticate);

projectRouter.get("/", asyncWrap(async (req, res) => {
    res.json(await projects.listProjects(req.user, { includeArchived: req.query.archived === "true" }));
}));
projectRouter.get("/:id", asyncWrap(async (req, res) => {
    res.json(await projects.getProjectDetails(req.user, req.params.id));
}));

// Admins manage projects and their columns
const admin = authorize("admin");
projectRouter.post("/", admin, asyncWrap(async (req, res) => {
    res.status(201).json(await projects.createProject(req.user, req.body));
}));
projectRouter.patch("/:id", admin, asyncWrap(async (req, res) => {
    res.json(await projects.updateProject(req.user, req.params.id, req.body));
}));
projectRouter.delete("/:id", admin, asyncWrap(async (req, res) => {
    await projects.deleteProject(req.user, req.params.id, req.body || {});
    res.status(204).send();
}));
projectRouter.post("/:id/columns", admin, asyncWrap(async (req, res) => {
    res.status(201).json(await projects.addColumn(req.user, req.params.id, req.body));
}));
projectRouter.put("/:id/columns/order", admin, asyncWrap(async (req, res) => {
    res.json(await projects.reorderColumns(req.user, req.params.id, req.body.columnIds));
}));
projectRouter.patch("/:id/columns/:columnId", admin, asyncWrap(async (req, res) => {
    res.json(await projects.updateColumn(req.user, req.params.id, req.params.columnId, req.body));
}));
projectRouter.delete("/:id/columns/:columnId", admin, asyncWrap(async (req, res) => {
    res.json(await projects.deleteColumn(req.user, req.params.id, req.params.columnId, req.body || {}));
}));

export { projectRouter };
