const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mysql = require("mysql2");

// Database configuration from environment variables
const DB_HOST = process.env.DB_HOST || "localhost";
const DB_PORT = Number(process.env.DB_PORT) || 3306;
const DB_USER = process.env.DB_USER || "root";
const DB_PASSWORD = process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : "Srikar@6476";
const DB_NAME = process.env.DB_NAME || "taskflow_db";

// MySQL Database Connection Pool
const db = mysql.createPool({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    waitForConnections: true,
    connectionLimit: 10
}).promise();


// ====================================================================
// SQL QUERY FUNCTIONS
// Every SQL query is encapsulated in its own function.
// ====================================================================

// Query: Create database
function getCreateDatabaseQuery() {
    return `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\``;
}

// Query: Use database
function getUseDatabaseQuery() {
    return `USE \`${DB_NAME}\``;
}

// Query: Create tasks table
function getCreateTableQuery() {
    return `
        CREATE TABLE IF NOT EXISTS \`tasks\` (
            \`id\` BIGINT AUTO_INCREMENT PRIMARY KEY,
            \`title\` VARCHAR(255) NOT NULL,
            \`project\` VARCHAR(255) DEFAULT NULL,
            \`assignee\` VARCHAR(255) DEFAULT NULL,
            \`dueDate\` VARCHAR(20) DEFAULT NULL,
            \`fileName\` VARCHAR(255) DEFAULT NULL,
            \`fileUrl\` VARCHAR(500) DEFAULT NULL,
            \`fileType\` VARCHAR(100) DEFAULT NULL,
            \`fileSize\` INT DEFAULT NULL,
            \`completed\` BOOLEAN DEFAULT FALSE,
            \`createdAt\` DATETIME DEFAULT CURRENT_TIMESTAMP,
            \`updatedAt\` DATETIME DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP
        )
    `;
}

const REQUIRED_TASK_COLUMNS = [
    { name: "project", definition: "VARCHAR(255) DEFAULT NULL" },
    { name: "assignee", definition: "VARCHAR(255) DEFAULT NULL" },
    { name: "dueDate", definition: "VARCHAR(20) DEFAULT NULL" },
    { name: "fileName", definition: "VARCHAR(255) DEFAULT NULL" },
    { name: "fileUrl", definition: "VARCHAR(500) DEFAULT NULL" },
    { name: "fileType", definition: "VARCHAR(100) DEFAULT NULL" },
    { name: "fileSize", definition: "INT DEFAULT NULL" }
];

// Query: Fetch all tasks ordered by id
function getSelectAllTasksQuery() {
    return "SELECT * FROM tasks ORDER BY id ASC";
}

// Query: Search tasks by title
function getSearchTasksQuery() {
    return "SELECT * FROM tasks WHERE title LIKE ? ORDER BY id ASC";
}

// Query: Fetch single task by id
function getSelectTaskByIdQuery() {
    return "SELECT * FROM tasks WHERE id = ?";
}

// Query: Insert new task (title only)
function getInsertTaskQuery() {
    return "INSERT INTO tasks (title) VALUES (?)";
}

// Query: Insert new task with dynamic columns
function getInsertFullTaskQuery(columns) {
    const placeholders = columns.map(() => "?").join(", ");
    return `INSERT INTO tasks (${columns.join(", ")}) VALUES (${placeholders})`;
}

// Query: Update task fields dynamically
function getUpdateTaskQuery(updateFields) {
    return `UPDATE tasks SET ${updateFields.join(", ")} WHERE id = ?`;
}

// Query: Delete task
function getDeleteTaskQuery() {
    return "DELETE FROM tasks WHERE id = ?";
}


// ====================================================================
// DATABASE INITIALIZATION / MIGRATION FUNCTION
// ====================================================================
async function initDatabase() {
    let rootConn;
    try {
        rootConn = await mysql.createConnection({
            host: DB_HOST,
            port: DB_PORT,
            user: DB_USER,
            password: DB_PASSWORD
        }).promise();

        await rootConn.query(getCreateDatabaseQuery());
        await rootConn.query(getUseDatabaseQuery());
        await rootConn.query(getCreateTableQuery());

        // Ensure new columns exist on pre-existing tasks tables
        const [existingCols] = await rootConn.execute(
            "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'tasks'",
            [DB_NAME]
        );
        const existingColNames = new Set(existingCols.map((c) => c.COLUMN_NAME));
        for (const col of REQUIRED_TASK_COLUMNS) {
            if (!existingColNames.has(col.name)) {
                await rootConn.query(`ALTER TABLE \`tasks\` ADD COLUMN \`${col.name}\` ${col.definition}`);
            }
        }

        console.log("MySQL Database & Tables initialized successfully!");
    } catch (error) {
        console.error("Database migration error:", error.message);
        throw error;
    } finally {
        if (rootConn) {
            await rootConn.end();
        }
    }
}

// Allow standalone execution: node src/migrate.js
if (require.main === module) {
    initDatabase()
        .then(() => {
            console.log("Migration completed.");
            process.exit(0);
        })
        .catch(() => process.exit(1));
}


// ====================================================================
// EXPORTS
// Export db connection and all query functions for import by task.js
// ====================================================================
module.exports = {
    db,
    initDatabase,
    getCreateDatabaseQuery,
    getUseDatabaseQuery,
    getCreateTableQuery,
    getSelectAllTasksQuery,
    getSearchTasksQuery,
    getSelectTaskByIdQuery,
    getInsertTaskQuery,
    getInsertFullTaskQuery,
    getUpdateTaskQuery,
    getDeleteTaskQuery
};
