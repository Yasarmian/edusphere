# Testing

| Suite | Command | Where | What it covers |
|---|---|---|---|
| Unit (shared logic) | `pnpm --filter @edusphere/validation test` | `packages/validation/src/domain.test.ts` | Money arithmetic in paisa, grading, attendance %, payroll tax and timetable constraints |
| API integration | `pnpm --filter @edusphere/api test` | `apps/api/test/*.spec.ts` | Real NestJS app and real PostgreSQL (`TEST_DATABASE_URL`, reset before each run), through HTTP with Supertest |
| Browser end-to-end | `pnpm test:e2e` | `tests/e2e/specs/*.spec.ts` | Playwright against the running website (3000), dashboard (3001) and API (4000), with demo data loaded |

`pnpm test` runs the first two suites.

## Results of the last run (21 Dec 2026, this build)

| Suite | Result |
|---|---|
| Unit | 28 / 28 passed |
| API integration | 45 / 45 passed (`workflows.spec.ts` 34, `push.spec.ts` 3, `env.spec.ts` 7, `backup.spec.ts` 1) |
| End-to-end | 12 / 12 passed: 11 on a desktop Chrome viewport and the responsive check on a Pixel 7 viewport |

These numbers come from actual runs. Re-run the suites after any change; don't rely on this table.

## API integration workflows

`workflows.spec.ts` drives complete business flows through the HTTP API (test names in brackets):

- **Authentication**: generic failure message and recorded attempt, lockout, Argon2id hashes, CSRF on
  cookie writes, refresh-token rotation and reuse detection, logout revocation, bearer tokens
- **Workflow 1**: public admission application → status tracking → approval → enrolment exactly once
- **Workflows 2, 3, 12**: fee structure and bulk challan generation (idempotent re-run), partial and final
  payments with receipt PDF and balanced ledger, duplicate payment submissions processed once, posted
  records undeletable and reversal keeping the ledger balanced
- **Workflow 4**: teacher marks own section; the absent student's parent is notified; no duplicate records
- **Workflow 5**: marks entry → results private until published → result card and verification
- **Workflow 6**: promotion to the next session keeps history
- **Workflow 7**: new employee with a salary structure appears in payroll with the correct net pay
- **Workflow 8**: book issue → overdue return → configured fine; unavailable copies cannot be issued
- **Workflow 9**: draft news hidden, published news visible, page edits and revisions; announcements,
  galleries and careers publishing; CRUD form metadata
- **Workflow 10**: parent sees own child, never another student
- **Workflow 11**: campus-2 administrator cannot see or modify campus-1 data
- **Validation and RBAC**: field-level validation errors, students blocked from administration, the
  automatic timetable reports unresolved constraints instead of saving an invalid timetable, and the
  audit log records sensitive actions without secrets
- **Student leave**: parent applies for own child only, duplicate dates refused, only the applicant
  can cancel, teacher sees but cannot approve, approval pre-fills Leave on the attendance sheet
- **Data scope**: a teacher's lists hold only their assignments, with subjects filtered by section;
  families cannot send group messages; teachers can only reach their own classes; message logs, concessions,
  library cards and exams are limited to the user's own records; payroll runs and staff lists are refused
- **Administration hardening**: no actions on more privileged accounts, per-key setting validation,
  no token in the browser sign-in body, CMS URL and HTML sanitisation

`backup.spec.ts` creates an encrypted backup, verifies it and restores it into a scratch database
(the database role needs `CREATEDB`). `env.spec.ts` checks the production start-up guard.
`push.spec.ts` checks the push subscription API and its user scoping, and that a push is queued
with each in-app notification only when the user allows it. It also delivers a real Web Push
request (aes128gcm-encrypted, VAPID-signed) to a local HTTPS stand-in for the push service, and
checks that subscriptions the service reports as expired (410) are removed.

## End-to-end tests

```bash
npx playwright install chromium     # once (or set CHROME_PATH=/path/to/chrome)
pnpm test:e2e                       # report: tests/e2e/playwright-report/index.html
```

The tests sign in with the development logins in `DEV_CREDENTIALS.md`. Nothing is hard-coded. To
run against another environment, set `E2E_<LOGIN>_PASSWORD` (and optionally `E2E_<LOGIN>_USER`),
`DASHBOARD_URL`, `WEBSITE_URL` and `API_URL`. The admission and leave tests create records, so run
them only against development data.

They cover the following: the public website in English and Urdu (RTL); 13 public pages; an online
admission end to end, including status tracking; the contact form; KPIs and charts on the admin
dashboard; student search, CSV export and keyboard row navigation; role restrictions for the
accountant; page builder edit with revision history; parent portal scoping; a student leave
application; and no horizontal overflow on a phone.

## What is not covered by automated tests

- Real email, SMS, WhatsApp, S3 and payment-gateway providers (only sandbox and preview modes), and
  delivery through the real browser push services (Google, Mozilla, Apple), which were not reachable from
  the development environment
- No dedicated automated tests yet for: LMS quiz timing, hostel allocation, transport, inventory,
  certificates, HR leave balances, payroll tax slabs and the report exports. These were exercised
  manually through the API and in the browser sweep of every dashboard page, but a regression
  there would not be caught automatically.
- Docker image builds (no Docker daemon in the development environment)
- Load and performance, and penetration testing
- Cross-browser runs other than Chromium
