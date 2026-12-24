# Database schema

Generated from `prisma/schema.prisma` by `node prisma/tools/gen-schema-docs.mjs` — regenerate after every schema change.

PostgreSQL 16 · 192 tables · 54 enum types · 661 relations.

Conventions: UUID primary keys; snake_case table and column names; money is `numeric(14,2)` (never floating point); dates without time are `date`, instants are `timestamptz` (stored UTC, shown in Asia/Karachi); most tables carry `institution_id` for tenant isolation and `created_at`/`updated_at`. Additional integrity rules that Prisma cannot express (check constraints, partial unique indexes, the balanced-journal trigger and the posted-journal immutability trigger) are in `prisma/migrations/20261220000100_integrity_constraints`.

## Contents

- [Identity & access](#identity-access) (10)
- [Institution & settings](#institution-settings) (17)
- [Academics](#academics) (13)
- [Students & admissions](#students-admissions) (22)
- [Attendance](#attendance) (3)
- [Examinations](#examinations) (13)
- [Fees & finance](#fees-finance) (17)
- [HR & payroll](#hr-payroll) (16)
- [LMS](#lms) (14)
- [Library](#library) (10)
- [Transport](#transport) (7)
- [Hostel](#hostel) (6)
- [Inventory](#inventory) (8)
- [Front desk](#front-desk) (5)
- [Communication & engagement](#communication-engagement) (9)
- [Website CMS](#website-cms) (22)

## Identity & access

### `email_verification_tokens` (EmailVerificationToken)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| user_id | uuid | no | FK → users (Cascade) |
| token_hash | string | no | unique |
| expires_at | timestamptz | no |  |
| used_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

### `login_attempts` (LoginAttempt)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| identifier | string | no |  |
| ip_address | string | yes |  |
| success | boolean | no |  |
| reason | string | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([identifier, createdAt])`

### `password_reset_tokens` (PasswordResetToken)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| user_id | uuid | no | FK → users (Cascade) |
| token_hash | string | no | unique |
| expires_at | timestamptz | no |  |
| used_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

### `permissions` (Permission)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| code | string | no | unique |
| module | string | no |  |
| action | string | no |  |
| description | string | yes |  |

### `refresh_tokens` (RefreshToken)

Refresh tokens are stored hashed; each use rotates the token. Reuse of a rotated token revokes the whole session (token-theft detection).

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| session_id | uuid | no | FK → sessions (Cascade) |
| token_hash | string | no | unique |
| expires_at | timestamptz | no |  |
| rotated_at | timestamptz | yes |  |
| revoked_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

### `role_permissions` (RolePermission)

| Column | Type | Null | Notes |
|---|---|---|---|
| role_id | uuid | no | FK → roles (Cascade) |
| permission_id | uuid | no | FK → permissions (Cascade) |

Indexes: `@@id([roleId, permissionId])`

### `roles` (Role)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Cascade) |
| code | string | no |  |
| name | string | no |  |
| description | string | yes |  |
| is_system | boolean | no | default false |
| data_scope | string | no | default "CAMPUS" |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, code])`

### `sessions` (Session)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| user_id | uuid | no | FK → users (Cascade) |
| ip_address | string | yes |  |
| user_agent | string | yes |  |
| created_at | timestamptz | no | default now() |
| last_seen_at | timestamptz | no | default now() |
| expires_at | timestamptz | no |  |
| revoked_at | timestamptz | yes |  |

Indexes: `@@index([userId])`

### `user_roles` (UserRole)

campusId = null means the role applies to every campus of the institution.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| user_id | uuid | no | FK → users (Cascade) |
| role_id | uuid | no | FK → roles (Cascade) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([userId, roleId, campusId])`

### `users` (User)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| email | string | no |  |
| username | string | yes |  |
| phone | string | yes |  |
| password_hash | string | no |  |
| full_name | string | no |  |
| avatar_file_id | uuid | yes | FK → media_files (SetNull) |
| status | enum UserStatus | no | default ACTIVE |
| email_verified_at | timestamptz | yes |  |
| two_factor_enabled | boolean | no | default false |
| two_factor_secret_enc | string | yes |  |
| failed_login_count | int | no | default 0 |
| locked_until | timestamptz | yes |  |
| last_login_at | timestamptz | yes |  |
| locale | string | no | default "en" |
| must_change_password | boolean | no | default false |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |
| deleted_at | timestamptz | yes |  |

Indexes: `@@unique([institutionId, email])` · `@@unique([institutionId, username])`

## Institution & settings

### `academic_sessions` (AcademicSession)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| start_date | date | no |  |
| end_date | date | no |  |
| is_current | boolean | no | default false |
| is_admission_open | boolean | no | default false |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, name])`

### `audit_logs` (AuditLog)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | yes |  |
| campus_id | uuid | yes |  |
| user_id | uuid | yes |  |
| action | string | no |  |
| module | string | no |  |
| record_id | string | yes |  |
| old_values | jsonb | yes |  |
| new_values | jsonb | yes |  |
| ip_address | string | yes |  |
| user_agent | string | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([institutionId, createdAt])` · `@@index([module, recordId])` · `@@index([userId])`

### `backup_records` (BackupRecord)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| file_name | string | no |  |
| size_bytes | bigint | yes |  |
| checksum | string | yes |  |
| encrypted | boolean | no | default true |
| trigger | string | no | default "MANUAL" |
| status | enum BackupStatus | no | default RUNNING |
| error | string | yes |  |
| started_at | timestamptz | no | default now() |
| finished_at | timestamptz | yes |  |
| verified_at | timestamptz | yes |  |
| created_by_id | uuid | yes | FK → users (SetNull) |

### `campuses` (Campus)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| code | string | no |  |
| name | string | no |  |
| name_ur | string | yes |  |
| address | string | yes |  |
| city | string | yes |  |
| phone | string | yes |  |
| email | string | yes |  |
| latitude | numeric(9, 6) | yes |  |
| longitude | numeric(9, 6) | yes |  |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, code])`

### `departments` (Department)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| code | string | no |  |
| name | string | no |  |
| name_ur | string | yes |  |
| description | string | yes |  |
| head_employee_id | uuid | yes | FK → employees (Restrict) |
| is_academic | boolean | no | default true |
| show_on_website | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |
| deleted_at | timestamptz | yes |  |

Indexes: `@@unique([institutionId, code])`

### `designations` (Designation)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| grade | string | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, name])`

### `holidays` (Holiday)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| session_id | uuid | no | FK → academic_sessions (Cascade) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| name | string | no |  |
| start_date | date | no |  |
| end_date | date | no |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([startDate, endDate])`

### `id_sequences` (IdSequence)

Atomic sequence generator for registration numbers, challans, receipts...

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| scope | string | no |  |
| next_value | int | no | default 1 |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, scope])`

### `institutions` (Institution)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| name | string | no |  |
| name_ur | string | yes |  |
| short_name | string | no |  |
| type | enum InstitutionType | no | default SCHOOL_AND_COLLEGE |
| email | string | yes |  |
| phone | string | yes |  |
| address | string | yes |  |
| website | string | yes |  |
| timezone | string | no | default "Asia/Karachi" |
| currency | string | no | default "PKR" |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

### `media_files` (MediaFile)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| storage_key | string | no | unique |
| original_name | string | no |  |
| mime_type | string | no |  |
| size_bytes | int | no |  |
| width | int | yes |  |
| height | int | yes |  |
| alt | string | yes |  |
| visibility | enum MediaVisibility | no | default PUBLIC |
| checksum | string | no |  |
| folder | string | no | default "general" |
| uploaded_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([institutionId, folder])`

### `notification_preferences` (NotificationPreference)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| user_id | uuid | no | FK → users (Restrict) |
| category | string | no |  |
| channel | enum Channel | no |  |
| enabled | boolean | no | default true |

Indexes: `@@unique([userId, category, channel])`

### `notification_templates` (NotificationTemplate)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| code | string | no |  |
| channel | enum Channel | no |  |
| locale | string | no | default "en" |
| subject | string | yes |  |
| body | string | no |  |
| is_active | boolean | no | default true |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, code, channel, locale])`

### `notifications` (Notification)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| user_id | uuid | no | FK → users (Cascade) |
| title | string | no |  |
| body | string | no |  |
| link | string | yes |  |
| category | string | no | default "GENERAL" |
| read_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([userId, readAt])`

### `period_definitions` (PeriodDefinition)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| shift_id | uuid | no | FK → shifts (Cascade) |
| day | enum Weekday | yes |  |
| period_no | int | no |  |
| start_time | string | no |  |
| end_time | string | no |  |
| is_break | boolean | no | default false |

Indexes: `@@unique([shiftId, day, periodNo])`

### `settings` (Setting)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Cascade) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| key | string | no |  |
| value | jsonb | no |  |
| updated_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, campusId, key])`

### `shifts` (Shift)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Cascade) |
| name | string | no |  |
| start_time | string | no |  |
| end_time | string | no |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([campusId, name])`

### `terms` (Term)

Terms (annual system) and semesters (semester system) share this table.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| session_id | uuid | no | FK → academic_sessions (Cascade) |
| name | string | no |  |
| type | enum TermType | no | default TERM |
| sequence | int | no |  |
| start_date | date | no |  |
| end_date | date | no |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([sessionId, sequence])`

## Academics

### `assignments` (Assignment)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| course_id | uuid | no | FK → learning_courses (Cascade) |
| title | string | no |  |
| instructions | string | no |  |
| due_at | timestamptz | no |  |
| max_marks | numeric(7, 2) | no |  |
| allow_late | boolean | no | default false |
| late_penalty_percent | numeric(5, 2) | no | default 0 |
| late_cutoff_at | timestamptz | yes |  |
| attachment_file_id | uuid | yes | FK → media_files (SetNull) |
| is_published | boolean | no | default true |
| created_at | timestamptz | no | default now() |

### `calendar_events` (CalendarEvent)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| session_id | uuid | yes | FK → academic_sessions (Restrict) |
| title | string | no |  |
| title_ur | string | yes |  |
| category | string | no | default "ACADEMIC" |
| start_date | date | no |  |
| end_date | date | no |  |
| is_public | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([institutionId, startDate])`

### `classes` (Class)

A class / grade (e.g. "Grade 5") or a program year/semester (e.g. "ICS Part-I", "BS-CS Semester 1").

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| program_id | uuid | yes | FK → programs (Restrict) |
| code | string | no |  |
| name | string | no |  |
| name_ur | string | yes |  |
| sequence | int | no |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, code])` · `@@index([institutionId, sequence])`

### `classrooms` (Classroom)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| code | string | no |  |
| name | string | no |  |
| capacity | int | no | default 40 |
| is_lab | boolean | no | default false |
| lab_type | string | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([campusId, code])`

### `curriculum` (Curriculum)

Curriculum = which subjects/courses a class (or program semester) studies, with credit hours, weekly periods and elective grouping. Acts as "courses".

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| class_id | uuid | no | FK → classes (Cascade) |
| subject_id | uuid | no | FK → subjects (Restrict) |
| course_code | string | yes |  |
| credit_hours | numeric(4, 1) | no | default 0 |
| weekly_periods | int | no | default 5 |
| requires_lab | boolean | no | default false |
| is_elective | boolean | no | default false |
| elective_group | string | yes |  |
| total_marks | numeric(7, 2) | no | default 100 |
| pass_marks | numeric(7, 2) | no | default 33 |
| syllabus | jsonb | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([classId, subjectId])`

### `programs` (Program)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| department_id | uuid | yes | FK → departments (SetNull) |
| code | string | no |  |
| name | string | no |  |
| name_ur | string | yes |  |
| level | enum ProgramLevel | no |  |
| exam_system | enum ExamSystem | no | default ANNUAL |
| duration_years | numeric(3, 1) | no | default 1 |
| total_semesters | int | yes |  |
| reg_no_format | string | yes |  |
| description | string | yes |  |
| show_on_website | boolean | no | default true |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, code])`

### `sections` (Section)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| class_id | uuid | no | FK → classes (Restrict) |
| shift_id | uuid | yes | FK → shifts (SetNull) |
| name | string | no |  |
| gender | enum SectionGender | no | default COED |
| capacity | int | no | default 40 |
| room_id | uuid | yes | FK → classrooms (Restrict) |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([campusId, classId, name])`

### `subjects` (Subject)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| department_id | uuid | yes | FK → departments (SetNull) |
| code | string | no |  |
| name | string | no |  |
| name_ur | string | yes |  |
| has_practical | boolean | no | default false |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, code])`

### `teacher_assignments` (TeacherAssignment)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| session_id | uuid | no | FK → academic_sessions (Restrict) |
| section_id | uuid | no | FK → sections (Cascade) |
| subject_id | uuid | yes | FK → subjects (Restrict) |
| teacher_id | uuid | no | FK → teachers (Restrict) |
| is_class_teacher | boolean | no | default false |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([sessionId, sectionId, subjectId, teacherId])` · `@@index([teacherId, sessionId])`

### `teacher_availability` (TeacherAvailability)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| teacher_id | uuid | no | FK → teachers (Restrict) |
| day | enum Weekday | no |  |
| period_no | int | no |  |
| available | boolean | no | default false |

Indexes: `@@unique([teacherId, day, periodNo])`

### `teachers` (Teacher)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | unique, FK → employees (Cascade) |
| specialization | string | yes |  |
| experience_years | int | no | default 0 |
| max_weekly_periods | int | no | default 30 |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

### `timetable_slots` (TimetableSlot)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| timetable_id | uuid | no | FK → timetables (Cascade) |
| day | enum Weekday | no |  |
| period_no | int | no |  |
| subject_id | uuid | no | FK → subjects (Restrict) |
| teacher_id | uuid | yes | FK → teachers (Restrict) |
| classroom_id | uuid | yes | FK → classrooms (Restrict) |
| substitute_teacher_id | uuid | yes | FK → teachers (Restrict) |

Indexes: `@@unique([timetableId, day, periodNo])` · `@@index([teacherId, day, periodNo])` · `@@index([classroomId, day, periodNo])`

### `timetables` (Timetable)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| session_id | uuid | no | FK → academic_sessions (Restrict) |
| section_id | uuid | no | FK → sections (Cascade) |
| name | string | no |  |
| status | enum TimetableStatus | no | default DRAFT |
| generated_by | string | no | default "MANUAL" |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([sessionId, sectionId])`

## Students & admissions

### `admission_applications` (AdmissionApplication)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| cycle_id | uuid | no | FK → admission_cycles (Restrict) |
| application_no | string | no | unique |
| tracking_pin_hash | string | no |  |
| status | enum AdmissionStatus | no | default SUBMITTED |
| source | string | no | default "ONLINE" |
| first_name | string | no |  |
| last_name | string | no |  |
| father_name | string | no |  |
| mother_name | string | yes |  |
| gender | enum Gender | no |  |
| date_of_birth | date | no |  |
| b_form_enc | string | yes |  |
| b_form_hash | string | yes |  |
| nationality | string | no | default "Pakistani" |
| religion | string | yes |  |
| blood_group | string | yes |  |
| email | string | yes |  |
| phone | string | no |  |
| address | string | yes |  |
| guardian_name | string | no |  |
| guardian_relation | string | no |  |
| guardian_phone | string | no |  |
| guardian_cnic_enc | string | yes |  |
| guardian_cnic_hash | string | yes |  |
| guardian_email | string | yes |  |
| guardian_occupation | string | yes |  |
| previous_institution | string | yes |  |
| previous_percentage | numeric(5, 2) | yes |  |
| needs_transport | boolean | no | default false |
| needs_hostel | boolean | no | default false |
| custom_fields | jsonb | yes |  |
| fee_paid | boolean | no | default false |
| test_marks | numeric(7, 2) | yes |  |
| interview_score | numeric(7, 2) | yes |  |
| merit_score | numeric(7, 3) | yes |  |
| review_notes | string | yes |  |
| student_id | uuid | yes | unique, FK → students (Restrict) |
| submitted_at | timestamptz | yes |  |
| decided_at | timestamptz | yes |  |
| decided_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([cycleId, bFormHash])` · `@@index([cycleId, status])`

### `admission_cycles` (AdmissionCycle)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| session_id | uuid | no | FK → academic_sessions (Restrict) |
| class_id | uuid | no | FK → classes (Restrict) |
| program_id | uuid | yes | FK → programs (Restrict) |
| title | string | no |  |
| open_date | date | no |  |
| deadline | date | no |  |
| application_fee | numeric(14, 2) | no | default 0 |
| seats | int | no | default 40 |
| eligibility | jsonb | yes |  |
| merit_weights | jsonb | yes |  |
| requires_test | boolean | no | default false |
| requires_interview | boolean | no | default false |
| custom_fields | jsonb | yes |  |
| is_open | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([institutionId, isOpen])`

### `admission_documents` (AdmissionDocument)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| application_id | uuid | no | FK → admission_applications (Cascade) |
| type | string | no |  |
| file_id | uuid | no | FK → media_files (Restrict) |
| verified | boolean | no | default false |
| created_at | timestamptz | no | default now() |

### `admission_status_history` (AdmissionStatusHistory)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| application_id | uuid | no | FK → admission_applications (Cascade) |
| from_status | enum AdmissionStatus | yes |  |
| to_status | enum AdmissionStatus | no |  |
| note | string | yes |  |
| changed_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

### `admission_tests` (AdmissionTest)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| cycle_id | uuid | no | FK → admission_cycles (Cascade) |
| title | string | no |  |
| test_date | timestamptz | no |  |
| venue | string | yes |  |
| total_marks | numeric(7, 2) | no |  |
| created_at | timestamptz | no | default now() |

### `enrollments` (Enrollment)

Historical enrollment record: one row per student per session/class placement.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Restrict) |
| session_id | uuid | no | FK → academic_sessions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| class_id | uuid | no | FK → classes (Restrict) |
| section_id | uuid | no | FK → sections (Restrict) |
| program_id | uuid | yes | FK → programs (Restrict) |
| roll_no | string | yes |  |
| status | enum EnrollmentStatus | no | default ACTIVE |
| start_date | date | no |  |
| end_date | date | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([sectionId, status])` · `@@index([studentId])` · `@@index([campusId, sessionId])`

### `guardians` (Guardian)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| user_id | uuid | yes | unique, FK → users (SetNull) |
| full_name | string | no |  |
| cnic_enc | string | yes |  |
| cnic_hash | string | yes |  |
| phone | string | no |  |
| alt_phone | string | yes |  |
| email | string | yes |  |
| occupation | string | yes |  |
| address | string | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, cnicHash])` · `@@index([phone])`

### `interviews` (Interview)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| application_id | uuid | no | FK → admission_applications (Cascade) |
| scheduled_at | timestamptz | no |  |
| panel | string | yes |  |
| score | numeric(7, 2) | yes |  |
| remarks | string | yes |  |
| evaluated_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

### `merit_list_entries` (MeritListEntry)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| merit_list_id | uuid | no | FK → merit_lists (Cascade) |
| application_id | uuid | no | FK → admission_applications (Cascade) |
| rank | int | no |  |
| score | numeric(7, 3) | no |  |
| category | string | no |  |

Indexes: `@@unique([meritListId, applicationId])` · `@@unique([meritListId, rank])`

### `merit_lists` (MeritList)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| cycle_id | uuid | no | FK → admission_cycles (Cascade) |
| title | string | no |  |
| is_published | boolean | no | default false |
| generated_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

### `student_attendance` (StudentAttendance)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| session_id | uuid | no | FK → attendance_sessions (Cascade) |
| student_id | uuid | no | FK → students (Restrict) |
| status | enum AttendanceStatus | no |  |
| remarks | string | yes |  |
| notified_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([sessionId, studentId])` · `@@index([studentId])`

### `student_disciplinary_records` (StudentDisciplinaryRecord)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Cascade) |
| incident_date | date | no |  |
| category | string | no |  |
| description | string | no |  |
| action_taken | string | yes |  |
| notify_parent | boolean | no | default true |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

### `student_discounts` (StudentDiscount)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Restrict) |
| discount_id | uuid | yes | FK → discounts (Restrict) |
| scholarship_id | uuid | yes | FK → scholarships (Restrict) |
| valid_from | date | no |  |
| valid_to | date | yes |  |
| approved_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([studentId])`

### `student_documents` (StudentDocument)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Cascade) |
| type | string | no |  |
| title | string | no |  |
| file_id | uuid | no | FK → media_files (Restrict) |
| verified | boolean | no | default false |
| created_at | timestamptz | no | default now() |

### `student_fee_overrides` (StudentFeeOverride)

Student-specific override of a fee type amount (e.g. negotiated fee).

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Restrict) |
| fee_type_id | uuid | no | FK → fee_types (Restrict) |
| amount | numeric(14, 2) | no |  |
| reason | string | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([studentId, feeTypeId])`

### `student_guardians` (StudentGuardian)

| Column | Type | Null | Notes |
|---|---|---|---|
| student_id | uuid | no | FK → students (Cascade) |
| guardian_id | uuid | no | FK → guardians (Cascade) |
| relation | string | no |  |
| is_primary | boolean | no | default false |
| can_pickup | boolean | no | default true |

Indexes: `@@id([studentId, guardianId])` · `@@index([guardianId])`

### `student_medical_records` (StudentMedicalRecord)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Cascade) |
| record_date | date | no |  |
| condition | string | no |  |
| notes_enc | string | yes |  |
| allergies | string | yes |  |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

### `student_promotions` (StudentPromotion)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Cascade) |
| from_enrollment_id | uuid | no | FK → enrollments (Restrict) |
| to_enrollment_id | uuid | yes | FK → enrollments (Restrict) |
| type | string | no |  |
| remarks | string | yes |  |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([fromEnrollmentId])`

### `student_societies` (StudentSociety)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| description | string | yes |  |
| image_url | string | yes |  |
| enabled | boolean | no | default true |

### `student_subjects` (StudentSubject)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| enrollment_id | uuid | no | FK → enrollments (Cascade) |
| subject_id | uuid | no | FK → subjects (Restrict) |

Indexes: `@@unique([enrollmentId, subjectId])`

### `student_transfers` (StudentTransfer)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Cascade) |
| type | string | no |  |
| from_enrollment_id | uuid | no | FK → enrollments (Restrict) |
| to_enrollment_id | uuid | no | FK → enrollments (Restrict) |
| reason | string | yes |  |
| effective_date | date | no |  |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

### `students` (Student)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| user_id | uuid | yes | unique, FK → users (SetNull) |
| registration_no | string | no |  |
| first_name | string | no |  |
| last_name | string | no |  |
| father_name | string | no |  |
| mother_name | string | yes |  |
| gender | enum Gender | no |  |
| date_of_birth | date | no |  |
| b_form_enc | string | yes |  |
| b_form_hash | string | yes |  |
| nationality | string | no | default "Pakistani" |
| religion | string | yes |  |
| blood_group | string | yes |  |
| photo_file_id | uuid | yes | FK → media_files (SetNull) |
| email | string | yes |  |
| phone | string | yes |  |
| permanent_address | string | yes |  |
| present_address | string | yes |  |
| city | string | yes |  |
| emergency_name | string | yes |  |
| emergency_phone | string | yes |  |
| previous_institution | string | yes |  |
| previous_records | jsonb | yes |  |
| admission_date | date | no |  |
| status | enum StudentStatus | no | default ACTIVE |
| needs_transport | boolean | no | default false |
| needs_hostel | boolean | no | default false |
| custom_fields | jsonb | yes |  |
| qr_token | string | no | unique, default uuid() |
| created_by_id | uuid | yes | FK → users (SetNull) |
| updated_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |
| deleted_at | timestamptz | yes |  |

Indexes: `@@unique([institutionId, registrationNo])` · `@@unique([institutionId, bFormHash])` · `@@index([campusId, status])` · `@@index([lastName, firstName])`

## Attendance

### `attendance_corrections` (AttendanceCorrection)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_attendance_id | uuid | no | FK → student_attendance (Cascade) |
| requested_status | enum AttendanceStatus | no |  |
| reason | string | no |  |
| status | enum ApprovalStatus | no | default PENDING |
| requested_by_id | uuid | no | FK → users (Restrict) |
| reviewed_by_id | uuid | yes | FK → users (SetNull) |
| reviewed_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

### `attendance_sessions` (AttendanceSession)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| section_id | uuid | no | FK → sections (Restrict) |
| date | date | no |  |
| scope | enum AttendanceScope | no | default DAILY |
| subject_id | uuid | yes | FK → subjects (Restrict) |
| period_no | int | yes |  |
| scope_key | string | no |  |
| taken_by_id | uuid | no | FK → users (Restrict) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([sectionId, date, scopeKey])` · `@@index([campusId, date])`

### `employee_attendance` (EmployeeAttendance)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | FK → employees (Restrict) |
| date | date | no |  |
| status | enum AttendanceStatus | no |  |
| check_in | timestamptz | yes |  |
| check_out | timestamptz | yes |  |
| source | string | no | default "MANUAL" |
| marked_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([employeeId, date])`

## Examinations

### `assessments` (Assessment)

Any marked component: an exam paper (theory/practical), a test, a quiz, an assignment.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| section_id | uuid | no | FK → sections (Restrict) |
| subject_id | uuid | no | FK → subjects (Restrict) |
| exam_schedule_id | uuid | yes | FK → exam_schedules (Cascade) |
| name | string | no |  |
| category | enum AssessmentCategory | no |  |
| component | string | no | default "THEORY" |
| total_marks | numeric(7, 2) | no |  |
| weight | numeric(5, 2) | no | default 100 |
| assessed_on | date | yes |  |
| is_locked | boolean | no | default false |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([sectionId, examScheduleId, component])` · `@@index([sectionId, subjectId])`

### `exam_schedules` (ExamSchedule)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| examination_id | uuid | no | FK → examinations (Cascade) |
| class_id | uuid | no | FK → classes (Restrict) |
| subject_id | uuid | no | FK → subjects (Restrict) |
| exam_date | date | no |  |
| start_time | string | no |  |
| end_time | string | no |  |
| classroom_id | uuid | yes | FK → classrooms (Restrict) |
| total_marks | numeric(7, 2) | no |  |
| pass_marks | numeric(7, 2) | no |  |
| practical_marks | numeric(7, 2) | no | default 0 |
| credit_hours | numeric(4, 1) | no | default 0 |

Indexes: `@@unique([examinationId, classId, subjectId])`

### `examinations` (Examination)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| session_id | uuid | no | FK → academic_sessions (Restrict) |
| term_id | uuid | yes | FK → terms (Restrict) |
| grading_scale_id | uuid | no | FK → grading_scales (Restrict) |
| name | string | no |  |
| category | enum AssessmentCategory | no |  |
| start_date | date | no |  |
| end_date | date | no |  |
| status | enum ExamStatus | no | default DRAFT |
| is_supplementary | boolean | no | default false |
| parent_exam_id | uuid | yes | FK → examinations (Restrict) |
| show_position | boolean | no | default true |
| weight | numeric(5, 2) | no | default 100 |
| published_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([campusId, sessionId])`

### `grading_rules` (GradingRule)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| scale_id | uuid | no | FK → grading_scales (Cascade) |
| min_percent | numeric(5, 2) | no |  |
| max_percent | numeric(5, 2) | no |  |
| grade | string | no |  |
| grade_point | numeric(3, 2) | no |  |
| is_pass | boolean | no | default true |
| remark | string | yes |  |

Indexes: `@@unique([scaleId, grade])`

### `grading_scales` (GradingScale)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| type | enum GradingType | no | default PERCENTAGE |
| pass_percentage | numeric(5, 2) | no | default 33 |
| rounding_mode | enum RoundingMode | no | default HALF_UP |
| rounding_decimals | int | no | default 2 |
| is_default | boolean | no | default false |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, name])`

### `invigilation_duties` (InvigilationDuty)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| exam_schedule_id | uuid | no | FK → exam_schedules (Cascade) |
| classroom_id | uuid | no | FK → classrooms (Restrict) |
| employee_id | uuid | no | FK → employees (Restrict) |

Indexes: `@@unique([examScheduleId, employeeId])`

### `mark_history` (MarkHistory)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| mark_id | uuid | no | FK → marks (Cascade) |
| old_value | numeric(7, 2) | yes |  |
| new_value | numeric(7, 2) | yes |  |
| reason | string | yes |  |
| changed_by_id | uuid | no | FK → users (Restrict) |
| created_at | timestamptz | no | default now() |

### `marks` (Mark)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| assessment_id | uuid | no | FK → assessments (Cascade) |
| student_id | uuid | no | FK → students (Restrict) |
| obtained | numeric(7, 2) | yes |  |
| is_absent | boolean | no | default false |
| status | enum MarkStatus | no | default DRAFT |
| entered_by_id | uuid | no | FK → users (Restrict) |
| verified_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([assessmentId, studentId])` · `@@index([studentId])`

### `rechecking_applications` (RecheckingApplication)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| result_item_id | uuid | no | FK → result_items (Cascade) |
| reason | string | no |  |
| status | enum ApprovalStatus | no | default PENDING |
| outcome | string | yes |  |
| created_at | timestamptz | no | default now() |

### `result_items` (ResultItem)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| result_id | uuid | no | FK → results (Cascade) |
| subject_id | uuid | no | FK → subjects (Restrict) |
| subject_name | string | no |  |
| total_marks | numeric(7, 2) | no |  |
| obtained_marks | numeric(7, 2) | no |  |
| percentage | numeric(6, 2) | no |  |
| grade | string | no |  |
| grade_point | numeric(3, 2) | no |  |
| credit_hours | numeric(4, 1) | no |  |
| is_pass | boolean | no |  |
| is_absent | boolean | no | default false |

Indexes: `@@unique([resultId, subjectId])`

### `result_publications` (ResultPublication)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| examination_id | uuid | no | FK → examinations (Cascade) |
| published_by_id | uuid | no | FK → users (Restrict) |
| note | string | yes |  |
| published_at | timestamptz | no | default now() |
| revoked_at | timestamptz | yes |  |

### `results` (Result)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| examination_id | uuid | no | FK → examinations (Cascade) |
| student_id | uuid | no | FK → students (Restrict) |
| enrollment_id | uuid | no | FK → enrollments (Restrict) |
| total_marks | numeric(9, 2) | no |  |
| obtained_marks | numeric(9, 2) | no |  |
| percentage | numeric(6, 2) | no |  |
| grade | string | no |  |
| gpa | numeric(3, 2) | yes |  |
| cgpa | numeric(3, 2) | yes |  |
| position | int | yes |  |
| status | enum ResultStatus | no |  |
| attendance_pct | numeric(5, 2) | yes |  |
| remarks | string | yes |  |
| verification_code | string | no | unique |
| computed_at | timestamptz | no | default now() |

Indexes: `@@unique([examinationId, studentId])`

### `seating_plans` (SeatingPlan)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| exam_schedule_id | uuid | no | FK → exam_schedules (Cascade) |
| classroom_id | uuid | no | FK → classrooms (Restrict) |
| student_id | uuid | no | FK → students (Restrict) |
| seat_no | string | no |  |

Indexes: `@@unique([examScheduleId, studentId])` · `@@unique([examScheduleId, classroomId, seatNo])`

## Fees & finance

### `bank_accounts` (BankAccount)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| title | string | no |  |
| bank_name | string | no |  |
| branch | string | yes |  |
| account_no | string | no |  |
| iban | string | yes |  |
| ledger_account_id | uuid | no | FK → chart_of_accounts (Restrict) |
| show_on_challan | boolean | no | default true |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, accountNo])`

### `chart_of_accounts` (ChartOfAccount)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| code | string | no |  |
| name | string | no |  |
| type | enum AccountType | no |  |
| parent_id | uuid | yes | FK → chart_of_accounts (Restrict) |
| is_system | boolean | no | default false |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, code])`

### `discounts` (Discount)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| category | enum DiscountCategory | no |  |
| type | enum DiscountType | no |  |
| value | numeric(14, 2) | no |  |
| fee_type_codes | string[] | no |  |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, name])`

### `expenses` (Expense)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| expense_date | date | no |  |
| expense_account_id | uuid | no | FK → chart_of_accounts (Restrict) |
| amount | numeric(14, 2) | no |  |
| payee | string | no |  |
| description | string | yes |  |
| method | enum PaymentMethod | no | default CASH |
| bank_account_id | uuid | yes | FK → bank_accounts (Restrict) |
| reference | string | yes |  |
| status | enum ApprovalStatus | no | default APPROVED |
| journal_entry_id | uuid | yes | FK → journal_entries (Restrict) |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([campusId, expenseDate])`

### `fee_structure_items` (FeeStructureItem)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| structure_id | uuid | no | FK → fee_structures (Cascade) |
| fee_type_id | uuid | no | FK → fee_types (Restrict) |
| amount | numeric(14, 2) | no |  |
| frequency | enum FeeFrequency | no |  |

Indexes: `@@unique([structureId, feeTypeId])`

### `fee_structures` (FeeStructure)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| session_id | uuid | no | FK → academic_sessions (Restrict) |
| class_id | uuid | yes | FK → classes (Restrict) |
| program_id | uuid | yes | FK → programs (Restrict) |
| name | string | no |  |
| is_active | boolean | no | default true |
| show_on_website | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([campusId, sessionId, classId])`

### `fee_types` (FeeType)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| code | string | no |  |
| name | string | no |  |
| name_ur | string | yes |  |
| is_refundable | boolean | no | default false |
| ledger_account_id | uuid | no | FK → chart_of_accounts (Restrict) |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, code])`

### `gateway_transactions` (GatewayTransaction)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| provider | string | no |  |
| invoice_id | uuid | yes | FK → invoices (Restrict) |
| amount | numeric(14, 2) | no |  |
| provider_ref | string | yes |  |
| status | string | no | default "INITIATED" |
| request_payload | jsonb | yes |  |
| response_payload | jsonb | yes |  |
| signature_valid | boolean | yes |  |
| payment_id | uuid | yes | FK → payments (Restrict) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([provider, providerRef])`

### `invoice_items` (InvoiceItem)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| invoice_id | uuid | no | FK → invoices (Restrict) |
| fee_type_id | uuid | no | FK → fee_types (Restrict) |
| description | string | no |  |
| amount | numeric(14, 2) | no |  |
| discount | numeric(14, 2) | no | default 0 |
| net_amount | numeric(14, 2) | no |  |

### `invoices` (Invoice)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| session_id | uuid | no | FK → academic_sessions (Restrict) |
| student_id | uuid | no | FK → students (Restrict) |
| enrollment_id | uuid | yes | FK → enrollments (Restrict) |
| challan_no | string | no | unique |
| period | string | no |  |
| description | string | yes |  |
| issue_date | date | no |  |
| due_date | date | no |  |
| subtotal | numeric(14, 2) | no |  |
| discount_total | numeric(14, 2) | no | default 0 |
| fine_total | numeric(14, 2) | no | default 0 |
| total | numeric(14, 2) | no |  |
| paid_amount | numeric(14, 2) | no | default 0 |
| status | enum InvoiceStatus | no | default UNPAID |
| journal_entry_id | uuid | yes | FK → journal_entries (Restrict) |
| created_by_id | uuid | yes | FK → users (SetNull) |
| cancelled_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([studentId, period])` · `@@index([campusId, status, dueDate])`

### `journal_entries` (JournalEntry)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| entry_no | string | no |  |
| entry_date | date | no |  |
| description | string | no |  |
| source_type | string | no |  |
| source_id | uuid | yes |  |
| status | enum JournalStatus | no | default POSTED |
| reversal_of_id | uuid | yes | unique, FK → journal_entries (Restrict) |
| posted_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, entryNo])` · `@@index([sourceType, sourceId])` · `@@index([entryDate])`

### `journal_entry_lines` (JournalEntryLine)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| entry_id | uuid | no | FK → journal_entries (Restrict) |
| account_id | uuid | no | FK → chart_of_accounts (Restrict) |
| debit | numeric(14, 2) | no | default 0 |
| credit | numeric(14, 2) | no | default 0 |
| memo | string | yes |  |

Indexes: `@@index([accountId])`

### `other_income` (OtherIncome)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| income_date | date | no |  |
| income_account_id | uuid | no | FK → chart_of_accounts (Restrict) |
| amount | numeric(14, 2) | no |  |
| source | string | no |  |
| method | enum PaymentMethod | no | default CASH |
| bank_account_id | uuid | yes | FK → bank_accounts (Restrict) |
| journal_entry_id | uuid | yes | FK → journal_entries (Restrict) |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

### `payment_allocations` (PaymentAllocation)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| payment_id | uuid | no | FK → payments (Restrict) |
| invoice_id | uuid | no | FK → invoices (Restrict) |
| amount | numeric(14, 2) | no |  |

Indexes: `@@unique([paymentId, invoiceId])`

### `payments` (Payment)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| student_id | uuid | no | FK → students (Restrict) |
| receipt_no | string | no | unique |
| amount | numeric(14, 2) | no |  |
| method | enum PaymentMethod | no |  |
| reference | string | yes |  |
| idempotency_key | string | no | unique |
| gateway | string | yes |  |
| gateway_txn_id | string | yes | unique |
| status | enum PaymentStatus | no | default COMPLETED |
| bank_account_id | uuid | yes | FK → bank_accounts (Restrict) |
| received_at | timestamptz | no |  |
| received_by_id | uuid | yes | FK → users (SetNull) |
| journal_entry_id | uuid | yes | FK → journal_entries (Restrict) |
| reversed_at | timestamptz | yes |  |
| reversal_reason | string | yes |  |
| unallocated | numeric(14, 2) | no | default 0 |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([campusId, receivedAt])` · `@@index([studentId])`

### `refunds` (Refund)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| student_id | uuid | no | FK → students (Restrict) |
| payment_id | uuid | yes | FK → payments (Restrict) |
| type | string | no | default "FEE_REFUND" |
| amount | numeric(14, 2) | no |  |
| reason | string | no |  |
| status | enum ApprovalStatus | no | default PENDING |
| approved_by_id | uuid | yes | FK → users (SetNull) |
| paid_at | timestamptz | yes |  |
| journal_entry_id | uuid | yes | FK → journal_entries (Restrict) |
| created_at | timestamptz | no | default now() |

### `scholarships` (Scholarship)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| description | string | yes |  |
| type | enum DiscountType | no |  |
| value | numeric(14, 2) | no |  |
| fee_type_codes | string[] | no |  |
| criteria | string | yes |  |
| show_on_website | boolean | no | default true |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, name])`

## HR & payroll

### `employee_loans` (EmployeeLoan)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | FK → employees (Restrict) |
| type | string | no | default "LOAN" |
| principal | numeric(14, 2) | no |  |
| installment | numeric(14, 2) | no |  |
| balance | numeric(14, 2) | no |  |
| issued_on | date | no |  |
| status | string | no | default "ACTIVE" |
| created_at | timestamptz | no | default now() |

### `employee_separations` (EmployeeSeparation)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | unique, FK → employees (Restrict) |
| type | string | no |  |
| notice_date | date | no |  |
| last_working_day | date | no |  |
| reason | string | yes |  |
| clearance | jsonb | yes |  |
| status | enum ApprovalStatus | no | default PENDING |
| created_at | timestamptz | no | default now() |

### `employees` (Employee)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| user_id | uuid | yes | unique, FK → users (SetNull) |
| employee_no | string | no |  |
| department_id | uuid | yes | FK → departments (SetNull) |
| designation_id | uuid | yes | FK → designations (SetNull) |
| type | enum EmployeeType | no |  |
| employment_type | enum EmploymentType | no | default PERMANENT |
| first_name | string | no |  |
| last_name | string | no |  |
| father_name | string | yes |  |
| gender | enum Gender | no |  |
| date_of_birth | date | yes |  |
| cnic_enc | string | yes |  |
| cnic_hash | string | yes |  |
| phone | string | yes |  |
| email | string | yes |  |
| address | string | yes |  |
| joining_date | date | no |  |
| leaving_date | date | yes |  |
| status | enum EmployeeStatus | no | default ACTIVE |
| photo_file_id | uuid | yes | FK → media_files (SetNull) |
| bank_name | string | yes |  |
| bank_account_no | string | yes |  |
| show_on_website | boolean | no | default false |
| website_bio | string | yes |  |
| website_order | int | no | default 0 |
| is_management | boolean | no | default false |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |
| deleted_at | timestamptz | yes |  |

Indexes: `@@unique([institutionId, employeeNo])` · `@@unique([institutionId, cnicHash])` · `@@index([campusId, status])`

### `employment_contracts` (EmploymentContract)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | FK → employees (Cascade) |
| type | enum EmploymentType | no |  |
| start_date | date | no |  |
| end_date | date | yes |  |
| terms | string | yes |  |
| file_id | uuid | yes | FK → media_files (SetNull) |
| created_at | timestamptz | no | default now() |

### `leave_applications` (LeaveApplication)

Used for employee leave AND student leave (one of employeeId / studentId).

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| leave_type_id | uuid | yes | FK → leave_types |
| employee_id | uuid | yes | FK → employees (Restrict) |
| student_id | uuid | yes | FK → students (Restrict) |
| from_date | date | no |  |
| to_date | date | no |  |
| days | numeric(5, 1) | no |  |
| reason | string | no |  |
| status | enum ApprovalStatus | no | default PENDING |
| applied_by_id | uuid | no | FK → users (Restrict) |
| reviewed_by_id | uuid | yes | FK → users (SetNull) |
| review_note | string | yes |  |
| reviewed_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([campusId, status])`

### `leave_balances` (LeaveBalance)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | FK → employees (Cascade) |
| leave_type_id | uuid | no | FK → leave_types (Cascade) |
| year | int | no |  |
| allocated | numeric(5, 1) | no |  |
| used | numeric(5, 1) | no | default 0 |

Indexes: `@@unique([employeeId, leaveTypeId, year])`

### `leave_types` (LeaveType)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| code | string | no |  |
| name | string | no |  |
| annual_quota | numeric(5, 1) | no | default 0 |
| is_paid | boolean | no | default true |
| applies_to | string | no | default "EMPLOYEE" |

Indexes: `@@unique([institutionId, code])`

### `payroll_items` (PayrollItem)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| payroll_id | uuid | no | FK → payrolls (Cascade) |
| code | string | no |  |
| name | string | no |  |
| type | enum SalaryComponentType | no |  |
| amount | numeric(14, 2) | no |  |

### `payroll_runs` (PayrollRun)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| month | string | no |  |
| status | enum PayrollStatus | no | default DRAFT |
| total_gross | numeric(14, 2) | no | default 0 |
| total_net | numeric(14, 2) | no | default 0 |
| approved_by_id | uuid | yes | FK → users (SetNull) |
| approved_at | timestamptz | yes |  |
| journal_entry_id | uuid | yes | FK → journal_entries (Restrict) |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([campusId, month])`

### `payrolls` (Payroll)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| payroll_run_id | uuid | no | FK → payroll_runs (Cascade) |
| employee_id | uuid | no | FK → employees (Restrict) |
| basic_salary | numeric(14, 2) | no |  |
| allowances | numeric(14, 2) | no |  |
| deductions | numeric(14, 2) | no |  |
| tax | numeric(14, 2) | no |  |
| gross_pay | numeric(14, 2) | no |  |
| net_pay | numeric(14, 2) | no |  |
| paid_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([payrollRunId, employeeId])`

### `performance_evaluations` (PerformanceEvaluation)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | FK → employees (Restrict) |
| period | string | no |  |
| scores | jsonb | no |  |
| overall | numeric(5, 2) | no |  |
| comments | string | yes |  |
| evaluator_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([employeeId])`

### `qualifications` (Qualification)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | FK → employees (Cascade) |
| degree | string | no |  |
| institution | string | no |  |
| year | int | yes |  |
| grade | string | yes |  |

### `salary_components` (SalaryComponent)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| code | string | no |  |
| name | string | no |  |
| type | enum SalaryComponentType | no |  |
| calc_type | enum CalcType | no | default FIXED |
| default_value | numeric(14, 2) | no | default 0 |
| is_taxable | boolean | no | default true |
| is_active | boolean | no | default true |

Indexes: `@@unique([institutionId, code])`

### `salary_structure_items` (SalaryStructureItem)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| structure_id | uuid | no | FK → salary_structures (Cascade) |
| component_id | uuid | no | FK → salary_components (Restrict) |
| value | numeric(14, 2) | no |  |

Indexes: `@@unique([structureId, componentId])`

### `salary_structures` (SalaryStructure)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| employee_id | uuid | no | FK → employees (Cascade) |
| effective_from | date | no |  |
| basic_salary | numeric(14, 2) | no |  |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([employeeId, effectiveFrom])`

### `tax_slabs` (TaxSlab)

Configurable annual income tax slabs. Nothing is hard-coded.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| fiscal_year | string | no |  |
| min_income | numeric(14, 2) | no |  |
| max_income | numeric(14, 2) | yes |  |
| fixed_amount | numeric(14, 2) | no | default 0 |
| rate | numeric(6, 4) | no | default 0 |

Indexes: `@@index([institutionId, fiscalYear])`

## LMS

### `course_announcements` (CourseAnnouncement)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| course_id | uuid | no | FK → learning_courses (Cascade) |
| title | string | no |  |
| body | string | no |  |
| created_at | timestamptz | no | default now() |

### `forum_posts` (ForumPost)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| thread_id | uuid | no | FK → forum_threads (Cascade) |
| author_id | uuid | no | FK → users (Restrict) |
| body | string | no |  |
| created_at | timestamptz | no | default now() |

### `forum_threads` (ForumThread)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| course_id | uuid | no | FK → learning_courses (Cascade) |
| author_id | uuid | no | FK → users (Restrict) |
| title | string | no |  |
| body | string | no |  |
| created_at | timestamptz | no | default now() |

### `learning_courses` (LearningCourse)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| session_id | uuid | no | FK → academic_sessions (Restrict) |
| section_id | uuid | no | FK → sections (Restrict) |
| subject_id | uuid | no | FK → subjects (Restrict) |
| teacher_id | uuid | no | FK → teachers (Restrict) |
| title | string | no |  |
| description | string | yes |  |
| is_published | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([sessionId, sectionId, subjectId])`

### `learning_modules` (LearningModule)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| course_id | uuid | no | FK → learning_courses (Cascade) |
| week | int | no |  |
| title | string | no |  |
| sort_order | int | no | default 0 |

### `learning_resources` (LearningResource)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| module_id | uuid | no | FK → learning_modules (Cascade) |
| type | enum ResourceType | no |  |
| title | string | no |  |
| body | string | yes |  |
| url | string | yes |  |
| file_id | uuid | yes | FK → media_files (SetNull) |
| created_at | timestamptz | no | default now() |

### `question_banks` (QuestionBank)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| subject_id | uuid | no | FK → subjects (Restrict) |
| owner_id | uuid | no | FK → users (Restrict) |
| name | string | no |  |
| created_at | timestamptz | no | default now() |

### `question_options` (QuestionOption)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| question_id | uuid | no | FK → questions (Cascade) |
| text | string | no |  |
| is_correct | boolean | no | default false |
| sort_order | int | no | default 0 |

### `questions` (Question)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| bank_id | uuid | no | FK → question_banks (Cascade) |
| type | enum QuestionType | no |  |
| text | string | no |  |
| marks | numeric(5, 2) | no |  |
| explanation | string | yes |  |
| accepted_answers | string[] | no |  |

### `quiz_answers` (QuizAnswer)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| attempt_id | uuid | no | FK → quiz_attempts (Cascade) |
| question_id | uuid | no | FK → questions (Restrict) |
| selected_option_id | uuid | yes | FK → question_options (Restrict) |
| text | string | yes |  |
| is_correct | boolean | yes |  |
| awarded_marks | numeric(5, 2) | yes |  |

Indexes: `@@unique([attemptId, questionId])`

### `quiz_attempts` (QuizAttempt)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| quiz_id | uuid | no | FK → quizzes (Cascade) |
| student_id | uuid | no | FK → students (Restrict) |
| attempt_no | int | no |  |
| question_order | string[] | no |  |
| started_at | timestamptz | no | default now() |
| expires_at | timestamptz | no |  |
| submitted_at | timestamptz | yes |  |
| score | numeric(7, 2) | yes |  |
| max_score | numeric(7, 2) | yes |  |
| status | enum QuizAttemptStatus | no | default IN_PROGRESS |

Indexes: `@@unique([quizId, studentId, attemptNo])`

### `quiz_questions` (QuizQuestion)

| Column | Type | Null | Notes |
|---|---|---|---|
| quiz_id | uuid | no | FK → quizzes (Cascade) |
| question_id | uuid | no | FK → questions (Restrict) |
| sort_order | int | no | default 0 |

Indexes: `@@id([quizId, questionId])`

### `quizzes` (Quiz)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| course_id | uuid | no | FK → learning_courses (Cascade) |
| title | string | no |  |
| instructions | string | yes |  |
| time_limit_minutes | int | no |  |
| max_attempts | int | no | default 1 |
| opens_at | timestamptz | no |  |
| closes_at | timestamptz | no |  |
| randomize | boolean | no | default true |
| answers_visible_at | timestamptz | yes |  |
| is_published | boolean | no | default false |
| created_at | timestamptz | no | default now() |

### `submissions` (Submission)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| assignment_id | uuid | no | FK → assignments (Cascade) |
| student_id | uuid | no | FK → students (Restrict) |
| text | string | yes |  |
| file_id | uuid | yes | FK → media_files (SetNull) |
| submitted_at | timestamptz | no | default now() |
| is_late | boolean | no | default false |
| raw_marks | numeric(7, 2) | yes |  |
| final_marks | numeric(7, 2) | yes |  |
| feedback | string | yes |  |
| graded_by_id | uuid | yes | FK → users (SetNull) |
| graded_at | timestamptz | yes |  |

Indexes: `@@unique([assignmentId, studentId])`

## Library

### `authors` (Author)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |

Indexes: `@@unique([institutionId, name])`

### `book_authors` (BookAuthor)

| Column | Type | Null | Notes |
|---|---|---|---|
| book_id | uuid | no | FK → books (Cascade) |
| author_id | uuid | no | FK → authors (Cascade) |

Indexes: `@@id([bookId, authorId])`

### `book_categories` (BookCategory)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |

Indexes: `@@unique([institutionId, name])`

### `book_copies` (BookCopy)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| book_id | uuid | no | FK → books (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| accession_no | string | no |  |
| barcode | string | no |  |
| shelf | string | yes |  |
| status | enum CopyStatus | no | default AVAILABLE |
| price | numeric(14, 2) | yes |  |
| acquired_on | date | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([campusId, accessionNo])` · `@@unique([barcode])`

### `book_issues` (BookIssue)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| copy_id | uuid | no | FK → book_copies (Restrict) |
| member_id | uuid | no | FK → library_members (Restrict) |
| issued_at | timestamptz | no | default now() |
| due_date | date | no |  |
| returned_at | timestamptz | yes |  |
| renew_count | int | no | default 0 |
| status | enum IssueStatus | no | default ISSUED |
| issued_by_id | uuid | yes | FK → users (SetNull) |

Indexes: `@@index([memberId, status])`

### `books` (Book)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| isbn | string | yes |  |
| title | string | no |  |
| subtitle | string | yes |  |
| edition | string | yes |  |
| publish_year | int | yes |  |
| language | string | no | default "English" |
| category_id | uuid | yes | FK → book_categories (SetNull) |
| publisher_id | uuid | yes | FK → publishers (SetNull) |
| digital_url | string | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([institutionId, title])` · `@@index([isbn])`

### `library_fines` (LibraryFine)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| issue_id | uuid | no | FK → book_issues (Restrict) |
| reason | string | no |  |
| amount | numeric(14, 2) | no |  |
| status | enum FineStatus | no | default UNPAID |
| invoice_id | uuid | yes | FK → invoices (Restrict) |
| created_at | timestamptz | no | default now() |

### `library_members` (LibraryMember)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| card_no | string | no | unique |
| student_id | uuid | yes | unique, FK → students (Restrict) |
| employee_id | uuid | yes | unique, FK → employees (Restrict) |
| max_books | int | no | default 3 |
| loan_days | int | no | default 14 |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |

### `publishers` (Publisher)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |

Indexes: `@@unique([institutionId, name])`

### `reservations` (Reservation)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| book_id | uuid | no | FK → books (Cascade) |
| member_id | uuid | no | FK → library_members (Cascade) |
| status | string | no | default "WAITING" |
| created_at | timestamptz | no | default now() |

## Transport

### `drivers` (Driver)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| employee_id | uuid | yes | FK → employees (Restrict) |
| full_name | string | no |  |
| phone | string | no |  |
| license_no | string | no | unique |
| license_expiry | date | no |  |
| cnic_enc | string | yes |  |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |

### `fuel_logs` (FuelLog)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| vehicle_id | uuid | no | FK → vehicles (Restrict) |
| date | date | no |  |
| litres | numeric(8, 2) | no |  |
| cost | numeric(14, 2) | no |  |
| odometer | int | yes |  |
| created_at | timestamptz | no | default now() |

### `route_stops` (RouteStop)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| route_id | uuid | no | FK → routes (Cascade) |
| name | string | no |  |
| sort_order | int | no |  |
| pickup_time | string | yes |  |
| drop_time | string | yes |  |
| fee_override | numeric(14, 2) | yes |  |

Indexes: `@@unique([routeId, sortOrder])`

### `routes` (Route)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| name | string | no |  |
| vehicle_id | uuid | yes | FK → vehicles (SetNull) |
| driver_id | uuid | yes | FK → drivers (SetNull) |
| monthly_fee | numeric(14, 2) | no |  |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([campusId, name])`

### `transport_allocations` (TransportAllocation)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| route_id | uuid | no | FK → routes (Restrict) |
| stop_id | uuid | yes | FK → route_stops (Restrict) |
| student_id | uuid | yes | FK → students (Restrict) |
| employee_id | uuid | yes | FK → employees (Restrict) |
| start_date | date | no |  |
| end_date | date | yes |  |
| status | enum AllocationStatus | no | default ACTIVE |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([routeId, status])`

### `vehicle_maintenance` (VehicleMaintenance)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| vehicle_id | uuid | no | FK → vehicles (Cascade) |
| date | date | no |  |
| type | string | no |  |
| description | string | yes |  |
| cost | numeric(14, 2) | no |  |
| odometer | int | yes |  |
| created_at | timestamptz | no | default now() |

### `vehicles` (Vehicle)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| registration_no | string | no | unique |
| type | string | no | default "BUS" |
| make | string | yes |  |
| model | string | yes |  |
| capacity | int | no |  |
| insurance_expiry | date | yes |  |
| fitness_expiry | date | yes |  |
| route_permit_expiry | date | yes |  |
| gps_device_id | string | yes |  |
| is_active | boolean | no | default true |
| created_at | timestamptz | no | default now() |

## Hostel

### `hostel_allocations` (HostelAllocation)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| bed_id | uuid | no | FK → hostel_beds (Restrict) |
| student_id | uuid | no | FK → students (Restrict) |
| start_date | date | no |  |
| end_date | date | yes |  |
| status | enum AllocationStatus | no | default ACTIVE |
| cleared_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([studentId])`

### `hostel_beds` (HostelBed)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| room_id | uuid | no | FK → hostel_rooms (Cascade) |
| bed_no | string | no |  |
| is_active | boolean | no | default true |

Indexes: `@@unique([roomId, bedNo])`

### `hostel_leaves` (HostelLeave)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Restrict) |
| from_date | timestamptz | no |  |
| to_date | timestamptz | no |  |
| reason | string | no |  |
| status | enum ApprovalStatus | no | default PENDING |
| created_at | timestamptz | no | default now() |

### `hostel_rooms` (HostelRoom)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| hostel_id | uuid | no | FK → hostels (Cascade) |
| block | string | no |  |
| floor | int | no |  |
| room_no | string | no |  |
| capacity | int | no |  |
| room_type | string | no | default "SHARED" |

Indexes: `@@unique([hostelId, block, roomNo])`

### `hostel_visitors` (HostelVisitor)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| hostel_id | uuid | no | FK → hostels (Restrict) |
| student_id | uuid | no | FK → students (Restrict) |
| visitor_name | string | no |  |
| relation | string | no |  |
| cnic_enc | string | yes |  |
| check_in | timestamptz | no | default now() |
| check_out | timestamptz | yes |  |

### `hostels` (Hostel)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| name | string | no |  |
| gender | enum SectionGender | no |  |
| warden_id | uuid | yes | FK → employees (Restrict) |
| monthly_fee | numeric(14, 2) | no | default 0 |
| mess_fee | numeric(14, 2) | no | default 0 |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([campusId, name])`

## Inventory

### `asset_maintenance` (AssetMaintenance)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| asset_id | uuid | no | FK → assets (Restrict) |
| date | date | no |  |
| description | string | no |  |
| cost | numeric(14, 2) | no | default 0 |
| created_at | timestamptz | no | default now() |

### `assets` (Asset)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| item_id | uuid | no | FK → inventory_items (Restrict) |
| tag_no | string | no | unique |
| serial_no | string | yes |  |
| location | string | yes |  |
| assigned_to | string | yes |  |
| status | string | no | default "IN_USE" |
| purchase_date | date | yes |  |
| cost | numeric(14, 2) | yes |  |
| disposed_at | date | yes |  |
| notes | string | yes |  |
| created_at | timestamptz | no | default now() |

### `inventory_items` (InventoryItem)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| sku | string | no |  |
| name | string | no |  |
| category | string | no |  |
| unit | string | no | default "pcs" |
| is_asset | boolean | no | default false |
| reorder_level | numeric(12, 2) | no | default 0 |
| quantity_on_hand | numeric(12, 2) | no | default 0 |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([campusId, sku])`

### `inventory_transactions` (InventoryTransaction)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| item_id | uuid | no | FK → inventory_items (Restrict) |
| type | enum InventoryTxnType | no |  |
| quantity | numeric(12, 2) | no |  |
| unit_cost | numeric(14, 2) | yes |  |
| balance_after | numeric(12, 2) | no |  |
| reference | string | yes |  |
| purchase_order_id | uuid | yes | FK → purchase_orders (Restrict) |
| issued_to | string | yes |  |
| notes | string | yes |  |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([itemId, createdAt])`

### `purchase_order_items` (PurchaseOrderItem)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| purchase_order_id | uuid | no | FK → purchase_orders (Cascade) |
| item_id | uuid | no | FK → inventory_items (Restrict) |
| quantity | numeric(12, 2) | no |  |
| unit_cost | numeric(14, 2) | no |  |
| received_qty | numeric(12, 2) | no | default 0 |

### `purchase_orders` (PurchaseOrder)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| po_no | string | no | unique |
| supplier_id | uuid | no | FK → suppliers (Restrict) |
| request_id | uuid | yes | FK → purchase_requests (Restrict) |
| status | enum PurchaseStatus | no | default DRAFT |
| order_date | date | no |  |
| total | numeric(14, 2) | no | default 0 |
| approved_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

### `purchase_requests` (PurchaseRequest)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| title | string | no |  |
| items | jsonb | no |  |
| justification | string | yes |  |
| status | enum PurchaseStatus | no | default SUBMITTED |
| requested_by_id | uuid | no | FK → users (Restrict) |
| approved_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

### `suppliers` (Supplier)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| contact_person | string | yes |  |
| phone | string | yes |  |
| email | string | yes |  |
| address | string | yes |  |
| ntn | string | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, name])`

## Front desk

### `appointments` (Appointment)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| visitor_name | string | no |  |
| phone | string | yes |  |
| with_person | string | no |  |
| scheduled_at | timestamptz | no |  |
| purpose | string | yes |  |
| status | enum ApprovalStatus | no | default PENDING |
| created_at | timestamptz | no | default now() |

### `call_logs` (CallLog)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| direction | string | no |  |
| name | string | no |  |
| phone | string | no |  |
| purpose | string | yes |  |
| notes | string | yes |  |
| call_at | timestamptz | no | default now() |

### `inquiries` (Inquiry)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| type | string | no | default "ADMISSION" |
| name | string | no |  |
| phone | string | no |  |
| email | string | yes |  |
| details | string | yes |  |
| source | string | no | default "WALK_IN" |
| status | string | no | default "OPEN" |
| follow_up_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([campusId, followUpAt])`

### `postal_records` (PostalRecord)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| direction | string | no |  |
| reference_no | string | yes |  |
| party | string | no |  |
| courier | string | yes |  |
| date | date | no |  |
| notes | string | yes |  |
| created_at | timestamptz | no | default now() |

### `visitors` (Visitor)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| campus_id | uuid | no | FK → campuses (Restrict) |
| pass_no | string | no | unique |
| full_name | string | no |  |
| phone | string | yes |  |
| cnic_enc | string | yes |  |
| purpose | string | no |  |
| person_to_meet | string | yes |  |
| photo_file_id | uuid | yes | FK → media_files (SetNull) |
| check_in | timestamptz | no | default now() |
| check_out | timestamptz | yes |  |
| created_by_id | uuid | yes | FK → users (SetNull) |

Indexes: `@@index([campusId, checkIn])`

## Communication & engagement

### `announcements` (Announcement)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| title | string | no |  |
| title_ur | string | yes |  |
| body | string | yes |  |
| link | string | yes |  |
| audience | string | no | default "PUBLIC" |
| is_ticker | boolean | no | default false |
| is_emergency | boolean | no | default false |
| priority | int | no | default 0 |
| status | enum PublishStatus | no | default DRAFT |
| starts_at | timestamptz | yes |  |
| ends_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([institutionId, status, audience])`

### `certificates` (Certificate)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| template_id | uuid | yes | FK → document_templates (SetNull) |
| type | string | no |  |
| certificate_no | string | no | unique |
| verification_code | string | no | unique |
| student_id | uuid | yes | FK → students (Restrict) |
| employee_id | uuid | yes | FK → employees (Restrict) |
| public_data | jsonb | no |  |
| data | jsonb | no |  |
| status | enum CertificateStatus | no | default ISSUED |
| issued_at | timestamptz | no | default now() |
| issued_by_id | uuid | yes | FK → users (SetNull) |
| revoked_at | timestamptz | yes |  |
| revoke_reason | string | yes |  |
| reissue_of_id | uuid | yes | FK → certificates (Restrict) |

Indexes: `@@index([studentId])`

### `complaint_comments` (ComplaintComment)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| complaint_id | uuid | no | FK → complaints (Cascade) |
| author_id | uuid | no | FK → users (Restrict) |
| body | string | no |  |
| is_internal | boolean | no | default false |
| file_id | uuid | yes | FK → media_files (SetNull) |
| created_at | timestamptz | no | default now() |

### `complaints` (Complaint)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | no | FK → campuses (Restrict) |
| ticket_no | string | no | unique |
| category | string | no |  |
| priority | enum Priority | no | default MEDIUM |
| status | enum ComplaintStatus | no | default OPEN |
| subject | string | no |  |
| description | string | no |  |
| is_anonymous | boolean | no | default false |
| submitted_by_id | uuid | yes | FK → users (SetNull) |
| department_id | uuid | yes | FK → departments (Restrict) |
| assigned_to_id | uuid | yes | FK → users (SetNull) |
| escalation_level | int | no | default 0 |
| resolution | string | yes |  |
| feedback_rating | int | yes |  |
| resolved_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([campusId, status])`

### `document_templates` (DocumentTemplate)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| type | string | no |  |
| name | string | no |  |
| body | string | no |  |
| page_size | string | no | default "A4" |
| orientation | string | no | default "portrait" |
| is_active | boolean | no | default true |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, type, name])`

### `message_batches` (MessageBatch)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| title | string | no |  |
| channel | enum Channel | no |  |
| audience | jsonb | no |  |
| total | int | no | default 0 |
| created_by_id | uuid | yes | FK → users (SetNull) |
| scheduled_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

### `messages` (Message)

Outbound message queue (email/SMS/WhatsApp/push). Processed by the worker.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| batch_id | uuid | yes | FK → message_batches (SetNull) |
| channel | enum Channel | no |  |
| recipient | string | no |  |
| user_id | uuid | yes | FK → users (SetNull) |
| subject | string | yes |  |
| body | string | no |  |
| template_code | string | yes |  |
| status | enum MessageStatus | no | default QUEUED |
| attempts | int | no | default 0 |
| max_attempts | int | no | default 3 |
| last_error | string | yes |  |
| provider_ref | string | yes |  |
| scheduled_at | timestamptz | no | default now() |
| sent_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([status, scheduledAt])`

### `parent_teacher_meetings` (ParentTeacherMeeting)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| student_id | uuid | no | FK → students (Restrict) |
| guardian_id | uuid | no | FK → guardians (Restrict) |
| teacher_id | uuid | no | FK → teachers (Restrict) |
| scheduled_at | timestamptz | no |  |
| agenda | string | yes |  |
| status | enum ApprovalStatus | no | default PENDING |
| notes | string | yes |  |
| created_at | timestamptz | no | default now() |

### `push_subscriptions` (PushSubscription)

Browser push subscription (Web Push / VAPID) for one device of a user. Removed when the push service reports it expired.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| user_id | uuid | no | FK → users (Cascade) |
| endpoint | string | no | unique |
| p256dh | string | no |  |
| auth | string | no |  |
| user_agent | string | yes |  |
| created_at | timestamptz | no | default now() |
| last_used_at | timestamptz | yes |  |

Indexes: `@@index([userId])`

## Website CMS

### `achievements` (Achievement)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| title | string | no |  |
| title_ur | string | yes |  |
| description | string | yes |  |
| achieved_on | date | yes |  |
| image_url | string | yes |  |
| status | enum PublishStatus | no | default PUBLISHED |
| sort_order | int | no | default 0 |
| created_at | timestamptz | no | default now() |

### `career_posts` (CareerPost)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| title | string | no |  |
| department | string | yes |  |
| description | string | no |  |
| closing_date | date | yes |  |
| status | enum PublishStatus | no | default DRAFT |
| created_at | timestamptz | no | default now() |

### `contact_inquiries` (ContactInquiry)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| email | string | yes |  |
| phone | string | yes |  |
| subject | string | no |  |
| message | string | no |  |
| status | string | no | default "NEW" |
| ip_address | string | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([institutionId, status])`

### `content_revisions` (ContentRevision)

Generic revision store for news, events, announcements etc.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| entity_type | string | no |  |
| entity_id | uuid | no |  |
| snapshot | jsonb | no |  |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@index([entityType, entityId])`

### `downloads` (Download)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| title | string | no |  |
| title_ur | string | yes |  |
| category | string | no | default "General" |
| file_url | string | no |  |
| is_prospectus | boolean | no | default false |
| enabled | boolean | no | default true |
| created_at | timestamptz | no | default now() |

### `events` (Event)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| campus_id | uuid | yes | FK → campuses (Restrict) |
| slug | string | no |  |
| title | string | no |  |
| title_ur | string | yes |  |
| description | string | yes |  |
| starts_at | timestamptz | no |  |
| ends_at | timestamptz | yes |  |
| venue | string | yes |  |
| cover_url | string | yes |  |
| status | enum PublishStatus | no | default DRAFT |
| publish_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, slug])` · `@@index([institutionId, startsAt])`

### `facilities` (Facility)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| slug | string | no |  |
| name | string | no |  |
| name_ur | string | yes |  |
| category | string | no | default "GENERAL" |
| description | string | yes |  |
| description_ur | string | yes |  |
| icon | string | yes |  |
| image_url | string | yes |  |
| sort_order | int | no | default 0 |
| enabled | boolean | no | default true |

Indexes: `@@unique([institutionId, slug])`

### `faqs` (Faq)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| category | string | no | default "General" |
| question | string | no |  |
| question_ur | string | yes |  |
| answer | string | no |  |
| answer_ur | string | yes |  |
| sort_order | int | no | default 0 |
| enabled | boolean | no | default true |

### `galleries` (Gallery)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| slug | string | no |  |
| title | string | no |  |
| title_ur | string | yes |  |
| type | enum GalleryType | no | default PHOTO |
| cover_url | string | yes |  |
| status | enum PublishStatus | no | default PUBLISHED |
| event_date | date | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, slug])`

