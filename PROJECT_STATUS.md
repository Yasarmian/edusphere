# EduSphere – Project Status

_Last updated: 2026-12-21_

This file is the honest, current state of the build. "Verified" means it was actually executed in the
development environment (PostgreSQL 16, Node 22) — not assumed.

## Summary

| Area | State |
|---|---|
| Database (Prisma schema, 192 tables, 5 migrations, integrity triggers) | Implemented, migrated, verified; backup restored with identical row counts |
| API (NestJS, ~365 routes incl. 63 generic CRUD resources) | Implemented, builds, 45/45 integration tests + 28/28 unit tests pass |
| Demo seed (1 institution, 2 campuses, 500 students, 60 staff, finance, exams…) | Implemented, verified (ledger balanced) |
| Public website (Next.js, 40+ routes, EN/UR + RTL, CMS-driven) | Implemented, builds, all routes return 200 against live API |
| Admin dashboard + student/parent portal (Next.js) | Implemented for all modules, builds; every page swept in a real browser for errors |
| Worker (`apps/worker`: jobs, message queue incl. browser push) | Implemented, started and verified |
| Docker Compose / Nginx / deployment | Compose file validated; Nginx syntax-checked and routing tested against the running apps. **Images not built here (no Docker daemon)** |
| Playwright E2E (desktop + mobile) | 12/12 pass |
| Documentation (README, 18 docs, REQUIREMENTS.md, Postman, generated schema/ERD) | Written; commands and API paths checked against the code |

## Dashboard

All modules have screens backed by the live API: students, admissions (cycles, merit lists, tests, interviews,
enrolment), academics, attendance (marking, ID-card QR, corrections, reports, approved leave pre-filled), timetable
(generator, grid editor, substitutions), exams (workflow, marks entry, verification, rechecks, grading),
finance (invoices, collections, refunds, reversals, fee structures, expenses/income, journals, financial
statements), HR & payroll, library, transport, hostel, inventory, front desk, LMS (courses, timed quizzes,
question banks), communication, complaints, meetings, certificates, notifications, 23 reports with
filters and PDF/Excel/CSV export, website CMS (drag-and-drop page builder with EN/UR content, preview,
scheduling, revisions; menu builder; media library; branding), administration (users, roles matrix,
settings, audit log, backups), student/parent portal (overview, attendance, timetable, results, fees with
gateway hand-off, leave & certificate requests) and profile (password, 2FA, sessions).

## Bugs found and fixed during verification

- Public `/public/site` returned 500: announcements filtered on a non-existent `publishAt` column (now `startsAt`).
- Careers listing combined two `OR` clauses so one silently overwrote the other.
- Generic publish endpoint wrote `publishAt` on models without it (announcements, galleries, achievements, careers) → per-resource `publishField`.
- Teacher could enter marks for an unassigned subject of their own class → subject-strict check.
- Recharts axes wrapped in fragments were ignored (dashboard bar charts) → fixed.
- 245 reference columns had no foreign keys → two FK migrations; demo seed re-verified under FKs.
- Non-cash receipts/expenses were posted to the cash ledger, so bank balances went negative → campus/institution bank account resolution.
- Several lists the screens needed were missing (expenses, income, refunds, library members, hostel visitors/leave) → added.
- Tenant/campus scoping gaps: question banks and parent–teacher meetings → scoped.
- Campus administrators could reset the password of, edit or delete more privileged accounts → blocked (tested).
- Setting values were stored without validation → per-key schemas (tested).
- Browser sign-in returned the access token in the JSON body → only for clients that opt in with `X-Token-Delivery: body` (tested).
- CMS section links accepted `javascript:` URLs and FAQ answers were not sanitised → URL allow-list and HTML cleaning (tested).
- Payment-gateway return address came from the client (open redirect) → fixed server-side return endpoint.
- Attendance screen showed "Holiday: undefined" on holidays; Excel export failed for sheet names containing "/".
- A duplicate `student_leave_requests` table introduced during this work was removed before release; student
  leave uses the existing `leave_applications` (adds applicant cancel and attendance pre-fill).
- The production secret check rejected ~1% of valid random secrets (any containing "dev"/"test") → placeholder and length checks (tested).
- Form labels weren't linked to inputs (screen readers couldn't name fields) and clickable table rows weren't keyboard-operable → fixed (Playwright uses these names).
- Security notifications could be switched off by users → mandatory codes.
- Data-scope leaks:
  - Teacher pickers listed the whole campus.
  - Families could list all fee concessions and send school-wide messages.
  - Teachers and parents could read the whole message log.
  - A teacher could open any payroll run.
  - Students could list library members and question banks.
  - Families saw other campuses' exams.

  All are scoped and tested, and every role's menu was checked in a browser.
- The hostel visitors and out-pass lists crashed (a wrong relation filter hidden by a type cast).
- The `hr` demo account couldn't sign in (the sign-in field required at least 3 characters).
- Root `pnpm build` silently built nothing (shell-expanded filters) → quoted; release archive verified by a clean extract: install, build, 28 unit + 42 API tests pass.

## External integrations (need real credentials; sandbox adapters included)

SMTP email, SMS gateway, WhatsApp Cloud API, JazzCash / Easypaisa merchant accounts, S3-compatible
storage, browser push (VAPID keys). Without credentials, messages go to a local preview outbox / sandbox log and gateway payments
cannot be completed (they are never simulated as successful). Push delivery was verified against a local
HTTPS stand-in for the push service, not against Google/Mozilla/Apple.

## Known limitations

- Income-tax slabs are seeded sample values – verify against the current Finance Act before payroll use.
- Vehicle GPS positions are held in memory (interface for a real tracker): lost on restart, not shared across API instances.
- No dedicated automated tests for LMS quiz timing, hostel, transport, inventory, certificates, leave balances, tax slabs (manually verified).
- Not verified for production: no load testing, no penetration test, no dependency audit, Docker images not built here.

## Next exact task

On a machine with Docker: `docker compose up -d --build`, bootstrap, and run the Playwright suite against
the containers. Then add automated tests for the modules listed under Known limitations, starting with
LMS quiz timing.
