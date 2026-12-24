# Administrator guide

For the Super Administrator, Principal and campus administrators.

## First-run checklist (new installation)

After `pnpm db:bootstrap` (or its Docker equivalent), sign in with the address from
`ADMIN_CREDENTIALS.txt`, choose a new password, **delete that file**, and turn on two-step
verification under Profile. Then work through this list in order, because later steps depend on earlier ones:

1. **Administration → Institution settings**: enter the name (English and Urdu), contact details and
   type. Under *Rules & formats*, check the number formats (registration, challan and receipt
   numbers), the minimum attendance %, weekly off days, the late-fee fine, library fines and the
   security settings.
2. **Academics → Campuses**: add each campus with its address and principal.
3. **Academics → Sessions**: create the academic session (for example 2026-27). Mark it *current*. Add **Terms**.
4. **Academics → Shifts** and **Timetable → Period timings**: set the school day per shift.
5. **Academics → Departments, Programs, Classes, Sections** (with capacity and class teacher) and
   **Subjects**. Use **Curriculum** to choose which subjects each class studies.
6. **Academics → Holidays and Academic calendar**: holidays are excluded from attendance automatically.
7. **HR → Designations, Leave types, Salary components, Tax slabs**. The seeded tax slabs are
   *samples*: replace them with the current FBR salaried-person slabs for the fiscal year.
8. **HR → Employees**: add staff. Tick *Create staff login* to create their sign-in account at the same time. For teachers, add **Academics → Teacher assignments** (section + subject), because a
   teacher only sees what they are assigned to.
9. **Fees & Finance → Chart of accounts, Bank accounts** (link each bank account to its ledger
   account and campus), **Fee types, Fee structures, Discounts, Scholarships**.
10. **Students → Bulk import**, or create admission cycles for new admissions.
11. **Administration → Users / Roles & permissions**: give each staff member the right role and campus.
12. **Website → Branding & settings, Pages, Menus**: see [WEBSITE_CMS_GUIDE.md](WEBSITE_CMS_GUIDE.md).
13. Configure email, SMS and WhatsApp, browser push (`npx web-push generate-vapid-keys`, then set
    `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`), and optionally payment gateways, in `.env` (see SECURITY.md).
    Then check the backup schedule under Administration → Backups & system.

## Users and roles

- **Administration → Users**:
  - *New user* creates an account. A temporary password is shown to you **once** and emailed if email
    is configured. The user must change it at first sign-in.
  - *Reset password* (key icon) issues a new temporary password and signs the user out everywhere.
  - Suspend or disable an account instead of deleting it, if you may need it again.
- **Roles & permissions**: the 19 built-in roles are Super Admin, Campus Admin, Principal, Vice
  Principal, Academic Coordinator, HOD, Teacher, Student, Parent, Accountant, Admission Officer,
  Exam Controller, Librarian, HR Manager, Transport Manager, Hostel Manager, Receptionist, Website
  Manager and Store Manager.
  - You can create custom roles. Tick permissions in the matrix (module × read, create, update,
    delete, approve, publish, export, …) and choose the **data scope**.
  - You can only grant permissions you hold yourself. The Super Admin role always has everything.
- A role assignment can be limited to a **campus**. A campus administrator cannot change accounts that
  are more privileged or that belong to other campuses.

## Academic year operations

| When | What | Where |
|---|---|---|
| Before the year | Admission cycles, merit lists, test and interview scheduling, enrolment | Admissions |
| Start of year | Fee structures, bulk challan generation, timetable generation and publishing | Finance, Timetable |
| Daily | Attendance (teachers), collections (accounts), visitor log (front desk) | |
| Monthly | Challans, late fines (*Apply late fines*), payroll run → approve → pay, defaulter report | Finance, HR |
| Exam time | Create examination → schedules, seating, invigilators → marks entry → verify → compute results → **publish** | Examinations |
| Year end | **Students → Promotions** (promote, retain or graduate by section), new session, closing financial reports | |

## Finance rules you should know

- Every financial action posts a balanced journal entry automatically: payments, refunds, expenses,
  income and payroll.
- **Posted records are never deleted.** To correct one:
  - Reverse a payment, which posts a reversal entry and reopens the invoice.
  - Use a reversing journal entry for manual journals.
  - Issue a refund for money returned.
- Non-cash receipts (bank transfer, cheque, online) go to the chosen bank account. If none is chosen,
  they go to the campus bank account and then the institution's.
- The financial reports are the Trial balance, Profit & loss, Balance sheet, Cash flow, General ledger
  and Defaulters. They are under **Fees & Finance → Financial reports**.

## Audit, backups and security

- **Audit log**: every sign-in, change, approval, export, permission change and backup, with
  before/after values. Secrets are redacted.
- **Backups & system**: a nightly encrypted backup is made automatically. Use *Back up now* before risky
  changes, and *Verify* to test a backup. Restoring is done on the server only; see
  [BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md).
- Review [SECURITY.md](SECURITY.md). In particular, keep `FIELD_ENCRYPTION_KEY` safe and never change it.
