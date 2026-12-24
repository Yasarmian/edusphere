# API documentation

- **Interactive reference (Swagger UI)**: `http://localhost:4000/api/docs`, with the OpenAPI JSON at
  `/api/docs-json`. It is generated from the code, so it always matches the running version. On public
  servers it can be turned off with `API_DOCS_ENABLED=false`.
- **Postman**: import `docs/postman/EduSphere.postman_collection.json` (904 requests in 29 folders).
  Regenerate it from a running API with `pnpm postman`.

## Conventions

| | |
|---|---|
| Base URL | `/api/v1` |
| Format | JSON; dates `YYYY-MM-DD`; instants ISO-8601 with offset; money as **decimal strings** (`"1500.00"`) |
| Success | `{ "success": true, "data": …, "meta": { "page", "pageSize", "total", "totalPages" } }` (`meta` only on lists) |
| Error | `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [{ "path": "email", "message": "…" }] } }` |
| Status codes | 400 malformed, 401 not signed in, 403 not allowed, 404 not found or not yours, 409 conflict (duplicate or wrong state), 422 business rule, 429 rate-limited |
| Lists | `?page=1&pageSize=20&search=…&sort=field&order=asc\|desc`, plus endpoint-specific filters |
| Exports | Generic resources: `GET /<resource>/export?format=csv\|xlsx\|pdf` (same filters as the list). Reports: `GET /reports/<key>?format=…`. Files carry the institution's branding |
| Idempotency | Payment endpoints accept an `idempotencyKey`. Repeating the same request returns the original result |

## Authentication

**Browser (cookies)**

1. `POST /auth/login` `{ "email": "<username, email or phone>", "password": "…", "otp": "123456" }`.
   This sets the HTTP-only cookies `es_at` (access) and `es_rt` (refresh), plus the readable `es_csrf` cookie.
2. Send `x-csrf-token: <es_csrf value>` on every POST, PUT, PATCH and DELETE.
3. `POST /auth/refresh` rotates the tokens. `POST /auth/logout` ends the session.

**API clients (bearer)**

```http
POST /api/v1/auth/login
X-Token-Delivery: body
Content-Type: application/json

{ "email": "accountant", "password": "…" }
```

The response contains `data.accessToken`. Send it as `Authorization: Bearer <token>`. No CSRF header is
needed. The Postman collection's *Auth / Sign in* request stores the token automatically.

If 2FA is on and `otp` is missing, the login answers `401 { code: "OTP_REQUIRED" }`.

## Endpoint groups

| Tag | Prefix / examples | Notes |
|---|---|---|
| Auth | `/auth/login`, `/auth/me`, `/auth/2fa/*`, `/auth/sessions`, `/auth/forgot-password` | `/auth/me` returns the permissions, data scope, campuses and linked records |
| Users & Roles | `/users`, `/roles`, `/roles/permissions`, `/users/staff-lookup` | |
| Institution, Settings & Media | `/settings`, `/settings/institution`, `/media`, `/files/:id/url` | Private files through signed URLs |
| Academics | `/academic-sessions`, `/classes`, `/sections`, `/subjects`, … | Generic CRUD (see below) |
| Students | `/students`, `/students/:id/*`, `/students/import`, `/students/promotions` | |
| Admissions | `/admissions/public/*` (no sign-in), `/admissions/applications`, `/admissions/cycles/:id/merit-lists` | |
| Attendance | `/attendance/sheet`, `/attendance/mark`, `/attendance/qr`, `/attendance/corrections`, `/attendance/students/:id/summary` | |
| Timetable | `/timetables/generate`, `/timetables/:id/slots`, `/timetables/:id/publish` | The generator returns unresolved constraints instead of saving an invalid timetable |
| Examinations & Results | `/examinations`, `/examinations/:id/schedules`, `/examinations/:id/results/compute`, `/examinations/:id/results/publish`, `/results/:id/card.pdf`, `/result-items/:id/recheck` | Results are hidden from students and parents until published |
| Finance | `/finance/invoices`, `/finance/payments`, `/finance/payments/:id/reverse`, `/finance/refunds`, `/finance/journals`, `/finance/reports/*`, `/finance/gateways/*` | Posted records are never deleted; corrections go through reversal |
| HR & Payroll | `/employees`, `/leave`, `/leave/:id/decision`, `/leave/:id/cancel`, `/payroll/runs`, `/payroll/slips/mine` | Student leave also uses `/leave` (with `studentId`) |
| LMS | `/lms/courses`, `/lms/quizzes`, `POST /lms/quizzes/:id/attempts` (start), `/lms/attempts/:id/answers`, `/lms/attempts/:id/submit` | Quiz time limit enforced by the server |
| Library, Hostel, Transport, Inventory, Front Desk | `/library/*`, `/hostel/*`, `/transport/*`, `/inventory/*`, `/frontdesk/*` | |
| Communication, Complaints, Certificates, Portal | `/communication/send`, `/complaints`, `/meetings`, `/certificates`, `/portal/*`, `/notifications`, `/notifications/push/*` (browser push) | |
| Dashboard & Reports | `/dashboard/*`, `/reports`, `/reports/:key?format=pdf` | 23 reports with filters |
| Website CMS | `/website/pages`, `/website/menus/:location`, `/website/settings`, `/website/pages/:id/preview` | |
| Public Website | `/public/*` | No sign-in; only published content |
| System | `/system/backups`, `/system/audit-logs`, `/system/jobs/status` | |
| Meta | `/meta/resources` | Field descriptions the dashboard uses to build forms |

### Generic CRUD resources

Reference data (63 resources, such as classes, subjects, fee types, routes, rooms, news and FAQs)
shares one pattern:

```
GET    /<resource>?page&pageSize&search&sort&order
GET    /<resource>/export?format=csv|xlsx|pdf&<same filters>
GET    /<resource>/:id
POST   /<resource>
PUT    /<resource>/:id
DELETE /<resource>/:id                (refused with 409 if the record is in use)
POST   /<resource>/:id/publish        (content: { status: DRAFT|PUBLISHED|SCHEDULED|ARCHIVED, publishAt? })
GET    /<resource>/:id/revisions, POST /<resource>/:id/revisions/:rev/restore   (content types)
```

`GET /meta/resources` lists every resource with its permission prefix and fields.

## Rate limits

300 requests per minute per IP by default. Sign-in, password reset, public admission and
contact forms, status lookup and payment callbacks have lower limits. Exceeding a limit returns 429.
