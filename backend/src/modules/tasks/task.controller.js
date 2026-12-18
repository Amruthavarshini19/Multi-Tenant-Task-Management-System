import * as taskService from "./task.service.js";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { assertCanAddTask } from "../billing/plans.js";

export const getTasks = asyncWrap(async (req, res) => {
    const { rows, total } = await taskService.listTasks(req.user, req.query);
    res.set("X-Total-Count", String(total));
    res.json(rows);
});

export const getStats = asyncWrap(async (req, res) => {
    res.json(await taskService.getStats(req.user));
});

export const getTask = asyncWrap(async (req, res) => {
    res.json(await taskService.getTask(req.user, req.params.id));
});

export const createTask = asyncWrap(async (req, res) => {
    await assertCanAddTask(req.user.orgId);
    res.status(201).json(await taskService.createTask(req.user, req.body));
});

export const updateTask = asyncWrap(async (req, res) => {
    res.json(await taskService.updateTask(req.user, req.params.id, req.body));
});

export const moveTask = asyncWrap(async (req, res) => {
    res.json(await taskService.moveTask(req.user, req.params.id, req.body));
});

export const deleteTask = asyncWrap(async (req, res) => {
    await taskService.deleteTask(req.user, req.params.id);
    res.status(204).send();
});

export const listComments = asyncWrap(async (req, res) => {
    res.json(await taskService.listComments(req.user, req.params.id));
});

export const addComment = asyncWrap(async (req, res) => {
    res.status(201).json(await taskService.addComment(req.user, req.params.id, req.body.body, req.body.mentions));
});

export const deleteComment = asyncWrap(async (req, res) => {
    await taskService.deleteComment(req.user, req.params.id, req.params.commentId);
    res.status(204).send();
});
