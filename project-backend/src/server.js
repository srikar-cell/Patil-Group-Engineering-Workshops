const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const { initDatabase } = require('./migrate');
const userRoutes = require('./routes/userRoutes');
const taskRoutes = require('./routes/task');

const app = express();
const PORT = process.env.PORT || 8000;
const documentsDir = path.join(__dirname, '..', 'documents');
fs.mkdirSync(documentsDir, { recursive: true });

const rawCorsOrigin = (process.env.CORS_ORIGIN || '').trim();
const corsOptions = rawCorsOrigin && rawCorsOrigin !== '*'
    ? { origin: rawCorsOrigin.split(',').map((o) => o.trim()).filter(Boolean) }
    : {};

app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use('/documents', express.static(documentsDir));

// Health Check API
const healthHandler = (req, res) => {
    res.status(200).json({
        status: 'ok',
        message: 'Server is running'
    });
};
app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

// Routes
app.use('/users', userRoutes);
app.use('/tasks', taskRoutes);
app.use('/api/tasks', taskRoutes);

// Initialize database and start server
async function startServer() {
    try {
        await initDatabase();
    } catch (error) {
        console.error("Database initialization warning:", error.message);
    }

    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
}

if (require.main === module) {
    startServer();
}

module.exports = app;
