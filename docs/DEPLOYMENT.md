# Deploying on an Ubuntu VPS

This guide runs EduSphere on one Ubuntu 22.04/24.04 server (at least 2 vCPU, 4 GB RAM and 40 GB disk)
behind Nginx with free Let's Encrypt certificates. Two hostnames are used:

| Hostname (example) | Serves |
|---|---|
| `www.example.edu.pk` | Public website |
| `portal.example.edu.pk` | Dashboard and student/parent portal |

On both hostnames, API calls go to `/api/…`, so the browser uses same-origin cookies.

> Status: the Nginx configuration was syntax-checked and its routing tested against the running
> apps. The Docker images were **not** built in the development environment because no Docker daemon
> was available. Build and test them on your server before going live.

## 1. Prepare the server

```bash
sudo apt-get update && sudo apt-get upgrade -y
sudo adduser --disabled-password edusphere && sudo usermod -aG sudo edusphere
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
sudo timedatectl set-timezone Asia/Karachi
```

Point DNS **A records** for both hostnames at the server's IP address.

## 2a. Option A – Docker Compose (recommended)

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker edusphere && su - edusphere
unzip edusphere.zip -d ~/edusphere && cd ~/edusphere
cp .env.example .env && chmod 600 .env
```

Edit `.env`:

```ini
NODE_ENV=production
POSTGRES_PASSWORD=<long random>
JWT_ACCESS_SECRET=<random 48 bytes>
SIGNING_SECRET=<random 48 bytes>
FIELD_ENCRYPTION_KEY=<random 32 bytes, base64>
BACKUP_ENCRYPTION_PASSPHRASE=<long random>
API_PUBLIC_URL=https://portal.example.edu.pk
NEXT_PUBLIC_WEBSITE_URL=https://www.example.edu.pk
NEXT_PUBLIC_DASHBOARD_URL=https://portal.example.edu.pk
CORS_ORIGINS=https://www.example.edu.pk,https://portal.example.edu.pk
COOKIE_DOMAIN=.example.edu.pk
COOKIE_SECURE=true
MAIL_DRIVER=smtp
SMTP_HOST=… SMTP_USER=… SMTP_PASS=… MAIL_FROM="School Name <no-reply@example.edu.pk>"
API_DOCS_ENABLED=false
```

Then build, start and create the first administrator:

```bash
docker compose up -d --build
docker compose exec -e ADMIN_EMAIL=principal@example.edu.pk -e INSTITUTION_NAME="Your School" api node apps/api/dist/seed/seed.js --bootstrap
docker compose exec api sh -c "cat ADMIN_CREDENTIALS.txt && rm ADMIN_CREDENTIALS.txt"
```

### TLS with the bundled Nginx

```bash
sudo apt-get install -y certbot
docker compose stop              # free port 80 for the certificate request
sudo certbot certonly --standalone -d www.example.edu.pk -d example.edu.pk -d portal.example.edu.pk
mkdir -p infrastructure/nginx/certs
sudo cp /etc/letsencrypt/live/www.example.edu.pk/{fullchain,privkey}.pem infrastructure/nginx/certs/
sed -i 's/example\.edu\.pk/YOURDOMAIN/g' infrastructure/nginx/edusphere.conf
docker compose --profile proxy up -d
```

Renew certificates with a monthly cron job: stop the proxy, run `certbot renew`, copy the files and start
the proxy again. Alternatively, use the host Nginx (Option B) with `certbot --nginx`, which renews
automatically.

When using the proxy, remove the public `ports:` of `api`, `website` and `dashboard` in
`docker-compose.yml`, or block 3000, 3001 and 4000 in the firewall, so traffic only enters through Nginx.

## 2b. Option B – without Docker (systemd)

1. Install Node.js 22, pnpm and PostgreSQL 16 as in [INSTALLATION_LINUX.md](INSTALLATION_LINUX.md).
   Create the database role **without** `CREATEDB`.
2. Run `pnpm install --frozen-lockfile`, `pnpm db:generate`, `pnpm build`, `pnpm db:migrate:offline`
   and `NODE_ENV=production pnpm db:bootstrap`.
3. Create one systemd unit per process. For example, `/etc/systemd/system/edusphere-api.service`:

   ```ini
   [Unit]
   Description=EduSphere API
   After=network.target postgresql.service

   [Service]
   User=edusphere
   WorkingDirectory=/home/edusphere/edusphere
   EnvironmentFile=/home/edusphere/edusphere/.env
   ExecStartPre=/usr/bin/node infrastructure/scripts/migrate.mjs
   ExecStart=/usr/bin/node apps/api/dist/main.js
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```
   Create the other units the same way, with these commands:
   - Worker: `ExecStart=/usr/bin/node apps/worker/start.mjs`, without `ExecStartPre`.
   - Website: `ExecStart=/usr/bin/pnpm --filter @edusphere/website start`.
   - Dashboard: `ExecStart=/usr/bin/pnpm --filter @edusphere/dashboard start`.

   Then run `sudo systemctl enable --now edusphere-api edusphere-worker edusphere-website edusphere-dashboard`.
4. Install Nginx with `sudo apt-get install -y nginx`. Copy `infrastructure/nginx/edusphere.conf` to
   `/etc/nginx/sites-available/edusphere`, change the three `upstream` servers to `127.0.0.1:3000`,
   `127.0.0.1:3001` and `127.0.0.1:4000`, enable the site, then run
   `sudo certbot --nginx -d www.example.edu.pk -d portal.example.edu.pk`.

## 3. After going live

- Sign in at `https://portal.example.edu.pk`, change the temporary password and turn on two-step verification.
- Follow the first-run checklist in [ADMIN_GUIDE.md](ADMIN_GUIDE.md).
- Copy backups off the server ([BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md)).
- To monitor uptime, poll `GET /health` with any uptime monitor.

## Updating to a new version

```bash
cd ~/edusphere && pnpm backup          # or: docker compose exec api node infrastructure/scripts/backup.mjs create
unzip -o edusphere-new.zip -d ~/edusphere
docker compose up -d --build           # the api container applies new migrations on start
```

Without Docker, run `pnpm install && pnpm build`, then `sudo systemctl restart edusphere-*`.
Migrations run in `ExecStartPre`.
