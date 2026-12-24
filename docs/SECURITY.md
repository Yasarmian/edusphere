# Security

This document describes the protections that are implemented, how to operate them, and what has
**not** been verified. No penetration test or third-party audit has been carried out.

## Authentication

- Passwords are hashed with **Argon2id**, using 19 MiB of memory and 2 iterations, the OWASP-recommended parameters.
  A password must have at least 10 characters with lowercase, uppercase and a digit. Users with a
  temporary password must change it before they can do anything else.
- After a configurable number of failed sign-ins, the account is locked for a configurable time
  (Administration → Settings → Security). Sign-in attempts are recorded and pruned after the
  retention period.
- **Tokens**: a short-lived access JWT (15 minutes by default) and a rotating refresh token, stored hashed
  in the `sessions` table. Both are sent as **HTTP-only, SameSite=Lax cookies**, and the refresh
  cookie is limited to `/api/v1/auth`. Browser sign-in never returns a token in the response body.
  API clients (such as Postman or a mobile app) receive one only if they send `X-Token-Delivery: body`.
- **CSRF**: every state-changing request from a browser must send the `x-csrf-token` header,
  matching the `es_csrf` cookie (double-submit). Bearer-token clients don't need it.
- **Two-step verification (TOTP)**: optional per user (Profile → Two-step verification). The TOTP secret is stored encrypted.
- **Sessions**: users can see their signed-in devices and sign them out. A password change or reset
  signs out the user's other sessions.
- Email verification and forgot/reset password use single-use, time-limited tokens. The reset
  endpoint gives the same answer whether or not an account exists.

## Authorisation

- **19 system roles**, plus custom roles built from granular `module:action` permissions
  (Administration → Roles & permissions).
- Every API route declares its permission, and the server checks it. The UI hides controls only for convenience.
- Each role also has a **data scope**, enforced in queries:

  | Scope | Can see |
  |---|---|
  | ALL | Every campus |
  | CAMPUS | Only the campuses assigned to the user |
  | OWN_CLASSES | Only the sections and subjects the teacher is assigned to |
  | SELF | Only the student's own records |
  | CHILDREN | Only children linked to the parent |
- **Lists never offer more than the access checks allow.** Teachers' pickers (classes, sections,
  subjects, curriculum) list only their own assignments, and the subjects list follows the chosen section.
  Students and parents see only their own class, concessions, library cards and campus exams. Other
  generic lists (such as payroll settings) return nothing for these roles.
- Students and parents cannot send group messages. Teachers can message only their own sections'
  families and staff of their campus. Campus staff can reach only their campuses. The message log shows
  each person only the messages they sent or received.
- Payroll runs (every employee's pay) are only for administrators. Staff see their own pay under My payslips.
- Menus show a link only when the user may use that page, using the same rule as the API.
- Administrators can only grant permissions they hold themselves. A campus administrator cannot
  edit, reset or delete an account that has more permissions or campuses outside their own.
- Exam results stay private until they are published. Quiz answers are not sent to students before
  their attempt is submitted, and quiz time limits are enforced by the server.

## Data protection

- CNIC/B-Form numbers, medical notes and 2FA secrets are encrypted at rest with AES-256-GCM, using `FIELD_ENCRYPTION_KEY`.
- Private files (student documents, medical files, payslips) are never publicly reachable. They are
  served through short-lived signed URLs after a permission check, with `X-Content-Type-Options: nosniff`.
- Uploads are identified by their content (magic bytes), not their file name, and only an allow-list
  of image, PDF and office formats is accepted. They are also size-limited. Images are stored as
  uploaded; they are not re-encoded.
- Website content is sanitised on the server. HTML goes through an allow-list, and links and image
  addresses must be `http(s)`, a site-relative path, `mailto:` or `tel:`, so `javascript:` and
  `data:` URLs are removed.
- Browser push subscriptions belong to the signed-in user. Only `https` push-service endpoints are
  accepted, and payloads are encrypted end to end (Web Push, aes128gcm) and signed with the VAPID key.
  Keep `VAPID_PRIVATE_KEY` secret.
- Audit log entries redact password, token and secret fields. Error responses never include stack traces or SQL.
- Application data lives only in PostgreSQL. Browser storage holds only UI preferences, such as the
  selected campus or child.

## Transport and headers

- The API sets security headers with Helmet, including a restrictive Content-Security-Policy. CORS is limited to `CORS_ORIGINS`.
- Rate limits: 300 requests per minute per IP overall, with stricter limits on sign-in, password
  reset, public admission forms and payment callbacks. The Nginx configuration adds a per-IP limit
  on sign-in endpoints.
- Production must run behind HTTPS (see DEPLOYMENT.md), with `COOKIE_SECURE=true`.

## Production start-up checks

With `NODE_ENV=production`, the API refuses to start if any of the following are true:
`JWT_ACCESS_SECRET` or `SIGNING_SECRET` is a placeholder or shorter than 32 characters,
`FIELD_ENCRYPTION_KEY` is the placeholder, `BACKUP_ENCRYPTION_PASSPHRASE` is missing,
`DISABLE_RATE_LIMIT=true`, or `DATABASE_URL` still has the placeholder password. Demo data cannot be
loaded in production unless `ALLOW_DEMO_SEED=true`.

## Payments

- Gateway requests are signed with the merchant secrets (JazzCash HMAC-SHA256, Easypaisa hash).
  Callbacks are verified before anything is recorded. The amount and order must match the invoice,
  and a repeated callback cannot record the payment twice (idempotency key).
- The return address after payment is fixed on the server, so it cannot be used as an open redirect.
- In sandbox mode, gateway payments are **never** recorded as received. Real payments need merchant
  accounts and have not been tested against live gateways.
- Note: JazzCash's page-redirect protocol sends `pp_Password` to the browser as a form field. That is
  the gateway's design. If your merchant account supports it, prefer the gateway's server-to-server API.

## Secrets

- Secrets live only in `.env` (git-ignored, `chmod 600`) or your hosting provider's secret store. Never put them in source code.
- `DEV_CREDENTIALS.md` and `ADMIN_CREDENTIALS.txt` are git-ignored, created with mode 600, and
  excluded from release archives. Delete `ADMIN_CREDENTIALS.txt` after the first sign-in.
- **Rotation**: changing `JWT_ACCESS_SECRET` signs everyone out. Changing `SIGNING_SECRET`
  invalidates outstanding file links and certificate QR codes, so re-issue the certificates.
  **Do not change `FIELD_ENCRYPTION_KEY`**, because the encrypted fields would become unreadable.
  Back it up with the database backups, but store it separately.

## Swagger

The interactive API documentation at `/api/docs` is enabled by default. On a public server, set
`API_DOCS_ENABLED=false` to hide the endpoint map. Every endpoint still requires authentication either way.

## Not yet verified

- No external penetration test, load test or dependency audit has been run as part of this delivery.
- Live SMS, WhatsApp, SMTP, S3 and payment gateways have only been exercised in sandbox mode.

## Reporting a vulnerability

Report security problems privately to the system administrator of your installation. Don't open a public issue.
