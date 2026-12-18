const {
    getTasks,
    getTaskById,
    createTask,
    updateTask,
    updateTaskWithBodyId,
    deleteTask
} = require("./src/routes/task");

const {
    db,
    getSelectAllTasksQuery,
    getSearchTasksQuery,
    getSelectTaskByIdQuery,
    getInsertTaskQuery,
    getUpdateTaskQuery,
    getDeleteTaskQuery
} = require("./src/migrate");

jest.mock("./src/migrate", () => ({
    db: {
        execute: jest.fn()
    },
    getSelectAllTasksQuery: jest.fn(() => "SELECT * FROM tasks ORDER BY id ASC"),
    getSearchTasksQuery: jest.fn(() => "SELECT * FROM tasks WHERE title LIKE ? ORDER BY id ASC"),
    getSelectTaskByIdQuery: jest.fn(() => "SELECT * FROM tasks WHERE id = ?"),
    getInsertTaskQuery: jest.fn(() => "INSERT INTO tasks (title) VALUES (?)"),
    getUpdateTaskQuery: jest.fn((updates) => `UPDATE tasks SET ${updates.join(", ")} WHERE id = ?`),
    getDeleteTaskQuery: jest.fn(() => "DELETE FROM tasks WHERE id = ?")
}));

describe("Comprehensive Unit Tests for All API Calls in task.js", () => {
    let req;
    let res;

    beforeEach(() => {
        jest.clearAllMocks();

        req = {
            query: {},
            params: {},
            body: {}
        };

        res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn()
        };

        // Silence expected console.error outputs during error tests
        jest.spyOn(console, "error").mockImplementation(() => { });
    });

    afterEach(() => {
        console.error.mockRestore();
    });

    // 1. GET task
    describe("1. GET /tasks (getTasks)", () => {
        test("should return all tasks with 200 status when no search query is provided", async () => {
            const mockRows = [
                { id: 1, title: "Task 1", completed: 0, createdAt: "2026-11-28" },
                { id: 2, title: "Task 2", completed: 1, createdAt: "2026-11-28" }
            ];
            db.execute.mockResolvedValue([mockRows]);

            await getTasks(req, res);

            expect(getSelectAllTasksQuery).toHaveBeenCalled();
            expect(db.execute).toHaveBeenCalledWith("SELECT * FROM tasks ORDER BY id ASC", []);
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith([
                { id: 1, title: "Task 1", completed: false, createdAt: "2026-11-28" },
                { id: 2, title: "Task 2", completed: true, createdAt: "2026-11-28" }
            ]);
        });

        test("should return filtered tasks when search query is provided", async () => {
            req.query.search = "grocery";
            const mockRows = [
                { id: 3, title: "Buy grocery", completed: 0, createdAt: "2026-11-28" }
            ];
            db.execute.mockResolvedValue([mockRows]);

            await getTasks(req, res);

            expect(getSearchTasksQuery).toHaveBeenCalled();
            expect(db.execute).toHaveBeenCalledWith(
                "SELECT * FROM tasks WHERE title LIKE ? ORDER BY id ASC",
                ["%grocery%"]
            );
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith([
                { id: 3, title: "Buy grocery", completed: false, createdAt: "2026-11-28" }
            ]);
        });

        test("should return 500 status when database fails", async () => {
            db.execute.mockRejectedValue(new Error("Database connection failed"));

            await getTasks(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith({ error: "Database connection failed" });
        });
    });

    // 2. GET by id
    describe("2. GET /tasks/:id (getTaskById)", () => {
        test("should return single task with 200 status when task exists", async () => {
            req.params.id = "1";
            const mockRow = { id: 1, title: "Learn Unit Testing", completed: 1, createdAt: "2026-11-28" };
            db.execute.mockResolvedValue([[mockRow]]);

            await getTaskById(req, res);

            expect(getSelectTaskByIdQuery).toHaveBeenCalled();
            expect(db.execute).toHaveBeenCalledWith("SELECT * FROM tasks WHERE id = ?", ["1"]);
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({
                id: 1,
                title: "Learn Unit Testing",
                completed: true,
                createdAt: "2026-11-28"
            });
        });

        test("should return 404 status when task does not exist", async () => {
            req.params.id = "999";
            db.execute.mockResolvedValue([[]]); 

            await getTaskById(req, res);

            expect(res.status).toHaveBeenCalledWith(404);
            expect(res.json).toHaveBeenCalledWith({ error: "task not found" });
        });

        test("should return 500 status when database fails", async () => {
            req.params.id = "1";
            db.execute.mockRejectedValue(new Error("Query failed"));

            await getTaskById(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith({ error: "Query failed" });
        });
    });

    // 3. POST task
    describe("3. POST /tasks (createTask)", () => {
        test("should return 400 when title is missing or empty string", async () => {
            req.body = { title: "   " };

            await createTask(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "title is required" });
            expect(db.execute).not.toHaveBeenCalled();
        });

        test("should return 400 when req.body is undefined", async () => {
            req.body = undefined;

            await createTask(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "title is required" });
        });

        test("should return 400 when title is not a string", async () => {
            req.body = { title: 12345 };

            await createTask(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "title is required" });
        });

        test("should insert new task and return 201 status with created task", async () => {
            req.body = { title: "New Assignment" };

            const insertResult = { insertId: 10 };
            const insertedRow = { id: 10, title: "New Assignment", completed: 0, createdAt: "2026-11-28" };

            // 1st call: INSERT, 2nd call: SELECT by insertId
            db.execute
                .mockResolvedValueOnce([insertResult])
                .mockResolvedValueOnce([[insertedRow]]);

            await createTask(req, res);

            expect(getInsertTaskQuery).toHaveBeenCalled();
            expect(db.execute).toHaveBeenNthCalledWith(1, "INSERT INTO tasks (title) VALUES (?)", ["New Assignment"]);
            expect(getSelectTaskByIdQuery).toHaveBeenCalled();
            expect(db.execute).toHaveBeenNthCalledWith(2, "SELECT * FROM tasks WHERE id = ?", [10]);
            expect(res.status).toHaveBeenCalledWith(201);
            expect(res.json).toHaveBeenCalledWith({
                id: 10,
                title: "New Assignment",
                completed: false,
                createdAt: "2026-11-28"
            });
        });

        test("should return 500 status when insert fails in database", async () => {
            req.body = { title: "Valid Title" };
            db.execute.mockRejectedValue(new Error("Insert error"));

            await createTask(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith({ error: "Insert error" });
        });
    });

    // 4. PUT task
    describe("4. PUT /tasks/:id (updateTask)", () => {
        test("should return 400 when no fields are provided for update", async () => {
            req.params.id = "5";
            req.body = {};

            await updateTask(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "no fields provided for update" });
            expect(db.execute).not.toHaveBeenCalled();
        });

        test("should return 400 when req.body is undefined in updateTask", async () => {
            req.params.id = "5";
            req.body = undefined;

            await updateTask(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "no fields provided for update" });
        });

        test("should return 400 when title is an empty string", async () => {
            req.params.id = "5";
            req.body = { title: "   " };

            await updateTask(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "valid title is required" });
        });

        test("should return 400 when completed is not boolean", async () => {
            req.params.id = "5";
            req.body = { completed: "yes" };

            await updateTask(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "completed must be true or false" });
        });

        test("should return 404 when task to update does not exist", async () => {
            req.params.id = "999";
            req.body = { title: "Updated Title" };

            db.execute.mockResolvedValueOnce([{ affectedRows: 0 }]);

            await updateTask(req, res);

            expect(res.status).toHaveBeenCalledWith(404);
            expect(res.json).toHaveBeenCalledWith({ error: "task not found" });
        });

        test("should update task title and completed status, returning 200 with updated task", async () => {
            req.params.id = "5";
            req.body = { title: "Updated Title", completed: true };

            const updateResult = { affectedRows: 1 };
            const updatedRow = { id: 5, title: "Updated Title", completed: 1, updatedAt: "2026-11-28" };

            // 1st call: UPDATE, 2nd call: SELECT updated task
            db.execute
                .mockResolvedValueOnce([updateResult])
                .mockResolvedValueOnce([[updatedRow]]);

            await updateTask(req, res);

            expect(getUpdateTaskQuery).toHaveBeenCalledWith(["title = ?", "completed = ?"]);
            expect(db.execute).toHaveBeenNthCalledWith(1, "UPDATE tasks SET title = ?, completed = ? WHERE id = ?", [
                "Updated Title",
                1,
                "5"
            ]);
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({
                id: 5,
                title: "Updated Title",
                completed: true,
                updatedAt: "2026-11-28"
            });
        });

        test("should update task completed status to false (0 in MySQL)", async () => {
            req.params.id = "5";
            req.body = { completed: false };

            const updateResult = { affectedRows: 1 };
            const updatedRow = { id: 5, title: "Original Title", completed: 0, updatedAt: "2026-11-28" };

            db.execute
                .mockResolvedValueOnce([updateResult])
                .mockResolvedValueOnce([[updatedRow]]);

            await updateTask(req, res);

            expect(db.execute).toHaveBeenNthCalledWith(1, "UPDATE tasks SET completed = ? WHERE id = ?", [
                0,
                "5"
            ]);
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({
                id: 5,
                title: "Original Title",
                completed: false,
                updatedAt: "2026-11-28"
            });
        });

        test("should return 500 status when update query fails", async () => {
            req.params.id = "5";
            req.body = { title: "Updated Title" };

            db.execute.mockRejectedValue(new Error("Update failed"));

            await updateTask(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith({ error: "Update failed" });
        });
    });

    // 5. DELETE task
    describe("5. DELETE /tasks/:id (deleteTask)", () => {
        test("should return 404 when task to delete does not exist", async () => {
            req.params.id = "999";
            db.execute.mockResolvedValueOnce([{ affectedRows: 0 }]);

            await deleteTask(req, res);

            expect(getDeleteTaskQuery).toHaveBeenCalled();
            expect(db.execute).toHaveBeenCalledWith("DELETE FROM tasks WHERE id = ?", ["999"]);
            expect(res.status).toHaveBeenCalledWith(404);
            expect(res.json).toHaveBeenCalledWith({ error: "task not found" });
        });

        test("should delete task and return 200 with success message", async () => {
            req.params.id = "5";
            db.execute.mockResolvedValueOnce([{ affectedRows: 1 }]);

            await deleteTask(req, res);

            expect(getDeleteTaskQuery).toHaveBeenCalled();
            expect(db.execute).toHaveBeenCalledWith("DELETE FROM tasks WHERE id = ?", ["5"]);
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({ message: "Task deleted successfully" });
        });

        test("should return 500 status when delete query fails", async () => {
            req.params.id = "5";
            db.execute.mockRejectedValue(new Error("Delete failed"));

            await deleteTask(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith({ error: "Delete failed" });
        });
    });

    // 6. PUT fallback when id is passed in body
    describe("6. PUT / (updateTaskWithBodyId)", () => {
        test("should return 400 when id is missing from req.body", async () => {
            req.body = { title: "Updated Title" }; 

            await updateTaskWithBodyId(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "task id is required for update" });
            expect(db.execute).not.toHaveBeenCalled();
        });

        test("should return 400 when req.body is undefined", async () => {
            req.body = undefined;

            await updateTaskWithBodyId(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "task id is required for update" });
        });

        test("should set req.params.id from req.body.id and update task successfully", async () => {
            req.body = { id: 7, title: "Title from body id", completed: true };

            const updateResult = { affectedRows: 1 };
            const updatedRow = { id: 7, title: "Title from body id", completed: 1, updatedAt: "2026-11-29" };

            db.execute.mockResolvedValueOnce([updateResult]).mockResolvedValueOnce([[updatedRow]]);

            await updateTaskWithBodyId(req, res);

            expect(req.params.id).toBe(7);
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({
                id: 7,
                title: "Title from body id",
                completed: true,
                updatedAt: "2026-11-29"
            });
        });
    });
});
