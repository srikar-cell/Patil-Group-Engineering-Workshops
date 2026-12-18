const request = require("supertest");
const app = require("./src/server");
const { db, initDatabase } = require("./src/migrate");

describe("Integration Testing for Tasks API (task.js with MySQL Database)", () => {
    let createdTaskId;
    beforeAll(async () => {
        await initDatabase();
    });
    afterAll(async () => {
        if (createdTaskId) {
            await db.execute("DELETE FROM tasks WHERE id = ?", [createdTaskId]);
        }
        await db.end();
    });
    // Test 1: GET API call
    test("1. GET /api/tasks - should fetch tasks from database including the new task", async () => {
        const response = await request(app).get("/api/tasks");

        expect(response.status).toBe(200);
        expect(Array.isArray(response.body)).toBe(true);

        const found = response.body.find((t) => t.id === createdTaskId);
        expect(found).toBeDefined();
        expect(found.title).toBe("Integration Test Task");
    });

    // Test 2: GET Search tasks from database
    test("2. GET /api/tasks?search=... - should filter tasks matching the search query", async () => {
        const response = await request(app).get("/api/tasks?search=Integration");

        expect(response.status).toBe(200);
        expect(Array.isArray(response.body)).toBe(true);

        const matches = response.body.filter((t) =>
            t.title.toLowerCase().includes("integration")
        );
        expect(matches.length).toBeGreaterThan(0);
    });

    // Test 3: POST API call
    test("3. POST /api/tasks - should insert a new task into the real database", async () => {
        const response = await request(app).post("/api/tasks").send({ title: "Integration Test Task" });

        expect(response.status).toBe(201);

        expect(response.body).toHaveProperty("id");
        expect(response.body.title).toBe("Integration Test Task");
        expect(response.body.completed).toBe(false);

        createdTaskId = response.body.id;
    });



    // Test 4: GET Fetch single task by ID
    test("4. GET /api/tasks/:id - should fetch the specific task by its ID", async () => {
        const response = await request(app).get(`/api/tasks/${createdTaskId}`);

        expect(response.status).toBe(200);
        expect(response.body.id).toBe(createdTaskId);
        expect(response.body.title).toBe("Integration Test Task");
    });

    // Test 5: PUT Update task in database
    test("5. PUT /api/tasks/:id - should update the task title and completed status", async () => {
        const response = await request(app)
            .put(`/api/tasks/${createdTaskId}`)
            .send({
                title: "Integration Test Task (Updated)",
                completed: true
            });

        expect(response.status).toBe(200);
        expect(response.body.id).toBe(createdTaskId);
        expect(response.body.title).toBe("Integration Test Task (Updated)");
        expect(response.body.completed).toBe(true);
    });

    // Test 6: DELETE  task from database
    test("6. DELETE /api/tasks/:id - should delete the task from the database", async () => {
        const response = await request(app).delete(`/api/tasks/${createdTaskId}`);

        expect(response.status).toBe(200);
        expect(response.body.message).toBe("Task deleted successfully");

        const fetchAgain = await request(app).get(`/api/tasks/${createdTaskId}`);
        expect(fetchAgain.status).toBe(404);

        createdTaskId = null;
    });
});
