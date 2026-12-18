import { httpError, isUuid } from "../../utils/http.js";

export const STATUSES = ["todo", "in_progress", "done"];
export const PRIORITIES = ["low", "medium", "high", "urgent"];

/** Checks and normalizes task fields. Only fields present in `data` are returned. */
export function cleanTaskInput(data, { requireTitle = false } = {}) {
    const out = {};
    if (requireTitle || data.title !== undefined) {
        const title = String(data.title ?? "").trim();
        if (!title) throw httpError(400, "Title is required");
        if (title.length > 200) throw httpError(400, "Title must be 200 characters or fewer");
        out.title = title;
    }
    if (data.description !== undefined) {
        const d = data.description === null ? "" : String(data.description);
        if (d.length > 5000) throw httpError(400, "Description must be 5000 characters or fewer");
        out.description = d;
    }
    if (data.status !== undefined) {
        if (!STATUSES.includes(data.status)) throw httpError(400, "Invalid status");
        out.status = data.status;
    }
    if (data.priority !== undefined) {
        if (!PRIORITIES.includes(data.priority)) throw httpError(400, "Priority must be low, medium, high or urgent");
        out.priority = data.priority;
    }
    if (data.labels !== undefined) {
        if (!Array.isArray(data.labels)) throw httpError(400, "Labels must be a list");
        const labels = [...new Set(data.labels.map((l) => String(l).trim().toLowerCase()).filter(Boolean))];
        if (labels.length > 10) throw httpError(400, "A task can have at most 10 labels");
        if (labels.some((l) => l.length > 30)) throw httpError(400, "Labels must be 30 characters or fewer");
        out.labels = labels;
    }
    if (data.dueDate !== undefined) {
        if (data.dueDate === null || data.dueDate === "") out.dueDate = null;
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(data.dueDate) || isNaN(new Date(data.dueDate)))
            throw httpError(400, "Due date must be a date like 2026-12-31");
        else out.dueDate = data.dueDate;
    }
    if (data.assignedTo !== undefined) {
        if (data.assignedTo === null || data.assignedTo === "") out.assignedTo = null;
        else if (!isUuid(data.assignedTo)) throw httpError(400, "Invalid assignee");
        else out.assignedTo = data.assignedTo;
    }
    for (const key of ["projectId", "columnId"]) {
        if (data[key] === undefined) continue;
        if (!isUuid(data[key])) throw httpError(400, `Invalid ${key === "projectId" ? "project" : "column"}`);
        out[key] = data[key];
    }
    return out;
}
