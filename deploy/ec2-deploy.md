# Deploying TaskFlow on AWS EC2 with Amazon S3

## 1. Create the S3 Bucket
1. Create an S3 General Purpose bucket in your target AWS Region (e.g., `ap-south-1`).
2. Keep **Block all public access** enabled and **ACLs disabled** (Bucket owner enforced).
3. Enable **Default encryption** (SSE-S3 or SSE-KMS) and **Bucket Versioning**.
4. Add a lifecycle rule to abort incomplete multipart uploads after 7 days.
5. Enable S3 server access logging, CloudTrail data events, and CloudWatch metrics.

## 2. Create the EC2 IAM Role (Instance Profile)
Create an IAM Role with trusted entity `ec2.amazonaws.com` and attach:
1. Managed policy: `AmazonSSMManagedInstanceCore` (for Session Manager access without opening SSH port 22).
2. A scoped policy granting S3 access to the `documents/` prefix in your bucket.

> Policy was NOT validated — manual review required before attachment. Validate with `aws accessanalyzer validate-policy` before attaching.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "TaskflowDocumentsS3Access",
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:DeleteObject"
      ],
      "Resource": "arn:aws:s3:::YOUR_BUCKET_NAME/documents/*"
    }
  ]
}
```

## 3. Launch the EC2 Instance
1. AMI: Ubuntu 24.04 LTS or Amazon Linux 2023.
2. Instance type: e.g., `t3.small` or `t4g.small` with a persistent **gp3 EBS** volume.
3. Enforce **IMDSv2** (`HttpTokens=required`).
4. Attach the IAM Instance Profile created in Step 2.
5. Security Group:
   - Allow inbound TCP `80` and `443` from `0.0.0.0/0` (or from your ALB).
   - Keep port `8000` and MySQL `3306` closed to `0.0.0.0/0`.

## 4. Server Setup on EC2 (via SSM Session Manager)
```bash
# Install Node.js 20 LTS, Nginx, MySQL (if not using RDS), and PM2
sudo apt-get update
sudo apt-get install -y nginx mysql-server curl
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pm2

# Clone repository into /var/www/taskflow
sudo mkdir -p /var/www/taskflow
sudo chown -R $USER:$USER /var/www/taskflow
```

## 5. Configure Environment Files & Run Migration
1. Copy `project-backend/.env.example` to `project-backend/.env` and fill in your MySQL and S3 settings (`S3_BUCKET_NAME`, `AWS_REGION`, `CORS_ORIGIN`, `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`). Leave `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` blank on EC2 so the SDK uses the IAM Instance Profile.
2. Restrict permissions:
   ```bash
   chmod 600 /var/www/taskflow/project-backend/.env
   ```
3. Install dependencies and initialize the database:
   ```bash
   cd /var/www/taskflow/project-backend
   npm ci --omit=dev
   node src/migrate.js
   ```

## 6. Start Backend with PM2 and Build Frontend for Nginx
```bash
cd /var/www/taskflow
pm2 start deploy/ecosystem.config.cjs
pm2 save
pm2 startup

cd /var/www/taskflow/project-frontend
npm ci
npm run build

sudo cp /var/www/taskflow/deploy/nginx-taskflow.conf /etc/nginx/sites-available/taskflow
sudo ln -sf /etc/nginx/sites-available/taskflow /etc/nginx/sites-enabled/taskflow
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl restart nginx
```

For HTTPS, attach an Application Load Balancer with an ACM certificate or configure Let's Encrypt (`certbot --nginx`) on your domain.
