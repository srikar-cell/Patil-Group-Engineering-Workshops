#!/usr/bin/env bash
set -euo pipefail

# EC2 (Amazon Linux 2023) deployment script for Taskflow (backend + frontend + nginx + mariadb + pm2)
# Usage:
#   DB_PASSWORD='your-db-password' bash deploy-ec2.sh

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$APP_DIR/project-backend"
FRONTEND_DIR="$APP_DIR/project-frontend"

if [[ -z "${DB_PASSWORD:-}" ]]; then
    read -rsp "Enter MySQL/MariaDB password for root@localhost: " DB_PASSWORD
    echo
fi

echo "==> Ensuring swap space exists (prevents OOM during frontend build on 1GB EC2)..."
if [[ -z "$(swapon --show --noheadings)" ]]; then
    if [[ ! -f /swapfile ]]; then
        sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
        sudo chmod 600 /swapfile
        sudo mkswap /swapfile
    fi
    sudo swapon /swapfile
    if ! grep -q '^/swapfile ' /etc/fstab; then
        echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab > /dev/null
    fi
fi

echo "==> Installing system packages (git, nodejs, nginx, mariadb105-server)..."
sudo dnf update -y
sudo dnf install -y git nodejs nginx mariadb105-server

if ! command -v pm2 >/dev/null 2>&1; then
    echo "==> Installing PM2 globally..."
    sudo npm install -g pm2
fi

echo "==> Starting MariaDB and configuring root password authentication..."
sudo systemctl enable --now mariadb
DB_PASSWORD_SQL="${DB_PASSWORD//\'/\\\'}"
if sudo mariadb -e "SELECT 1;" >/dev/null 2>&1; then
    sudo mariadb -e "ALTER USER 'root'@'localhost' IDENTIFIED VIA mysql_native_password USING PASSWORD('${DB_PASSWORD_SQL}'); FLUSH PRIVILEGES;"
elif MYSQL_PWD="$DB_PASSWORD" mariadb -u root -e "SELECT 1;" >/dev/null 2>&1; then
    echo "MariaDB root password authentication is already configured."
else
    echo "ERROR: Could not connect to MariaDB as root@localhost with socket or the provided DB_PASSWORD."
    exit 1
fi

echo "==> Installing backend dependencies and starting backend with PM2..."
cd "$BACKEND_DIR"
npm install
pm2 delete backend >/dev/null 2>&1 || true
DB_PASSWORD="$DB_PASSWORD" PORT=8000 pm2 start src/server.js --name backend --update-env

echo "==> Building frontend..."
cd "$FRONTEND_DIR"
npm install --no-audit --no-fund
chmod +x node_modules/.bin/* 2>/dev/null || true
GENERATE_SOURCEMAP=false npm run build

echo "==> Configuring Nginx..."
if grep -q '/usr/share/nginx/html' /etc/nginx/nginx.conf; then
    sudo cp -n /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak
    sudo python3 - << 'PY'
import pathlib, re
p = pathlib.Path('/etc/nginx/nginx.conf')
text = p.read_text()
out, i, n = [], 0, len(text)
while i < n:
    m = re.search(r'(?m)^[ \t]*server[ \t]*\{', text[i:])
    if not m:
        out.append(text[i:])
        break
    start = i + m.start()
    brace = i + m.end() - 1
    depth, j = 1, brace + 1
    while j < n and depth > 0:
        if text[j] == '{':
            depth += 1
        elif text[j] == '}':
            depth -= 1
        j += 1
    block = text[start:j]
    if '/usr/share/nginx/html' in block:
        out.append(text[i:start])
        out.append('    # Default server block disabled by deploy-ec2.sh\n')
    else:
        out.append(text[i:j])
    i = j
p.write_text(''.join(out))
PY
fi

sudo tee /etc/nginx/conf.d/taskflow.conf > /dev/null << EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    client_max_body_size 10m;

    root $FRONTEND_DIR/build;
    index index.html;

    location / {
        try_files \$uri /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
    }

    location /users {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host \$host;
    }

    location /documents/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host \$host;
    }

    location /health {
        proxy_pass http://127.0.0.1:8000;
    }
}
EOF

# Ensure Nginx can traverse the user's home directory
chmod 755 "$HOME"
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx

echo "==> Saving PM2 process list..."
pm2 save

echo "==> Verifying backend and Nginx health..."
curl -fsS http://localhost:8000/health
echo
curl -fsS http://localhost/health
echo

echo "Deployment complete!"
echo "Next (one-time): run 'pm2 startup' and execute the sudo command it prints so PM2 survives EC2 reboots."