### `gallery_images` (GalleryImage)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| gallery_id | uuid | no | FK → galleries (Cascade) |
| image_url | string | yes |  |
| video_url | string | yes |  |
| caption | string | yes |  |
| sort_order | int | no | default 0 |

### `menu_items` (MenuItem)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| menu_id | uuid | no | FK → menus (Cascade) |
| parent_id | uuid | yes | FK → menu_items (Cascade) |
| label | string | no |  |
| label_ur | string | yes |  |
| url | string | no |  |
| sort_order | int | no | default 0 |
| open_in_new | boolean | no | default false |
| enabled | boolean | no | default true |

Indexes: `@@index([menuId, parentId, sortOrder])`

### `menus` (Menu)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| location | enum MenuLocation | no |  |
| name | string | no |  |

Indexes: `@@unique([institutionId, location])`

### `news` (News)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| slug | string | no |  |
| title | string | no |  |
| title_ur | string | yes |  |
| excerpt | string | yes |  |
| body | string | no |  |
| body_ur | string | yes |  |
| cover_url | string | yes |  |
| status | enum PublishStatus | no | default DRAFT |
| publish_at | timestamptz | yes |  |
| is_featured | boolean | no | default false |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, slug])` · `@@index([institutionId, status, publishAt])`

### `newsletter_subscribers` (NewsletterSubscriber)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| email | string | no |  |
| confirmed_at | timestamptz | yes |  |
| unsubscribed_at | timestamptz | yes |  |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([institutionId, email])`

