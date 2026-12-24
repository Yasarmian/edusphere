# Troubleshooting

**First check:** open http://localhost:4000/health. If the database is the problem, it names it
(`DATABASE_UNREACHABLE`, `DATABASE_LOGIN_FAILED`, `DATABASE_MISSING`, `DATABASE_NOT_MIGRATED`, or
status `needs-setup` for an empty database) and says how to fix it. The API window prints the same
message when it starts.

Start with the logs: the API's console output (`docker compose logs -f api`), the worker's
(`docker compose logs -f worker`) and the browser developer console (F12). Every API error has a
`code` that is listed below or is self-explanatory.

## Installation

| Symptom | Fix |
|---|---|
| `Invalid environment configuration: - JWT_ACCESS_SECRET …` | A required `.env` value is missing or malformed. Compare with `.env.example`. `FIELD_ENCRYPTION_KEY` must decode to exactly 32 bytes: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `Unsafe production configuration` | `NODE_ENV=production` with a placeholder or short secret, no backup passphrase, or `DISABLE_RATE_LIMIT=true`. Set real values (see SECURITY.md) |
| `pnpm` is not recognised / scripts disabled (Windows) | Run `corepack enable`, then `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| `password authentication failed for user "edusphere"` | The password in `DATABASE_URL` doesn't match the role. URL-encode special characters (`@` becomes `%40`) |
| `DATABASE_UNREACHABLE`, `Can't reach database server`, `ECONNREFUSED 127.0.0.1:5432`, or the website shows `API 503 for /public/site` | PostgreSQL is not running: `sudo systemctl start postgresql`, or start the service in Windows Services. With Docker, run `docker compose ps db` |
| `relation "…" does not exist` | Migrations not applied: `pnpm db:migrate:offline` |
| `@prisma/client did not initialize yet` | Run `pnpm db:generate` after `pnpm install` or a schema change |
| Prisma cannot download engines (offline or proxy) | EduSphere uses the engine-free Prisma client with the `pg` adapter, so only `prisma generate` needs to work once. Set `PRISMA_ENGINES_MIRROR`, or copy the engines into `.prisma-offline/` and point `PRISMA_QUERY_ENGINE_LIBRARY` / `PRISMA_SCHEMA_ENGINE_BINARY` at them |
| `Refusing to load DEMO data with NODE_ENV=production` | Intended. Use `pnpm db:bootstrap` for a real institution |
| Seed prints `Database already contains N user(s)` | Seeding only runs on an empty database. In development, run `pnpm db:reset` first (this **deletes all data**) |
| `EPERM: operation not permitted, symlink` during `pnpm build` (Windows) | Fixed in rc.1: make sure both `apps/*/next.config.mjs` use `NEXT_OUTPUT_STANDALONE` (not a fixed `output: 'standalone'`). Delete `apps\website\.next` and `apps\dashboard\.next`, then build again |
| Port already in use (`EADDRINUSE :3000`) | Another process is using the port. Find it with `npx kill-port 3000`, `netstat -ano \| findstr :3000` (Windows) or `fuser 3000/tcp` (Linux) |

## Signing in

| Symptom | Fix |
|---|---|
| Lost the `DEV_CREDENTIALS.md` passwords | Development: run `pnpm db:reset && pnpm db:seed` (new passwords). Production: another administrator resets the password in Administration → Users |
| `ACCOUNT_LOCKED` | Too many failed attempts. Wait for the lock period, or have an administrator reset the password |
| Signed in but immediately sent back to the login page | The cookies were not stored. Check that `COOKIE_SECURE=true` is used only over HTTPS, that `COOKIE_DOMAIN` matches your domain (`localhost` in development), and that the dashboard calls the API through the same host (`/api/v1`) |
| `CSRF_FAILED` – Missing or invalid CSRF token (403) | A browser write without the `x-csrf-token` header. The dashboard sends it automatically, so custom scripts must too, or use a bearer token |
| Lost the 2FA phone | An administrator resets the password, which also signs the user out. Then disable 2FA from the database only as a last resort: `UPDATE users SET two_factor_enabled=false, two_factor_secret_enc=NULL WHERE email='…';` |
| User must change password on every sign-in | Expected for temporary passwords until Profile → Change password is completed |

## Using the system

| Symptom | Fix |
|---|---|
| "You don't have access to this page" | The user's role lacks the permission. See Administration → Roles & permissions. Teachers only see their assigned sections and subjects (Academics → Teacher assignments) |
| A teacher cannot mark attendance | The teacher has no assignment for that section in the current session, or the date is a holiday or weekly off day |
| Timetable generation reports unresolved constraints | Not enough periods, rooms or teachers for the required lessons. Read the listed conflicts, then adjust period timings, teacher assignments or weekly lesson counts. Nothing is saved until the timetable is valid |
| Students and parents can't see results | Results are hidden until Examinations → (exam) → Publish results |
| Submitting a payment twice returns the same receipt | Idempotency protection: a repeated submission (same idempotency key) returns the original payment instead of recording it again. Check Finance → Payments |
| A posted payment or journal cannot be deleted | By design. Use *Reverse* (payments) or a reversing journal entry |
| Online payment buttons don't appear | No gateway is configured. Set the `JAZZCASH_*` / `EASYPAISA_*` merchant values. In sandbox mode, payments are never recorded as received |
| Emails not arriving | With `MAIL_DRIVER=preview`, emails are written to `storage/private/mail-preview`. For real email, set `MAIL_DRIVER=smtp` and the `SMTP_*` values, then check Communication → Log for errors and retries |
| SMS or WhatsApp shows *sandbox* | No provider credentials. Messages are logged but not sent |
| "Browser notifications are not set up on this server" | Set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (`npx web-push generate-vapid-keys`) and restart the API and worker. Push needs HTTPS in production (`localhost` is allowed for testing). On iPhone, the site must be added to the Home Screen first |
| Scheduled news or pages don't go live | The page is listed with status *Scheduled* until its time. The public site shows it from `publishAt` onward (Asia/Karachi). Check the server clock and `TZ` |
| Website changes don't appear | The public site caches pages for up to 15 seconds (`WEBSITE_REVALIDATE_SECONDS`). Wait, then refresh |
| Upload rejected with `FILE_TYPE` or `FILE_TOO_LARGE` | The type is detected from the file's content, not its name. The message lists the allowed types. The size limit is `MAX_UPLOAD_MB` |
| Exported Excel or PDF is empty | Exports use the same filters as the list on screen. Clear the filters, or check the campus selector at the top |

## Backups

| Symptom | Fix |
|---|---|
| `BACKUP_FAILED … pg_dump` | Install the PostgreSQL client tools of the **same or newer** major version as the server (`postgresql-client-16`). The Docker image includes them |
| `NO_BACKUP_KEY` | Set `BACKUP_ENCRYPTION_PASSPHRASE` |
| Restore fails with `Unsupported state or unable to authenticate data` | Wrong `BACKUP_ENCRYPTION_PASSPHRASE`, or the file is damaged. Run *Verify* on the backup |

## Docker

| Symptom | Fix |
|---|---|
| `api` restarts in a loop | Run `docker compose logs api`. Usually an `.env` problem (see above) or the database is not yet healthy |
| Website shows "could not reach the API" | The `website` image bakes in `INTERNAL_API_URL` at build time. Rebuild with `docker compose build website` after changing it |
| Changed `.env` but nothing happened | Run `docker compose up -d` to recreate the containers. Build-time values (`NEXT_PUBLIC_*`) need `--build` |
