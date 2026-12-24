# Installing EduSphere on Windows (development)

This guide assumes no prior experience. Run every command in **Windows PowerShell**: press Start,
type `PowerShell`, and open *Windows PowerShell*. Commands are run from the EduSphere folder unless
stated otherwise.

There are two methods:

- **Method A – manual.** Install Node.js and PostgreSQL on Windows. This is best for developing and debugging.
- **Method B – Docker Compose.** Install Docker Desktop only, and everything runs in containers.

---

## Method A – manual installation

### 1. Install the tools

```powershell
winget install OpenJS.NodeJS.LTS            # Node.js 22 LTS
winget install PostgreSQL.PostgreSQL.16     # PostgreSQL 16 (remember the password you choose for "postgres")
winget install Git.Git                      # optional, for cloning
```

Close and reopen PowerShell so the new programs are on the PATH, then check:

```powershell
node --version        # v22.x
corepack enable       # makes pnpm available
pnpm --version        # 10.x  (if asked to download pnpm, answer Y)
psql --version        # psql (PostgreSQL) 16.x
```

If `psql` is not found, add `C:\Program Files\PostgreSQL\16\bin` to your PATH. Open System
Properties, then Environment Variables, select Path, and choose Edit.

If PowerShell refuses to run `pnpm` ("running scripts is disabled"), run this once:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

### 2. Get the code

Unzip `edusphere.zip`, for example to `C:\Projects\edusphere`, then:

```powershell
cd C:\Projects\edusphere
pnpm install
```

### 3. Create the database

```powershell
psql -U postgres -h localhost
```

Enter the postgres password, then paste the following. Choose your own password in place of `StrongPassword1`:

```sql
CREATE ROLE edusphere LOGIN PASSWORD 'StrongPassword1' CREATEDB;
CREATE DATABASE edusphere OWNER edusphere;
CREATE DATABASE edusphere_test OWNER edusphere;
\q
```

`CREATEDB` lets the backup test create and drop a scratch database. More detail is in [DATABASE_SETUP.md](DATABASE_SETUP.md).

### 4. Configure `.env`

```powershell
Copy-Item .env.example .env
notepad .env
```

- Set `DATABASE_URL=postgresql://edusphere:StrongPassword1@localhost:5432/edusphere?schema=public`.
  Set `TEST_DATABASE_URL` the same way, but with the database name `edusphere_test`.
- Generate each secret with the command below and paste the output into `JWT_ACCESS_SECRET`,
  `SIGNING_SECRET` and `BACKUP_ENCRYPTION_PASSPHRASE`. Use a different value for each.

  ```powershell
  node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  ```
- For `FIELD_ENCRYPTION_KEY`, use exactly 32 bytes in base64:

  ```powershell
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```

Never share or commit `.env`.

### 5. Create the tables and load data

```powershell
pnpm db:generate            # Prisma client
pnpm db:migrate:offline     # creates all tables, constraints and triggers
pnpm db:seed                # demo institution: 2 campuses, 500 students, 40 teachers, fees, results…
```

The seed takes 2–3 minutes. It writes the development logins to `DEV_CREDENTIALS.md` in the project
folder. That file is git-ignored and readable only by you. Running the seed again on an empty database
creates new passwords.

For a real school, run `pnpm db:bootstrap` instead (see [ADMIN_GUIDE.md](ADMIN_GUIDE.md)).

### 6. Build and start

```powershell
pnpm build
```

Open four PowerShell windows in the project folder and run one command in each:

```powershell
pnpm --filter @edusphere/api start         # API      http://localhost:4000  (Swagger: /api/docs)
pnpm --filter @edusphere/website start     # Website  http://localhost:3000
pnpm --filter @edusphere/dashboard start   # Dashboard http://localhost:3001
pnpm start:worker                          # background jobs (no window needed to browse)
```

For development with automatic reloading, use `pnpm dev:api`, `pnpm dev:website` and `pnpm dev:dashboard` instead.

Open http://localhost:3001/login and sign in as `superadmin` with the password from `DEV_CREDENTIALS.md`.

### 7. Run the tests (optional)

```powershell
pnpm test                                  # unit + API integration tests (uses edusphere_test; it is reset)
npx playwright install chromium            # once
pnpm test:e2e                              # browser tests; the four apps must be running with demo data
```

---

## Method B – Docker Compose

1. Install **Docker Desktop** (`winget install Docker.DockerDesktop`), restart, and start Docker Desktop.
2. In the project folder, run `Copy-Item .env.example .env`. Set `POSTGRES_PASSWORD` and generate the
   secrets as in step 4 above. The `DATABASE_URL` line is not used by Docker.
3. Build and start everything:

   ```powershell
   docker compose up -d --build
   docker compose ps          # all services should become "healthy" / "running"
   ```
4. Load data. Choose **one** of these:

   ```powershell
   # Demo data for evaluation. Development only; refused when NODE_ENV=production.
   docker compose exec -e NODE_ENV=development api node apps/api/dist/seed/seed.js
   docker compose exec api cat DEV_CREDENTIALS.md

   # Or a clean install with one administrator
   docker compose exec -e ADMIN_EMAIL=you@school.edu.pk -e INSTITUTION_NAME="Your School" api node apps/api/dist/seed/seed.js --bootstrap
   docker compose exec api sh -c "cat ADMIN_CREDENTIALS.txt && rm ADMIN_CREDENTIALS.txt"
   ```
5. Open the website at http://localhost:3000, the dashboard at http://localhost:3001 and the API docs at http://localhost:4000/api/docs.

To stop everything, run `docker compose down`. Your data stays in Docker volumes. Add `-v` to delete
the data as well.

If something does not start, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