### `page_revisions` (PageRevision)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| page_id | uuid | no | FK → pages (Cascade) |
| version | int | no |  |
| snapshot | jsonb | no |  |
| note | string | yes |  |
| created_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |

Indexes: `@@unique([pageId, version])`

### `page_sections` (PageSection)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| page_id | uuid | no | FK → pages (Cascade) |
| type | string | no |  |
| sort_order | int | no |  |
| enabled | boolean | no | default true |
| content | jsonb | no |  |
| content_ur | jsonb | yes |  |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([pageId, sortOrder])`

### `pages` (Page)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Cascade) |
| slug | string | no |  |
| title | string | no |  |
| title_ur | string | yes |  |
| status | enum PublishStatus | no | default DRAFT |
| publish_at | timestamptz | yes |  |
| is_system | boolean | no | default false |
| seo_title | string | yes |  |
| seo_description | string | yes |  |
| og_image | string | yes |  |
| version | int | no | default 1 |
| created_by_id | uuid | yes | FK → users (SetNull) |
| updated_by_id | uuid | yes | FK → users (SetNull) |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@unique([institutionId, slug])`

### `seo_settings` (SeoSetting)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| path | string | no |  |
| title | string | yes |  |
| description | string | yes |  |
| keywords | string | yes |  |
| og_image | string | yes |  |
| no_index | boolean | no | default false |

