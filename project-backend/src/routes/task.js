const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const router = express.Router();

const {
    db,
    getSelectAllTasksQuery,
    getSearchTasksQuery,
    getSelectTaskByIdQuery,
    getInsertTaskQuery,
    getInsertFullTaskQuery,
    getUpdateTaskQuery,
    getDeleteTaskQuery
} = require("../migrate");

const {
    isS3Configured,
    isS3ObjectKey,
    uploadDocumentToS3,
    getPresignedDocumentUrl,
    deleteDocumentFromS3
} = require("../services/s3");

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png"
};
const DOCUMENTS_DIR = path.join(__dirname, "..", "..", "documents");

const sanitizeOptionalString = (value, fieldName) => {
    if (value === undefined || value === null) return { provided: false, value: null };
    if (typeof value !== "string") {
        const err = new Error(`${fieldName} must be a string`);
        err.statusCode = 400;
        throw err;
    }
    const trimmed = value.trim();
    return { provided: true, value: trimmed === "" ? null : trimmed };
};

const saveUploadedDocument = async (file) => {
    const rawData = file && typeof file === "object" ? (file.dataUrl || file.data) : null;
    if (!file || typeof file !== "object" || typeof rawData !== "string" || !rawData.trim()) {
        const err = new Error("Invalid document upload payload");
        err.statusCode = 400;
        throw err;
    }

    let mimeType = typeof file.type === "string" ? file.type.toLowerCase().trim() : "";
    let base64Data = rawData.trim();

    const dataUrlMatch = base64Data.match(/^data:([^;]+);base64,(.+)$/i);
    if (dataUrlMatch) {
        mimeType = dataUrlMatch[1].toLowerCase().trim();
        base64Data = dataUrlMatch[2];
    }

    const ext = ALLOWED_MIME_TYPES[mimeType];
    if (!ext) {
        const err = new Error("Only JPG and PNG image files are allowed");
        err.statusCode = 400;
        throw err;
    }

    const normalizedMimeType = mimeType === "image/jpg" ? "image/jpeg" : mimeType;
    const buffer = Buffer.from(base64Data, "base64");

    if (buffer.length === 0) {
        const err = new Error("Uploaded file is empty");
        err.statusCode = 400;
        throw err;
    }

    if (buffer.length > MAX_FILE_SIZE_BYTES) {
        const err = new Error("File size must be 5 MB or less");
        err.statusCode = 400;
        throw err;
    }

    const rawName = typeof file.name === "string" && file.name.trim()
        ? path.basename(file.name.trim())
        : `document${ext}`;
    const baseWithoutExt = path.parse(rawName).name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "document";
    const storedName = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${baseWithoutExt}${ext}`;

    let fileUrl;
    if (isS3Configured()) {
        fileUrl = await uploadDocumentToS3({
            buffer,
            mimeType: normalizedMimeType,
            storedName
        });
    } else {
        await fs.promises.mkdir(DOCUMENTS_DIR, { recursive: true });
        const storedPath = path.join(DOCUMENTS_DIR, storedName);
        await fs.promises.writeFile(storedPath, buffer);
        fileUrl = `/documents/${storedName}`;
    }

    return {
        fileName: rawName,
        fileUrl,
        fileType: normalizedMimeType,
        fileSize: buffer.length
    };
};

const formatTask = (t) => ({
    ...t,
    completed: Boolean(t.completed)
});

const formatTaskWithUrl = async (t) => {
    const formatted = formatTask(t);
    if (formatted.fileUrl && isS3Configured() && isS3ObjectKey(formatted.fileUrl)) {
        formatted.fileUrl = await getPresignedDocumentUrl(formatted.fileUrl);
    }
    return formatted;
};

// 1. GET Tasks (with optional search)
const getTasks = async (req, res) => {
    try {
        const { search } = req.query;

        let sql;
        let values = [];

        if (search) {
            sql = getSearchTasksQuery();
            values.push(`%${search.trim()}%`);
        } else {
            sql = getSelectAllTasksQuery();
        }

        const [tasks] = await db.execute(sql, values);
        const formattedTasks = isS3Configured()
            ? await Promise.all(tasks.map(formatTaskWithUrl))
            : tasks.map(formatTask);
        return res.status(200).json(formattedTasks);
    } catch (error) {
        console.error("GET /tasks error:", error);
        return res.status(500).json({ error: error.message });
    }
};

// 2. GET Single Task by ID
const getTaskById = async (req, res) => {
    try {
        const { id } = req.params;
        const sql = getSelectTaskByIdQuery();
        const [tasks] = await db.execute(sql, [id]);

        if (tasks.length === 0) {
            return res.status(404).json({ error: "task not found" });
        }

        const task = isS3Configured()
            ? await formatTaskWithUrl(tasks[0])
            : formatTask(tasks[0]);
        return res.status(200).json(task);
    } catch (error) {
        console.error("GET /tasks/:id error:", error);
        return res.status(500).json({ error: error.message });
    }
};

// 3. POST New Task
const createTask = async (req, res) => {
    try {
        const { title, project, assignee, dueDate, document, file } = req.body || {};

        if (!title || typeof title !== "string" || !title.trim()) {
            return res.status(400).json({ error: "title is required" });
        }

        const projectField = sanitizeOptionalString(project, "project");
        const assigneeField = sanitizeOptionalString(assignee, "assignee");
        const dueDateField = sanitizeOptionalString(dueDate, "dueDate");

        const uploadedPayload = document !== undefined ? document : file;
        let savedDoc = null;
        if (uploadedPayload !== undefined && uploadedPayload !== null) {
            savedDoc = await saveUploadedDocument(uploadedPayload);
        }

        const hasExtraFields =
            projectField.provided ||
            assigneeField.provided ||
            dueDateField.provided ||
            savedDoc !== null;

        let insertSql;
        let insertValues;

        if (!hasExtraFields) {
            insertSql = getInsertTaskQuery();
            insertValues = [title.trim()];
        } else {
            const columns = ["title"];
            insertValues = [title.trim()];

            if (projectField.provided) {
                columns.push("project");
                insertValues.push(projectField.value);
            }
            if (assigneeField.provided) {
                columns.push("assignee");
                insertValues.push(assigneeField.value);
            }
            if (dueDateField.provided) {
                columns.push("dueDate");
                insertValues.push(dueDateField.value);
            }
            if (savedDoc) {
                columns.push("fileName", "fileUrl", "fileType", "fileSize");
                insertValues.push(
                    savedDoc.fileName,
                    savedDoc.fileUrl,
                    savedDoc.fileType,
                    savedDoc.fileSize
                );
            }

            insertSql = getInsertFullTaskQuery(columns);
        }

        const [result] = await db.execute(insertSql, insertValues);

        const selectSql = getSelectTaskByIdQuery();
        const [tasks] = await db.execute(selectSql, [result.insertId]);

        const createdTask = isS3Configured()
            ? await formatTaskWithUrl(tasks[0])
            : formatTask(tasks[0]);
        return res.status(201).json(createdTask);
    } catch (error) {
        if (error.statusCode === 400) {
            return res.status(400).json({ error: error.message });
        }
        console.error("POST /tasks error:", error);
        return res.status(500).json({ error: error.message });
    }
};

// 4. PUT Update Task
const updateTask = async (req, res) => {
    try {
        const { id } = req.params;
        const {
            title,
            completed,
            project,
            assignee,
            dueDate,
            document,
            file,
            removeDocument
        } = req.body || {};

        const updates = [];
        const values = [];

        if (title !== undefined) {
            if (typeof title !== "string" || !title.trim()) {
                return res.status(400).json({ error: "valid title is required" });
            }
            updates.push("title = ?");
            values.push(title.trim());
        }

        if (completed !== undefined) {
            if (typeof completed !== "boolean") {
                return res.status(400).json({ error: "completed must be true or false" });
            }
            updates.push("completed = ?");
            values.push(completed ? 1 : 0);
        }

        const optionalUpdates = [
            ["project", project],
            ["assignee", assignee],
            ["dueDate", dueDate]
        ];
        for (const [fieldName, fieldVal] of optionalUpdates) {
            if (fieldVal !== undefined) {
                const sanitized = sanitizeOptionalString(fieldVal, fieldName);
                updates.push(`${fieldName} = ?`);
                values.push(sanitized.value);
            }
        }

        const uploadedPayload = document !== undefined ? document : file;
        const isChangingDocument =
            (uploadedPayload !== undefined && uploadedPayload !== null) ||
            removeDocument === true ||
            uploadedPayload === null;

        let previousFileUrl = null;
        if (isChangingDocument && isS3Configured()) {
            const [existingRows] = await db.execute(getSelectTaskByIdQuery(), [id]);
            if (existingRows.length === 0) {
                return res.status(404).json({ error: "task not found" });
            }
            previousFileUrl = existingRows[0].fileUrl;
        }

        if (uploadedPayload !== undefined && uploadedPayload !== null) {
            const savedDoc = await saveUploadedDocument(uploadedPayload);
            updates.push("fileName = ?", "fileUrl = ?", "fileType = ?", "fileSize = ?");
            values.push(savedDoc.fileName, savedDoc.fileUrl, savedDoc.fileType, savedDoc.fileSize);
        } else if (removeDocument === true || uploadedPayload === null) {
            updates.push("fileName = NULL", "fileUrl = NULL", "fileType = NULL", "fileSize = NULL");
        }

        if (updates.length === 0) {
            return res.status(400).json({ error: "no fields provided for update" });
        }

        values.push(id);

        const updateSql = getUpdateTaskQuery(updates);
        const [result] = await db.execute(updateSql, values);

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "task not found" });
        }

        if (previousFileUrl && isS3ObjectKey(previousFileUrl)) {
            await deleteDocumentFromS3(previousFileUrl).catch((err) => {
                console.error("Failed to delete previous S3 object:", err.message);
            });
        }

        const selectSql = getSelectTaskByIdQuery();
        const [tasks] = await db.execute(selectSql, [id]);

        const updatedTask = isS3Configured()
            ? await formatTaskWithUrl(tasks[0])
            : formatTask(tasks[0]);
        return res.status(200).json(updatedTask);
    } catch (error) {
        if (error.statusCode === 400) {
            return res.status(400).json({ error: error.message });
        }
        console.error("PUT /tasks/:id error:", error);
        return res.status(500).json({ error: error.message });
    }
};

// 5. DELETE Task
const deleteTask = async (req, res) => {
    try {
        const { id } = req.params;

        let previousFileUrl = null;
        if (isS3Configured()) {
            const [existingRows] = await db.execute(getSelectTaskByIdQuery(), [id]);
            if (existingRows.length > 0) {
                previousFileUrl = existingRows[0].fileUrl;
            }
        }

        const deleteSql = getDeleteTaskQuery();
        const [result] = await db.execute(deleteSql, [id]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "task not found" });
        }

        if (previousFileUrl && isS3ObjectKey(previousFileUrl)) {
            await deleteDocumentFromS3(previousFileUrl).catch((err) => {
                console.error("Failed to delete S3 object on task deletion:", err.message);
            });
        }

        return res.status(200).json({ message: "Task deleted successfully" });
    } catch (error) {
        console.error("DELETE /tasks/:id error:", error);
        return res.status(500).json({ error: error.message });
    }
};

// Route registrations
router.get("/", getTasks);
router.get("/:id", getTaskById);
router.post("/", createTask);
router.put("/:id", updateTask);
router.delete("/:id", deleteTask);

// Fallback PUT / with id in body
const updateTaskWithBodyId = async (req, res) => {
    const { id } = req.body || {};
    if (!id) {
        return res.status(400).json({ error: "task id is required for update" });
    }
    req.params.id = id;
    return updateTask(req, res);
};

router.put("/", updateTaskWithBodyId);

module.exports = router;
module.exports.getTasks = getTasks;
module.exports.getTaskById = getTaskById;
module.exports.createTask = createTask;
module.exports.updateTask = updateTask;
module.exports.updateTaskWithBodyId = updateTaskWithBodyId;
module.exports.deleteTask = deleteTask;
module.exports.formatTask = formatTask;
