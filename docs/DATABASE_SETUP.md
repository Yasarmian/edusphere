# Database setup

EduSphere uses **PostgreSQL 16** only. The schema relies on PostgreSQL features such as `numeric`,
`jsonb`, partial unique indexes, check constraints and triggers, so other databases are not supported.

## Users and databases

| Database | Used by | Notes |
|---|---|---|
| `edusphere` | API, worker, seed | The real data |
| `edusphere_test` | `pnpm test` | **Dropped and recreated by the tests.** Never point `TEST_DATABASE_URL` at real data. |

The application role needs to own its database. `CREATEDB` is only needed in development, so that
the backup test can create a scratch database. In production, create the role without it:

```sql
CREATE ROLE edusphere LOGIN PASSWORD '…';
CREATE DATABASE edusphere OWNER edusphere ENCODING 'UTF8' TEMPLATE template0;
```

Connection string format: `postgresql://USER:PASSWORD@HOST:5432/DB?schema=public`. If the password
contains `@`, `:` or `/`, URL-encode it (for example `@` becomes `%40`).

## Schema source and migrations

- `prisma/schema.src.prisma` is the schema you edit, with camelCase field names.
- `prisma/tools/map-columns.mjs` generates `prisma/schema.prisma`, adding snake_case `@map`
  names. Run it with `pnpm db:schema`.
- `prisma/migrations/*/migration.sql` holds plain SQL migrations, applied in name order. They are
  recorded in `_prisma_migrations`, which uses the same format as `prisma migrate`.

| Migration | Contents |
|---|---|
| `20261220000000_init` | All tables, enums and indexes |
| `20261220000100_integrity_constraints` | Check constraints (non-negative money, date ranges), partial unique indexes (one active enrolment, one occupant per bed, …), balanced-journal trigger, posted-journal immutability trigger |
| `20261221000000_reference_foreign_keys` | 245 foreign keys between reference columns |
| `20261221000100_more_reference_foreign_keys` | Foreign keys on remaining unique references |
| `20261221000200_push_subscriptions` | Browser push subscriptions (Web Push) |

Apply migrations with:

```bash
pnpm db:migrate:offline                 # applies pending migrations to DATABASE_URL
node infrastructure/scripts/migrate.mjs --url <postgres-url>   # another database
pnpm db:reset                           # DROPS EVERYTHING and re-applies (development only)
```

The Docker `api` container runs the migration script automatically on every start. It is idempotent.

### Changing the schema

1. Edit `prisma/schema.src.prisma`, then run `pnpm db:schema`.
2. Write the migration SQL:
   `npx prisma migrate diff --from-schema-datamodel <copy of the old schema.prisma> --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/<timestamp>_<name>/migration.sql`
3. Add any check constraints by hand, then apply with `pnpm db:migrate:offline`.
4. Run `pnpm db:generate` and `node prisma/tools/gen-schema-docs.mjs`, which refreshes the schema docs.

Never edit a migration that has already been applied to a real database. Add a new one instead.

## Seeding

| Command | Creates | Allowed in production |
|---|---|---|
| `pnpm db:bootstrap` | Permissions, the 19 system roles, chart of accounts, fee types, grading scale, message templates, default website pages and menus, and one Super Admin (`ADMIN_EMAIL`, temporary password in `ADMIN_CREDENTIALS.txt`, which must be changed at first sign-in) | Yes |
| `pnpm db:seed` | Everything above plus a demo institution: 2 campuses, 2 sessions, 500 students with guardians, 40 teachers, 20 admin staff, timetables, attendance, exams and results, fee invoices and payments, payroll, library, transport, hostel, inventory and website content. Logins go to `DEV_CREDENTIALS.md` | **No.** Refused when `NODE_ENV=production` unless `ALLOW_DEMO_SEED=true` |

Both commands do nothing if the database already has users. Set `INSTITUTION_NAME`,
`INSTITUTION_SHORT_NAME`, `INSTITUTION_EMAIL`, `INSTITUTION_PHONE` and `INSTITUTION_ADDRESS` before
`db:bootstrap` to name the institution. Everything can be changed later in the dashboard.

## Data rules enforced by the database

- Money is `numeric(14,2)`. Floating-point types are never used for amounts.
- Journal entries must balance (debits equal credits). Posted entries cannot be edited or deleted;
  corrections are made by reversal.
- A student has at most one active enrolment, and a hostel bed has at most one current occupant.
- Payments carry a unique idempotency key, so a retried request cannot record a payment twice.
- Foreign keys use `RESTRICT`, so records in use cannot be deleted. The exceptions are optional
  links to users or files, which use `SET NULL`.

The full table reference is in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md), and the diagrams are in [ER_DIAGRAM.md](ER_DIAGRAM.md).
