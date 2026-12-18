const express = require("express");
const router = express.Router();

const {
    db,
    getSelectAllTasksQuery,
    getSearchTasksQuery,
    getSelectTaskByIdQuery,
    getInsertTaskQuery,
    getUpdateTaskQuery,
    getDeleteTaskQuery
} = require("../migrate");

const formatTask = (t) => ({
    ...t,
    completed: Boolean(t.completed)
});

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
        return res.status(200).json(tasks.map(formatTask));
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

        return res.status(200).json(formatTask(tasks[0]));
    } catch (error) {
        console.error("GET /tasks/:id error:", error);
        return res.status(500).json({ error: error.message });
    }
};

// 3. POST New Task
const createTask = async (req, res) => {
    try {
        const { title } = req.body || {};

        if (!title || typeof title !== "string" || !title.trim()) {
            return res.status(400).json({ error: "title is required" });
        }

        const insertSql = getInsertTaskQuery();
        const [result] = await db.execute(insertSql, [title.trim()]);

        const selectSql = getSelectTaskByIdQuery();
        const [tasks] = await db.execute(selectSql, [result.insertId]);

        return res.status(201).json(formatTask(tasks[0]));
    } catch (error) {
        console.error("POST /tasks error:", error);
        return res.status(500).json({ error: error.message });
    }
};

// 4. PUT Update Task
const updateTask = async (req, res) => {
    try {
        const { id } = req.params;
        const { title, completed } = req.body || {};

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

        if (updates.length === 0) {
            return res.status(400).json({ error: "no fields provided for update" });
        }

        values.push(id);

        const updateSql = getUpdateTaskQuery(updates);
        const [result] = await db.execute(updateSql, values);

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "task not found" });
        }

        const selectSql = getSelectTaskByIdQuery();
        const [tasks] = await db.execute(selectSql, [id]);

        return res.status(200).json(formatTask(tasks[0]));
    } catch (error) {
        console.error("PUT /tasks/:id error:", error);
        return res.status(500).json({ error: error.message });
    }
};

// 5. DELETE Task
const deleteTask = async (req, res) => {
    try {
        const { id } = req.params;
        const deleteSql = getDeleteTaskQuery();
        const [result] = await db.execute(deleteSql, [id]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "task not found" });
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
