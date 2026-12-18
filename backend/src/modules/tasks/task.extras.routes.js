import { Router } from "express";
import multer from "multer";
import { asyncWrap } from "../../middlewares/errorHandler.js";
import { httpError } from "../../utils/http.js";
import * as extras from "./task.extras.js";

// Mounted under /api/tasks/:id (after authentication)
const router = Router({ mergeParams: true });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

router.get("/checklist", asyncWrap(async (req, res) => res.json(await extras.listChecklist(req.user, req.params.id))));
router.post("/checklist", asyncWrap(async (req, res) => res.status(201).json(await extras.addChecklistItem(req.user, req.params.id, req.body))));
router.patch("/checklist/:itemId", asyncWrap(async (req, res) => res.json(await extras.updateChecklistItem(req.user, req.params.id, req.params.itemId, req.body))));
router.delete("/checklist/:itemId", asyncWrap(async (req, res) => res.json(await extras.deleteChecklistItem(req.user, req.params.id, req.params.itemId))));

router.get("/attachments", asyncWrap(async (req, res) => res.json(await extras.listAttachments(req.user, req.params.id))));
router.post("/attachments", (req, res, next) => upload.single("file")(req, res, (err) => {
    if (err?.code === "LIMIT_FILE_SIZE") return next(httpError(413, "Files can be at most 10 MB"));
    if (err) return next(httpError(400, "Upload failed"));
    next();
}), asyncWrap(async (req, res) => res.status(201).json(await extras.addAttachment(req.user, req.params.id, req.file))));
router.get("/attachments/:attachmentId", asyncWrap(async (req, res) => {
    const f = await extras.getAttachmentFile(req.user, req.params.id, req.params.attachmentId);
    // Uploaded files are untrusted: never let the browser run them as a page
    res.set({
        "Content-Type": f.inline ? f.content_type : "application/octet-stream",
        "Content-Length": String(f.size_bytes),
        "Content-Disposition": `${f.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
        "Content-Security-Policy": "sandbox; default-src 'none'",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
    });
    res.send(f.data);
}));
router.delete("/attachments/:attachmentId", asyncWrap(async (req, res) => res.json(await extras.deleteAttachment(req.user, req.params.id, req.params.attachmentId))));

router.get("/activity", asyncWrap(async (req, res) => res.json(await extras.getActivity(req.user, req.params.id))));

export { router as taskExtrasRouter };
