# Changelog

## 1.0.0-rc.1 – 21 December 2026

First complete release candidate. It has not yet been deployed to production. See PROJECT_STATUS.md.

### Added

- Free test hosting on Render (API), Vercel (website and dashboard) and Neon (database): `render.yaml`, `apps/*/vercel.json` and [FREE_HOSTING.md](FREE_HOSTING.md). The Render build applies migrations and loads the demo data on the first build only.
- `DEMO_PASSWORD`: an optional single password for all demo sign-ins, for hosted test sites that have no local `DEV_CREDENTIALS.md`. It is only used by the demo data loader, which production refuses unless `ALLOW_DEMO_SEED=true`.
- `node apps/api/dist/cli/ensure-assets.js` recreates the demo website pictures when a host's disk was wiped.

- Dashboard screens for every module. That includes operations (library, transport, hostel, inventory,
  front desk), LMS (courses, timed quizzes, question banks), communication, complaints, meetings,
  certificates, notifications, 23 reports, the website CMS (drag-and-drop page builder with English/Urdu
  content, preview, scheduling and revisions; menu builder; media library; branding), administration
  (users, role-permission matrix, settings, audit log, backups), the student/parent portal and the profile page.
- Student leave from the portal. It uses the existing `leave_applications` table, the applicant can
  cancel a pending request, and approved leave is pre-filled as *Leave* on the attendance sheet.
- Browser push notifications (Web Push/VAPID): service worker, per-device subscriptions, a Push
  channel in the delivery preferences, and delivery and retries by the worker.
- Background worker package (`apps/worker`).
- Backup CLI with create/list/verify/restore (`infrastructure/scripts/backup.mjs`).
- Dockerfiles for the API and worker and for the website and dashboard; `docker-compose.yml`; Nginx reverse-proxy configuration.
- Postman collection generator; schema-reference and ER-diagram generator.
- Playwright end-to-end tests (desktop and mobile); API tests for push, the production configuration guard, leave and administration hardening.
- Full documentation set (`docs/`) and `REQUIREMENTS.md`.

### Fixed

- The website and dashboard ignored the project's root `.env`. Next.js only reads `.env` inside each app folder, so `NEXT_PUBLIC_DASHBOARD_URL` and `NEXT_PUBLIC_WEBSITE_URL` always fell back to `localhost`. As a result, the login buttons failed for anyone opening the site from another computer. Both `next.config.mjs` files now load the root `.env` (values already set in the environment, such as in Docker, take priority).

- **Data scope (security).** Several lists showed more than the user's own data:
  - Teachers' class, section and subject pickers offered the whole campus, so choices were then refused with "not assigned to you".
  - Students and parents could list every student's fee concessions.
  - Teachers and parents could read the whole school's message log.
  - Students and parents could send messages to everyone.
  - A teacher could open any payroll run, which shows all salaries.
  - Students could list all library members and teachers' question banks.
  - Families saw exams from every campus.

  All of these are now limited by role and covered by tests. Every role's menu links were checked in a browser.
- The hostel visitors and out-pass lists failed with a server error.
- The HR Manager demo account (`hr`) could not sign in, because the sign-in field required at least 3 characters.
- "Teacher meetings" crashed for students, and "Staff attendance" appeared in the librarian's menu without access.

- When the database was down, misconfigured or empty, every request failed with a vague 500 error. `/health`, the API start-up log and all error responses now name the problem (`DATABASE_UNREACHABLE`, `DATABASE_LOGIN_FAILED`, `DATABASE_MISSING`, `DATABASE_NOT_MIGRATED`, empty database) with the fix, using 503 instead of 500.
- `pnpm build` failed on Windows with `EPERM … symlink`: the Next.js standalone output (needed only for Docker) creates symlinks that Windows blocks for normal users. It is now produced only when `NEXT_OUTPUT_STANDALONE=1`, which the Docker image sets.
- The root `pnpm build` built nothing: unquoted filters were expanded by the shell, and it still exited 0. Verified by building a clean extract of the release archive.
- 245 reference columns had no foreign keys (two migrations added).
- Non-cash receipts and expenses posted to the cash ledger made bank balances negative. They now resolve to the correct bank account.
- Lists that the screens needed were missing: expenses, income, refunds, library members, hostel visitors and out-passes, and paged certificates.
- Tenant scoping gaps in question banks and parent–teacher meetings.
- A campus administrator could reset, edit or delete a more privileged account.
- Setting values were stored without validation.
- Browser sign-in returned the access token in the JSON body. It is now opt-in with `X-Token-Delivery: body`.
- CMS links accepted `javascript:` URLs, and FAQ answers were not sanitised.
- The payment-gateway return address came from the client (open redirect).
- The production secret check rejected valid random secrets that contained "dev" or "test".
- Form labels were not linked to their inputs, so screen readers could not name the fields. Clickable table rows could not be opened from the keyboard.
- The attendance screen showed "Holiday: undefined". Excel export failed for sheet names containing "/". Two sidebar links were highlighted at once. Dates were shown as "Sept".
- Security notifications (account created, verification, password reset) could be switched off by the user.
