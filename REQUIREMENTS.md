# Requirements checklist

Each requirement from the original brief, with its status and evidence.

| Mark | Meaning |
|---|---|
| ✅ T | Implemented, and covered by automated tests (API integration, unit or Playwright) |
| ✅ M | Implemented and checked by hand: API calls, plus a browser sweep of every screen for errors |
| 🔑 | Implemented, but needs external accounts or credentials for real use; works in sandbox or preview mode |
| ⚠️ | Implemented with a stated limitation |
| ❌ | Not done |

## Platform and stack

| Requirement | Status | Evidence / notes |
|---|---|---|
| Monorepo `apps/{website,dashboard,api,worker}`, `packages/{ui,types,validation,config}`, `prisma`, `storage`, `infrastructure/{docker,nginx}`, `tests`, `docs` | ✅ M | Repository layout in README |
| Next.js App Router, React, TypeScript, Tailwind, Shadcn-style UI, Lucide, Framer Motion, RHF + Zod, TanStack Query, Recharts, dark/light | ✅ M | `apps/website`, `apps/dashboard`, `packages/ui` |
| NestJS REST API with Swagger | ✅ T | `/api/docs`; OpenAPI used to generate the Postman collection |
| PostgreSQL + Prisma, migrations, seeders, FKs, indexes, transactions | ✅ T | 5 migrations, 192 tables, foreign keys on every reference |
| Background jobs | ✅ M | `apps/worker`: message delivery and retries, late fines, scheduled publishing, nightly backup, retention |
| Pakistan defaults: PKR, Asia/Karachi, English + Urdu (RTL) | ✅ T | Playwright checks the Urdu RTL switch; money held as `numeric(14,2)` |
| Docker, Compose, Nginx, Linux deployment, Windows development | ⚠️ | Compose file validated; Nginx syntax and routing tested. **Docker images were not built** (no Docker daemon in the build environment) |
| Ports 3000/3001/4000, docs at `/api/docs`, PostgreSQL 5432 | ✅ M | |

## Security and access

| Requirement | Status | Evidence / notes |
|---|---|---|
| Access + refresh tokens in HTTP-only cookies, rotation, reuse detection | ✅ T | Authentication tests |
| Argon2id | ✅ T | |
| CSRF protection | ✅ T | |
| Email verification, forgot/reset password | ✅ M 🔑 | Real email needs SMTP |
| Optional 2FA (TOTP) | ✅ M | Profile page |
| Session management (list, revoke) | ✅ T | |
| 19 roles, granular permissions, data scopes enforced on the server | ✅ T | Teacher, parent, campus and student scope tests; every list and menu checked per role |
| Teachers only assigned classes and subjects; students own records; parents linked children; campus admins own campuses | ✅ T | Workflows 4, 10, 11 |
| No privilege escalation by administrators | ✅ T | Administration hardening tests |
| Audit log without secrets | ✅ T | |
| Secrets outside source control; production refuses unsafe config | ✅ T | `env.spec.ts` |
| No application data in browser storage | ✅ M | Only UI preferences in sessionStorage |
| File upload validation, private files via signed URLs | ✅ M | |

## Public website (dynamic, database-driven)

| Requirement | Status | Evidence / notes |
|---|---|---|
| 43+ public pages | ✅ T | 32 dedicated routes + 15 CMS pages; Playwright loads 13 key pages |
| Every page from the database; no hard-coded institution data | ✅ M | Name, contacts, colours and content all come from `website_settings` and CMS tables |
| Online admission and status tracking | ✅ T | Playwright and API Workflow 1 |
| Results lookup, certificate QR verification, fee structure, calendar, exam schedule | ✅ M | |
| SEO (meta, sitemap, robots), Urdu RTL | ✅ M | |

## CMS

| Requirement | Status | Evidence / notes |
|---|---|---|
| Rich text, image upload + crop, media library | ✅ M | |
| Drag-and-drop section ordering, page builder, menu builder | ✅ T | Playwright edits a page and checks its revision |
| Draft/published, scheduled publishing, preview, revisions/restore | ✅ T | Workflow 9 |
| English/Urdu content | ✅ M | |
| Content sanitisation | ✅ T | |

## Modules

