# EduSphere – School & College Management System

EduSphere runs a Pakistani school or college: admissions, students, attendance, timetables,
examinations, fees and accounting, HR and payroll, LMS, library, transport, hostel, inventory,
communication and certificates. It also includes a public website that is managed entirely from
the database. Amounts are in PKR, times are in Asia/Karachi, and the website and portals support
English and Urdu (right-to-left).

| Part | Technology | Default port |
|---|---|---|
| Public website | Next.js 15 (App Router), React 19, Tailwind, Shadcn UI | 3000 |
| Dashboard and student/parent portal | Next.js 15, TanStack Query, React Hook Form + Zod, Recharts | 3001 |
| REST API with Swagger | NestJS 11, Prisma 6 | 4000 (docs at `/api/docs`) |
| Background worker | same code as the API, `EDUSPHERE_WORKER=1` | – |
| Database | PostgreSQL 16 | 5432 |

## Quick start (development)

You need Node.js 22, pnpm 10 and PostgreSQL 16. Full step-by-step guides are in
[docs/INSTALLATION_WINDOWS.md](docs/INSTALLATION_WINDOWS.md) and [docs/INSTALLATION_LINUX.md](docs/INSTALLATION_LINUX.md).

```bash
pnpm install
cp .env.example .env                 # set DATABASE_URL and generate the secrets (see the comments)
pnpm db:migrate:offline              # create all tables
pnpm db:seed                         # demo data + development logins written to DEV_CREDENTIALS.md
pnpm build
pnpm --filter @edusphere/api start   # http://localhost:4000/api/docs
pnpm --filter @edusphere/website start
pnpm --filter @edusphere/dashboard start
pnpm start:worker                    # scheduled jobs
```

With Docker you can run everything with `docker compose up -d --build` instead (see Method B in the installation guides).

**Demo data and development logins are never created automatically.** `pnpm db:seed` refuses to
run when `NODE_ENV=production`. For a real school, use `pnpm db:bootstrap` instead, which creates
only the reference data and one administrator.

## Repository layout

```
apps/api         NestJS REST API, jobs, seeders, backup CLI, Jest integration tests
apps/worker      Starts the background worker (reuses the API build)
apps/website     Public website (Next.js)
apps/dashboard   Admin dashboard and student/parent portal (Next.js)
packages/types   Shared types, permission catalogue, the 19 system roles
packages/validation  Zod schemas shared by API and UI
packages/ui      Shared React components (Shadcn-style)
packages/config  Shared TypeScript/ESLint configuration
prisma/          schema.src.prisma (source), schema.prisma (generated), migrations, tools
infrastructure/  docker/, nginx/, scripts/ (migrate, backup/restore, Postman export)
tests/e2e        Playwright browser tests
docs/            Guides, schema reference, ER diagrams, Postman collection
storage/         Local file storage for development (uploads are git-ignored)
```

## Common commands

| Command | What it does |
|---|---|
| `pnpm db:migrate:offline` | Applies pending migrations (`--reset` drops everything first, development only) |
| `pnpm db:seed` / `pnpm db:bootstrap` | Loads demo data / creates the first administrator only |
| `pnpm build` | Builds every package and app |
| `pnpm test` | Runs the validation unit tests and the API integration tests (needs `TEST_DATABASE_URL`) |
| `pnpm test:e2e` | Runs the Playwright browser tests against running apps |
| `pnpm backup` / `pnpm restore <file> --yes` | Creates an encrypted backup / restores one (see BACKUP_AND_RESTORE.md) |
| `pnpm postman` | Regenerates `docs/postman/EduSphere.postman_collection.json` from the running API |
| `node prisma/tools/gen-schema-docs.mjs` | Regenerates DATABASE_SCHEMA.md and ER_DIAGRAM.md |

## Documentation

| | |
|---|---|
| Installing | [Windows](docs/INSTALLATION_WINDOWS.md) · [Linux](docs/INSTALLATION_LINUX.md) · [Database setup](docs/DATABASE_SETUP.md) · [Deployment (Ubuntu VPS)](docs/DEPLOYMENT.md) · [Free test hosting](docs/FREE_HOSTING.md) |
| Using | [User manual](docs/USER_MANUAL.md) · [Administrators](docs/ADMIN_GUIDE.md) · [Teachers](docs/TEACHER_GUIDE.md) · [Students](docs/STUDENT_GUIDE.md) · [Parents](docs/PARENT_GUIDE.md) · [Website CMS](docs/WEBSITE_CMS_GUIDE.md) |
| Technical | [API](docs/API_DOCUMENTATION.md) · [Database schema](docs/DATABASE_SCHEMA.md) · [ER diagrams](docs/ER_DIAGRAM.md) · [Security](docs/SECURITY.md) · [Backup & restore](docs/BACKUP_AND_RESTORE.md) · [Testing](docs/TESTING.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) |
| Project | [Status](PROJECT_STATUS.md) · [Requirements checklist](REQUIREMENTS.md) · [Changelog](docs/CHANGELOG.md) |

## What needs outside accounts

These work in sandbox or preview mode without credentials. They need your own accounts before they
can be used for real: SMTP email, an SMS gateway, WhatsApp Cloud API, JazzCash and Easypaisa
merchant accounts, and S3-compatible storage. In sandbox mode, a gateway payment is never recorded
as successful. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for what has and has not been tested.
