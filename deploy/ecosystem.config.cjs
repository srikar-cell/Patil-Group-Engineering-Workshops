module.exports = {
    apps: [
        {
            name: "taskflow-api",
            cwd: "/var/www/taskflow/project-backend",
            script: "src/server.js",
            instances: 1,
            exec_mode: "fork",
            env: {
                NODE_ENV: "production"
            }
        }
    ]
};