| Module | Status | Notes |
|---|---|---|
| Admin dashboard KPIs and charts from real data, with filters | ✅ T | Playwright checks the charts render |
| Admissions (cycles, tests, interviews, merit lists, enrolment) | ✅ T | Workflow 1 |
| Students (profile, guardians, documents, medical, discipline, import, promotions) | ✅ T | Promotion: Workflow 6 |
| Academics (sessions, terms, classes, sections, subjects, curriculum, assignments) | ✅ M | |
| Attendance (daily, subject, QR, staff, corrections, shortage, parent alerts, approved-leave pre-fill) | ✅ T | Workflow 4, leave test |
| Timetable (CSP generator, never silently invalid; editor, substitutes) | ✅ T | Constraint test |
| Exams and results (private until published, result cards, transcripts, rechecks, grading) | ✅ T | Workflow 5 |
| Fees and finance (NUMERIC, double-entry, idempotent payments, reversals, no deletion of posted records, three-copy challans, financial statements) | ✅ T | Workflows 2, 3, 12 |
| Payment gateways (JazzCash, Easypaisa) | 🔑 | Signed requests and verified callbacks; sandbox never records real payments |
| Teachers, HR and payroll (configurable tax, loans, leave balances, payslips) | ✅ T ⚠️ | Workflow 7. **Seeded tax slabs are samples**: enter the current FBR slabs |
| Student and parent portals | ✅ T | Playwright |
| LMS (courses, assignments, server-timed quizzes, answers hidden) | ✅ M | No dedicated automated test |
| Library (catalogue, circulation, fines, reservations) | ✅ T | Workflow 8 |
| Transport (routes, stops, vehicles, allocations, maintenance, GPS interface) | ✅ M ⚠️ | GPS positions are kept in memory, so they are lost on restart; connect a real tracker |
| Hostel (no double bed allocation) | ✅ M | Enforced by a unique index |
| Inventory (items, stock, purchase requests, purchase orders, assets) | ✅ M | |
| Communication: email, SMS, WhatsApp, in-app, push; templates, scheduling, retries | ✅ T 🔑 | In-app and push tested (push via local stand-in); email, SMS and WhatsApp need provider accounts |
| Certificates with QR verification | ✅ T | Workflow 5 (result verification); revocation shown on the public page |
| Front desk (visitors, calls, postal, appointments) | ✅ M | |
| Complaints (tickets, anonymity, assignment, comments) | ✅ M | |
| Reporting (23 reports, filters, search, sort, pagination, PDF/Excel/CSV, print, branding) | ✅ M | All exports returned 200 with valid files |
| Backup and restore | ✅ T | Encrypted backup restored into a scratch database with identical row counts |

## Data, documentation and testing

| Requirement | Status | Evidence / notes |
|---|---|---|
| Seed data: 1 institution, 2 campuses, 2 sessions, 500 students, 40 teachers, 20 admin employees, development accounts for 8+ roles | ✅ M | Verified counts. The ledger balances to 0.00 |
| Development credentials generated securely, documented, never in production | ✅ T | `DEV_CREDENTIALS.md` (mode 600, git-ignored); demo seed refused in production |
| DB docs + Mermaid ERD | ✅ M | `docs/DATABASE_SCHEMA.md`, `docs/ER_DIAGRAM.md` (generated from the schema) |
| Swagger + Postman | ✅ M | `docs/postman/EduSphere.postman_collection.json` |
| Jest, Supertest, Playwright; 12 workflows | ✅ T | 28 unit + 45 API + 12 E2E, all passing (see docs/TESTING.md) |
| Install docs, Windows PowerShell and Linux, Method A and B | ✅ M | Method B steps not executed (no Docker daemon) |
| Ubuntu VPS deployment docs | ✅ M | |
| 20 documentation files + REQUIREMENTS.md | ✅ M | `README.md`, `PROJECT_STATUS.md` and 18 files in `docs/` (including CHANGELOG), plus `REQUIREMENTS.md` |
| Final ZIP without node_modules, secrets, sensitive records or build artefacts | ✅ M | `edusphere-1.0.0-rc.1.zip` |

## Not done / not verified

- ❌ Load testing, penetration testing and a dependency vulnerability audit.
- ❌ Docker image builds and a full Docker Compose run.
- ❌ Live delivery through real SMTP, SMS, WhatsApp, payment-gateway and browser-push services. These need your accounts and network access.