Indexes: `@@unique([institutionId, path])`

### `sliders` (Slider)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| title | string | no |  |
| title_ur | string | yes |  |
| subtitle | string | yes |  |
| subtitle_ur | string | yes |  |
| image_url | string | no |  |
| cta_label | string | yes |  |
| cta_url | string | yes |  |
| sort_order | int | no | default 0 |
| enabled | boolean | no | default true |
| created_at | timestamptz | no | default now() |
| updated_at | timestamptz | no |  |

Indexes: `@@index([institutionId, enabled, sortOrder])`

### `testimonials` (Testimonial)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| name | string | no |  |
| role | string | yes |  |
| quote | string | no |  |
| quote_ur | string | yes |  |
| photo_url | string | yes |  |
| sort_order | int | no | default 0 |
| enabled | boolean | no | default true |
| created_at | timestamptz | no | default now() |

### `translations` (Translation)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | FK → institutions (Restrict) |
| namespace | string | no |  |
| key | string | no |  |
| locale | string | no |  |
| value | string | no |  |

Indexes: `@@unique([institutionId, namespace, key, locale])`

### `website_settings` (WebsiteSetting)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, default uuid() |
| institution_id | uuid | no | unique, FK → institutions (Cascade) |
| site_name | string | no |  |
| site_name_ur | string | yes |  |
| tagline | string | yes |  |
| tagline_ur | string | yes |  |
| logo_url | string | yes |  |
| favicon_url | string | yes |  |
| primary_color | string | no | default "#0b2545" |
| secondary_color | string | no | default "#ffffff" |
| accent_color | string | no | default "#c9a227" |
| font_heading | string | no | default "Playfair Display" |
| font_body | string | no | default "Inter" |
| phone | string | yes |  |
| email | string | yes |  |
| address | string | yes |  |
| address_ur | string | yes |  |
| whatsapp | string | yes |  |
| map_embed_url | string | yes |  |
| latitude | numeric(9, 6) | yes |  |
| longitude | numeric(9, 6) | yes |  |
| social_links | jsonb | yes |  |
| footer_text | string | yes |  |
| footer_text_ur | string | yes |  |
| stats_config | jsonb | yes |  |
| admission_banner | jsonb | yes |  |
| prospectus_url | string | yes |  |
| default_seo | jsonb | yes |  |
| updated_at | timestamptz | no |  |

