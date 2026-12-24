# Installing EduSphere on Linux (development)

These steps were written for Ubuntu 22.04/24.04 and Debian 12. For a production server, follow
[DEPLOYMENT.md](DEPLOYMENT.md) after this guide.

## Method A – manual installation

### 1. Install the tools

```bash
# Node.js 22 (NodeSource) and pnpm
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo corepack enable
pnpm --version

# PostgreSQL 16 (PGDG repository) and its client tools (pg_dump is used for backups)
sudo apt-get install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
sudo apt-get install -y postgresql-16 postgresql-client-16
sudo systemctl enable --now postgresql
```

### 2. Create the database

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE edusphere LOGIN PASSWORD 'StrongPassword1' CREATEDB;
CREATE DATABASE edusphere OWNER edusphere;
CREATE DATABASE edusphere_test OWNER edusphere;
SQL
```

Use your own password in place of `StrongPassword1`. See [DATABASE_SETUP.md](DATABASE_SETUP.md) for details.

### 3. Get the code and configure

```bash
unzip edusphere.zip -d ~/edusphere && cd ~/edusphere
pnpm install
cp .env.example .env && chmod 600 .env
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # use once each for JWT_ACCESS_SECRET, SIGNING_SECRET, BACKUP_ENCRYPTION_PASSPHRASE
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # FIELD_ENCRYPTION_KEY
nano .env    # set DATABASE_URL / TEST_DATABASE_URL with your password, paste the secrets
```

### 4. Create the tables, load data, build and run

```bash
pnpm db:generate
pnpm db:migrate:offline
pnpm db:seed               # demo data; logins are written to DEV_CREDENTIALS.md (mode 600)
pnpm build

pnpm --filter @edusphere/api start &         # http://localhost:4000/api/docs
pnpm --filter @edusphere/website start &     # http://localhost:3000
pnpm --filter @edusphere/dashboard start &   # http://localhost:3001
pnpm start:worker &                          # background jobs
```

For development with hot reload, use `pnpm dev:api`, `pnpm dev:website` and `pnpm dev:dashboard`.

### 5. Tests

```bash
pnpm test                                    # resets and uses the edusphere_test database
npx playwright install --with-deps chromium  # once
pnpm test:e2e                                # needs the four apps running on demo data
```

## Method B – Docker Compose

```bash
# Docker Engine + Compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker

cd ~/edusphere
cp .env.example .env && chmod 600 .env       # set POSTGRES_PASSWORD and the secrets
docker compose up -d --build
docker compose ps

# Demo data for evaluation (development only)...
docker compose exec -e NODE_ENV=development api node apps/api/dist/seed/seed.js
docker compose exec api cat DEV_CREDENTIALS.md
# ...or a clean install with one administrator
docker compose exec -e ADMIN_EMAIL=you@school.edu.pk -e INSTITUTION_NAME="Your School" api node apps/api/dist/seed/seed.js --bootstrap
docker compose exec api sh -c "cat ADMIN_CREDENTIALS.txt && rm ADMIN_CREDENTIALS.txt"
```

The services are: `db` (PostgreSQL, bound to 127.0.0.1:5432), `api` (port 4000, which applies
migrations on start), `worker`, `website` (port 3000) and `dashboard` (port 3001). An optional
`nginx` reverse proxy starts with `docker compose --profile proxy up -d`.