## Enum types

| Enum | Values |
|---|---|
| Gender | MALE, FEMALE, OTHER |
| InstitutionType | SCHOOL, COLLEGE, SCHOOL_AND_COLLEGE |
| SectionGender | COED, BOYS, GIRLS |
| ProgramLevel | PRE_PRIMARY, PRIMARY, MIDDLE, SECONDARY, INTERMEDIATE, ADP, BS, OTHER |
| ExamSystem | ANNUAL, SEMESTER |
| TermType | TERM, SEMESTER |
| PublishStatus | DRAFT, SCHEDULED, PUBLISHED, ARCHIVED |
| UserStatus | ACTIVE, INVITED, SUSPENDED, DISABLED |
| StudentStatus | ACTIVE, SUSPENDED, WITHDRAWN, GRADUATED, ALUMNI |
| EnrollmentStatus | ACTIVE, PROMOTED, DEMOTED, RETAINED, TRANSFERRED, WITHDRAWN, GRADUATED |
| AdmissionStatus | DRAFT, SUBMITTED, UNDER_REVIEW, TEST_SCHEDULED, INTERVIEW_SCHEDULED, SHORTLISTED, WAITING_LIST, APPROVED, REJECTED, ENROLLED |
| AttendanceStatus | PRESENT, ABSENT, LATE, EXCUSED, LEAVE, HALF_DAY, HOLIDAY |
| AttendanceScope | DAILY, SUBJECT, PERIOD |
| ApprovalStatus | PENDING, APPROVED, REJECTED, CANCELLED |
| EmployeeType | TEACHING, NON_TEACHING |
| EmploymentType | PERMANENT, CONTRACT, VISITING, PART_TIME, PROBATION |
| EmployeeStatus | ACTIVE, ON_LEAVE, RESIGNED, RETIRED, TERMINATED |
| AssessmentCategory | MONTHLY_TEST, QUIZ, ASSIGNMENT, MIDTERM, FINAL, ANNUAL, PRACTICAL, INTERNAL, EXTERNAL, PROJECT |
| ExamStatus | DRAFT, SCHEDULED, ONGOING, MARKS_ENTRY, VERIFIED, APPROVED, PUBLISHED |
| MarkStatus | DRAFT, SUBMITTED, VERIFIED |
| GradingType | PERCENTAGE, GPA, PASS_FAIL |
| RoundingMode | HALF_UP, HALF_EVEN, FLOOR, CEIL |
| ResultStatus | PASS, FAIL, SUPPLEMENTARY, INCOMPLETE |
| FeeFrequency | ONE_TIME, MONTHLY, QUARTERLY, SEMESTER, ANNUAL |
| InvoiceStatus | UNPAID, PARTIAL, PAID, CANCELLED |
| PaymentMethod | CASH, BANK_TRANSFER, BANK_CHALLAN, CHEQUE, EASYPAISA, JAZZCASH, ONLINE_GATEWAY |
| PaymentStatus | PENDING, COMPLETED, FAILED, REVERSED |
| DiscountType | PERCENT, FIXED |
| DiscountCategory | SIBLING, STAFF_CHILD, MERIT, NEED_BASED, WAIVER, OTHER |
| AccountType | ASSET, LIABILITY, EQUITY, INCOME, EXPENSE |
| JournalStatus | POSTED, REVERSED |
| PayrollStatus | DRAFT, APPROVED, PAID, CANCELLED |
| SalaryComponentType | ALLOWANCE, DEDUCTION, BONUS, OVERTIME |
| CalcType | FIXED, PERCENT_OF_BASIC |
| MediaVisibility | PUBLIC, PRIVATE |
| MenuLocation | HEADER, FOOTER, TOPBAR |
| GalleryType | PHOTO, VIDEO |
| ResourceType | NOTE, PDF, VIDEO_LINK, LINK, FILE |
| QuestionType | MCQ, TRUE_FALSE, SHORT, DESCRIPTIVE |
| QuizAttemptStatus | IN_PROGRESS, SUBMITTED, GRADED, EXPIRED |
| CopyStatus | AVAILABLE, ISSUED, RESERVED, LOST, DAMAGED, WITHDRAWN |
| IssueStatus | ISSUED, RETURNED, LOST |
| FineStatus | UNPAID, PAID, WAIVED |
| AllocationStatus | ACTIVE, ENDED |
| InventoryTxnType | RECEIVE, ISSUE, RETURN, ADJUST, DISPOSE, DAMAGE |
| PurchaseStatus | DRAFT, SUBMITTED, APPROVED, REJECTED, ORDERED, RECEIVED, CANCELLED |
| Channel | EMAIL, SMS, WHATSAPP, IN_APP, PUSH |
| MessageStatus | QUEUED, SENDING, SENT, DELIVERED, FAILED, CANCELLED |
| ComplaintStatus | OPEN, ASSIGNED, IN_PROGRESS, RESOLVED, CLOSED, REOPENED |
| Priority | LOW, MEDIUM, HIGH, URGENT |
| CertificateStatus | ISSUED, REVOKED |
| BackupStatus | RUNNING, SUCCEEDED, FAILED |
| Weekday | MON, TUE, WED, THU, FRI, SAT, SUN |
| TimetableStatus | DRAFT, PUBLISHED, ARCHIVED |
