# Entity–relationship diagrams

Generated from `prisma/schema.prisma` by `node prisma/tools/gen-schema-docs.mjs`. One diagram per domain; links to tables in other domains are shown with the foreign table name only. Column details are in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). GitHub, GitLab and VS Code (Markdown Preview Mermaid) render these diagrams.

## Overview

```mermaid
flowchart LR
  INST[Institution & campuses] --> ACAD[Academics: sessions, classes, sections, subjects]
  INST --> USERS[Users, roles, permissions]
  ACAD --> STU[Students & guardians]
  ADM[Admissions] --> STU
  STU --> ATT[Attendance]
  STU --> EXM[Exams & results]
  STU --> FEE[Fee invoices & payments]
  FEE --> GL[General ledger: journals]
  HR[Employees & payroll] --> GL
  HR --> ACAD
  STU --> LMS[LMS]
  STU --> OPS[Library, transport, hostel]
  INV[Inventory & purchasing] --> GL
  CMS[Website CMS] --> PUB[Public website]
  USERS --> AUD[Audit log]
```

## Identity & access

```mermaid
erDiagram
  email_verification_tokens {
    uuid id PK
    uuid user_id FK
    string token_hash
  }
  users ||--o{ email_verification_tokens : "user"
  login_attempts {
    uuid id PK
  }
  password_reset_tokens {
    uuid id PK
    uuid user_id FK
    string token_hash
  }
  users ||--o{ password_reset_tokens : "user"
  permissions {
    uuid id PK
    string code
  }
  refresh_tokens {
    uuid id PK
    uuid session_id FK
    string token_hash
  }
  sessions ||--o{ refresh_tokens : "session"
  role_permissions {
    uuid role_id FK
    uuid permission_id FK
  }
  roles ||--o{ role_permissions : "role"
  permissions ||--o{ role_permissions : "permission"
  roles {
    uuid id PK
    uuid institution_id FK
    string code
    string name
  }
  institutions ||--o{ roles : "institution"
  sessions {
    uuid id PK
    uuid user_id FK
  }
  users ||--o{ sessions : "user"
  user_roles {
    uuid id PK
    uuid user_id FK
    uuid role_id FK
    uuid campus_id FK
  }
  users ||--o{ user_roles : "user"
  roles ||--o{ user_roles : "role"
  campuses ||--o{ user_roles : "campus"
  users {
    uuid id PK
    uuid institution_id FK
    uuid avatar_file_id FK
    enum_UserStatus status
  }
  institutions ||--o{ users : "institution"
```

## Institution & settings

```mermaid
erDiagram
  academic_sessions {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ academic_sessions : "institution"
  audit_logs {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid user_id FK
    string record_id FK
  }
  backup_records {
    uuid id PK
    enum_BackupStatus status
    uuid created_by_id FK
  }
  users ||--o{ backup_records : "createdBy"
  campuses {
    uuid id PK
    uuid institution_id FK
    string code
    string name
  }
  institutions ||--o{ campuses : "institution"
  departments {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    string code
    string name
    uuid head_employee_id FK
  }
  institutions ||--o{ departments : "institution"
  campuses ||--o{ departments : "campus"
  employees ||--o{ departments : "headEmployee"
  designations {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ designations : "institution"
  holidays {
    uuid id PK
    uuid session_id FK
    uuid campus_id FK
    string name
  }
  academic_sessions ||--o{ holidays : "session"
  campuses ||--o{ holidays : "campus"
  id_sequences {
    uuid id PK
    uuid institution_id FK
  }
  institutions ||--o{ id_sequences : "institution"
  institutions {
    uuid id PK
    string name
  }
  media_files {
    uuid id PK
    uuid institution_id FK
    string storage_key
    uuid uploaded_by_id FK
  }
  institutions ||--o{ media_files : "institution"
  users ||--o{ media_files : "uploadedBy"
  notification_preferences {
    uuid id PK
    uuid user_id FK
  }
  users ||--o{ notification_preferences : "user"
  notification_templates {
    uuid id PK
    uuid institution_id FK
    string code
  }
  institutions ||--o{ notification_templates : "institution"
  notifications {
    uuid id PK
    uuid user_id FK
    string title
  }
  users ||--o{ notifications : "user"
  period_definitions {
    uuid id PK
    uuid shift_id FK
  }
  shifts ||--o{ period_definitions : "shift"
  settings {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid updated_by_id FK
  }
  institutions ||--o{ settings : "institution"
  campuses ||--o{ settings : "campus"
  users ||--o{ settings : "updatedBy"
  shifts {
    uuid id PK
    uuid campus_id FK
    string name
  }
  campuses ||--o{ shifts : "campus"
  terms {
    uuid id PK
    uuid session_id FK
    string name
  }
  academic_sessions ||--o{ terms : "session"
```

## Academics

```mermaid
erDiagram
  assignments {
    uuid id PK
    uuid course_id FK
    string title
    uuid attachment_file_id FK
  }
  calendar_events {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid session_id FK
    string title
  }
  institutions ||--o{ calendar_events : "institution"
  campuses ||--o{ calendar_events : "campus"
  academic_sessions ||--o{ calendar_events : "session"
  classes {
    uuid id PK
    uuid institution_id FK
    uuid program_id FK
    string code
    string name
  }
  institutions ||--o{ classes : "institution"
  programs ||--o{ classes : "program"
  classrooms {
    uuid id PK
    uuid campus_id FK
    string code
    string name
  }
  campuses ||--o{ classrooms : "campus"
  curriculum {
    uuid id PK
    uuid class_id FK
    uuid subject_id FK
  }
  classes ||--o{ curriculum : "class"
  subjects ||--o{ curriculum : "subject"
  programs {
    uuid id PK
    uuid institution_id FK
    uuid department_id FK
    string code
    string name
  }
  institutions ||--o{ programs : "institution"
  sections {
    uuid id PK
    uuid campus_id FK
    uuid class_id FK
    uuid shift_id FK
    string name
    uuid room_id FK
  }
  campuses ||--o{ sections : "campus"
  classes ||--o{ sections : "class"
  classrooms ||--o{ sections : "room"
  subjects {
    uuid id PK
    uuid institution_id FK
    uuid department_id FK
    string code
    string name
  }
  institutions ||--o{ subjects : "institution"
  teacher_assignments {
    uuid id PK
    uuid session_id FK
    uuid section_id FK
    uuid subject_id FK
    uuid teacher_id FK
  }
  sections ||--o{ teacher_assignments : "section"
  teachers ||--o{ teacher_assignments : "teacher"
  academic_sessions ||--o{ teacher_assignments : "session"
  subjects ||--o{ teacher_assignments : "subject"
  teacher_availability {
    uuid id PK
    uuid teacher_id FK
  }
  teachers ||--o{ teacher_availability : "teacher"
  teachers {
    uuid id PK
    uuid employee_id FK
  }
  employees ||--o{ teachers : "employee"
  timetable_slots {
    uuid id PK
    uuid timetable_id FK
    uuid subject_id FK
    uuid teacher_id FK
    uuid classroom_id FK
    uuid substitute_teacher_id FK
  }
  timetables ||--o{ timetable_slots : "timetable"
  subjects ||--o{ timetable_slots : "subject"
  teachers ||--o{ timetable_slots : "teacher"
  classrooms ||--o{ timetable_slots : "classroom"
  teachers ||--o{ timetable_slots : "substituteTeacher"
  timetables {
    uuid id PK
    uuid session_id FK
    uuid section_id FK
    string name
    enum_TimetableStatus status
  }
  sections ||--o{ timetables : "section"
  academic_sessions ||--o{ timetables : "session"
```

## Students & admissions

```mermaid
erDiagram
  admission_applications {
    uuid id PK
    uuid institution_id FK
    uuid cycle_id FK
    string application_no
    enum_AdmissionStatus status
    uuid student_id FK
    uuid decided_by_id FK
  }
  admission_cycles ||--o{ admission_applications : "cycle"
  students ||--o{ admission_applications : "student"
  institutions ||--o{ admission_applications : "institution"
  users ||--o{ admission_applications : "decidedBy"
  admission_cycles {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid session_id FK
    uuid class_id FK
    uuid program_id FK
    string title
  }
  institutions ||--o{ admission_cycles : "institution"
  campuses ||--o{ admission_cycles : "campus"
  academic_sessions ||--o{ admission_cycles : "session"
  classes ||--o{ admission_cycles : "class"
  admission_documents {
    uuid id PK
    uuid application_id FK
    uuid file_id FK
  }
  admission_applications ||--o{ admission_documents : "application"
  admission_status_history {
    uuid id PK
    uuid application_id FK
    uuid changed_by_id FK
  }
  admission_applications ||--o{ admission_status_history : "application"
  users ||--o{ admission_status_history : "changedBy"
  admission_tests {
    uuid id PK
    uuid cycle_id FK
    string title
  }
  admission_cycles ||--o{ admission_tests : "cycle"
  enrollments {
    uuid id PK
    uuid student_id FK
    uuid session_id FK
    uuid campus_id FK
    uuid class_id FK
    uuid section_id FK
    uuid program_id FK
    enum_EnrollmentStatus status
  }
  students ||--o{ enrollments : "student"
  academic_sessions ||--o{ enrollments : "session"
  campuses ||--o{ enrollments : "campus"
  classes ||--o{ enrollments : "class"
  sections ||--o{ enrollments : "section"
  guardians {
    uuid id PK
    uuid institution_id FK
    uuid user_id FK
  }
  institutions ||--o{ guardians : "institution"
  users ||--o{ guardians : "user"
  interviews {
    uuid id PK
    uuid application_id FK
  }
  admission_applications ||--o{ interviews : "application"
  merit_list_entries {
    uuid id PK
    uuid merit_list_id FK
    uuid application_id FK
  }
  merit_lists ||--o{ merit_list_entries : "meritList"
  admission_applications ||--o{ merit_list_entries : "application"
  merit_lists {
    uuid id PK
    uuid cycle_id FK
    string title
    uuid generated_by_id FK
  }
  admission_cycles ||--o{ merit_lists : "cycle"
  users ||--o{ merit_lists : "generatedBy"
  student_attendance {
    uuid id PK
    uuid session_id FK
    uuid student_id FK
    enum_AttendanceStatus status
  }
  students ||--o{ student_attendance : "student"
  student_disciplinary_records {
    uuid id PK
    uuid student_id FK
    uuid created_by_id FK
  }
  students ||--o{ student_disciplinary_records : "student"
  users ||--o{ student_disciplinary_records : "createdBy"
  student_discounts {
    uuid id PK
    uuid student_id FK
    uuid discount_id FK
    uuid scholarship_id FK
    uuid approved_by_id FK
  }
  students ||--o{ student_discounts : "student"
  users ||--o{ student_discounts : "approvedBy"
  student_documents {
    uuid id PK
    uuid student_id FK
    string title
    uuid file_id FK
  }
  students ||--o{ student_documents : "student"
  student_fee_overrides {
    uuid id PK
    uuid student_id FK
    uuid fee_type_id FK
  }
  students ||--o{ student_fee_overrides : "student"
  student_guardians {
    uuid student_id FK
    uuid guardian_id FK
  }
  students ||--o{ student_guardians : "student"
  guardians ||--o{ student_guardians : "guardian"
  student_medical_records {
    uuid id PK
    uuid student_id FK
    uuid created_by_id FK
  }
  students ||--o{ student_medical_records : "student"
  users ||--o{ student_medical_records : "createdBy"
  student_promotions {
    uuid id PK
    uuid student_id FK
    uuid from_enrollment_id FK
    uuid to_enrollment_id FK
    uuid created_by_id FK
  }
  students ||--o{ student_promotions : "student"
  enrollments ||--o{ student_promotions : "fromEnrollment"
  enrollments ||--o{ student_promotions : "toEnrollment"
  users ||--o{ student_promotions : "createdBy"
  student_societies {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ student_societies : "institution"
  student_subjects {
    uuid id PK
    uuid enrollment_id FK
    uuid subject_id FK
  }
  enrollments ||--o{ student_subjects : "enrollment"
  subjects ||--o{ student_subjects : "subject"
  student_transfers {
    uuid id PK
    uuid student_id FK
    uuid from_enrollment_id FK
    uuid to_enrollment_id FK
    uuid created_by_id FK
  }
  students ||--o{ student_transfers : "student"
  enrollments ||--o{ student_transfers : "fromEnrollment"
  enrollments ||--o{ student_transfers : "toEnrollment"
  users ||--o{ student_transfers : "createdBy"
  students {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid user_id FK
    uuid photo_file_id FK
    enum_StudentStatus status
    string qr_token
    uuid created_by_id FK
  }
  institutions ||--o{ students : "institution"
  campuses ||--o{ students : "campus"
  users ||--o{ students : "user"
  users ||--o{ students : "createdBy"
  users ||--o{ students : "updatedBy"
```

## Attendance

```mermaid
erDiagram
  attendance_corrections {
    uuid id PK
    uuid student_attendance_id FK
    enum_ApprovalStatus status
    uuid requested_by_id FK
    uuid reviewed_by_id FK
  }
  users ||--o{ attendance_corrections : "requestedBy"
  users ||--o{ attendance_corrections : "reviewedBy"
  attendance_sessions {
    uuid id PK
    uuid campus_id FK
    uuid section_id FK
    uuid subject_id FK
    uuid taken_by_id FK
  }
  sections ||--o{ attendance_sessions : "section"
  campuses ||--o{ attendance_sessions : "campus"
  subjects ||--o{ attendance_sessions : "subject"
  users ||--o{ attendance_sessions : "takenBy"
  employee_attendance {
    uuid id PK
    uuid employee_id FK
    enum_AttendanceStatus status
    uuid marked_by_id FK
  }
  employees ||--o{ employee_attendance : "employee"
  users ||--o{ employee_attendance : "markedBy"
```

## Examinations

```mermaid
erDiagram
  assessments {
    uuid id PK
    uuid section_id FK
    uuid subject_id FK
    uuid exam_schedule_id FK
    string name
    uuid created_by_id FK
  }
  exam_schedules ||--o{ assessments : "examSchedule"
  sections ||--o{ assessments : "section"
  subjects ||--o{ assessments : "subject"
  users ||--o{ assessments : "createdBy"
  exam_schedules {
    uuid id PK
    uuid examination_id FK
    uuid class_id FK
    uuid subject_id FK
    uuid classroom_id FK
  }
  examinations ||--o{ exam_schedules : "examination"
  classes ||--o{ exam_schedules : "class"
  subjects ||--o{ exam_schedules : "subject"
  examinations {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid session_id FK
    uuid term_id FK
    uuid grading_scale_id FK
    string name
    enum_ExamStatus status
  }
  academic_sessions ||--o{ examinations : "session"
  grading_scales ||--o{ examinations : "gradingScale"
  institutions ||--o{ examinations : "institution"
  campuses ||--o{ examinations : "campus"
  examinations ||--o{ examinations : "parentExam"
  grading_rules {
    uuid id PK
    uuid scale_id FK
  }
  grading_scales ||--o{ grading_rules : "scale"
  grading_scales {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ grading_scales : "institution"
  invigilation_duties {
    uuid id PK
    uuid exam_schedule_id FK
    uuid classroom_id FK
    uuid employee_id FK
  }
  exam_schedules ||--o{ invigilation_duties : "examSchedule"
  employees ||--o{ invigilation_duties : "employee"
  mark_history {
    uuid id PK
    uuid mark_id FK
    uuid changed_by_id FK
  }
  marks ||--o{ mark_history : "mark"
  users ||--o{ mark_history : "changedBy"
  marks {
    uuid id PK
    uuid assessment_id FK
    uuid student_id FK
    enum_MarkStatus status
    uuid entered_by_id FK
    uuid verified_by_id FK
  }
  assessments ||--o{ marks : "assessment"
  students ||--o{ marks : "student"
  users ||--o{ marks : "enteredBy"
  users ||--o{ marks : "verifiedBy"
  rechecking_applications {
    uuid id PK
    uuid result_item_id FK
    enum_ApprovalStatus status
  }
  result_items ||--o{ rechecking_applications : "resultItem"
  result_items {
    uuid id PK
    uuid result_id FK
    uuid subject_id FK
  }
  results ||--o{ result_items : "result"
  subjects ||--o{ result_items : "subject"
  result_publications {
    uuid id PK
    uuid examination_id FK
    uuid published_by_id FK
  }
  examinations ||--o{ result_publications : "examination"
  users ||--o{ result_publications : "publishedBy"
  results {
    uuid id PK
    uuid examination_id FK
    uuid student_id FK
    uuid enrollment_id FK
    enum_ResultStatus status
    string verification_code
  }
  examinations ||--o{ results : "examination"
  students ||--o{ results : "student"
  seating_plans {
    uuid id PK
    uuid exam_schedule_id FK
    uuid classroom_id FK
    uuid student_id FK
  }
  exam_schedules ||--o{ seating_plans : "examSchedule"
  students ||--o{ seating_plans : "student"
```

## Fees & finance

```mermaid
erDiagram
  bank_accounts {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    string title
    uuid ledger_account_id FK
  }
  institutions ||--o{ bank_accounts : "institution"
  campuses ||--o{ bank_accounts : "campus"
  chart_of_accounts ||--o{ bank_accounts : "ledgerAccount"
  chart_of_accounts {
    uuid id PK
    uuid institution_id FK
    string code
    string name
    uuid parent_id FK
  }
  institutions ||--o{ chart_of_accounts : "institution"
  chart_of_accounts ||--o{ chart_of_accounts : "parent"
  discounts {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ discounts : "institution"
  expenses {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid expense_account_id FK
    uuid bank_account_id FK
    enum_ApprovalStatus status
    uuid journal_entry_id FK
    uuid created_by_id FK
  }
  institutions ||--o{ expenses : "institution"
  campuses ||--o{ expenses : "campus"
  chart_of_accounts ||--o{ expenses : "expenseAccount"
  bank_accounts ||--o{ expenses : "bankAccount"
  journal_entries ||--o{ expenses : "journalEntry"
  users ||--o{ expenses : "createdBy"
  fee_structure_items {
    uuid id PK
    uuid structure_id FK
    uuid fee_type_id FK
  }
  fee_structures ||--o{ fee_structure_items : "structure"
  fee_types ||--o{ fee_structure_items : "feeType"
  fee_structures {
    uuid id PK
    uuid campus_id FK
    uuid session_id FK
    uuid class_id FK
    uuid program_id FK
    string name
  }
  campuses ||--o{ fee_structures : "campus"
  academic_sessions ||--o{ fee_structures : "session"
  classes ||--o{ fee_structures : "class"
  fee_types {
    uuid id PK
    uuid institution_id FK
    string code
    string name
    uuid ledger_account_id FK
  }
  institutions ||--o{ fee_types : "institution"
  chart_of_accounts ||--o{ fee_types : "ledgerAccount"
  gateway_transactions {
    uuid id PK
    uuid invoice_id FK
    string status
    uuid payment_id FK
  }
  invoices ||--o{ gateway_transactions : "invoice"
  payments ||--o{ gateway_transactions : "payment"
  invoice_items {
    uuid id PK
    uuid invoice_id FK
    uuid fee_type_id FK
  }
  invoices ||--o{ invoice_items : "invoice"
  fee_types ||--o{ invoice_items : "feeType"
  invoices {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid session_id FK
    uuid student_id FK
    uuid enrollment_id FK
    string challan_no
    enum_InvoiceStatus status
  }
  students ||--o{ invoices : "student"
  institutions ||--o{ invoices : "institution"
  campuses ||--o{ invoices : "campus"
  academic_sessions ||--o{ invoices : "session"
  journal_entries ||--o{ invoices : "journalEntry"
  users ||--o{ invoices : "createdBy"
  journal_entries {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid source_id FK
    enum_JournalStatus status
    uuid reversal_of_id FK
    uuid posted_by_id FK
  }
  institutions ||--o{ journal_entries : "institution"
  campuses ||--o{ journal_entries : "campus"
  users ||--o{ journal_entries : "postedBy"
  journal_entries ||--o{ journal_entries : "reversalOf"
  journal_entry_lines {
    uuid id PK
    uuid entry_id FK
    uuid account_id FK
  }
  journal_entries ||--o{ journal_entry_lines : "entry"
  chart_of_accounts ||--o{ journal_entry_lines : "account"
  other_income {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid income_account_id FK
    uuid bank_account_id FK
    uuid journal_entry_id FK
    uuid created_by_id FK
  }
  institutions ||--o{ other_income : "institution"
  campuses ||--o{ other_income : "campus"
  chart_of_accounts ||--o{ other_income : "incomeAccount"
  bank_accounts ||--o{ other_income : "bankAccount"
  journal_entries ||--o{ other_income : "journalEntry"
  users ||--o{ other_income : "createdBy"
  payment_allocations {
    uuid id PK
    uuid payment_id FK
    uuid invoice_id FK
  }
  payments ||--o{ payment_allocations : "payment"
  invoices ||--o{ payment_allocations : "invoice"
  payments {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid student_id FK
    string receipt_no
    string idempotency_key
    string gateway_txn_id FK
    enum_PaymentStatus status
  }
  students ||--o{ payments : "student"
  institutions ||--o{ payments : "institution"
  campuses ||--o{ payments : "campus"
  bank_accounts ||--o{ payments : "bankAccount"
  users ||--o{ payments : "receivedBy"
  journal_entries ||--o{ payments : "journalEntry"
  refunds {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid student_id FK
    uuid payment_id FK
    enum_ApprovalStatus status
    uuid approved_by_id FK
    uuid journal_entry_id FK
  }
  payments ||--o{ refunds : "payment"
  institutions ||--o{ refunds : "institution"
  campuses ||--o{ refunds : "campus"
  students ||--o{ refunds : "student"
  users ||--o{ refunds : "approvedBy"
  journal_entries ||--o{ refunds : "journalEntry"
  scholarships {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ scholarships : "institution"
```

## HR & payroll

```mermaid
erDiagram
  employee_loans {
    uuid id PK
    uuid employee_id FK
    string status
  }
  employees ||--o{ employee_loans : "employee"
  employee_separations {
    uuid id PK
    uuid employee_id FK
    enum_ApprovalStatus status
  }
  employees ||--o{ employee_separations : "employee"
  employees {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    uuid user_id FK
    uuid department_id FK
    uuid designation_id FK
    enum_EmployeeStatus status
    uuid photo_file_id FK
  }
  institutions ||--o{ employees : "institution"
  campuses ||--o{ employees : "campus"
  users ||--o{ employees : "user"
  employment_contracts {
    uuid id PK
    uuid employee_id FK
    uuid file_id FK
  }
  employees ||--o{ employment_contracts : "employee"
  leave_applications {
    uuid id PK
    uuid campus_id FK
    uuid leave_type_id FK
    uuid employee_id FK
    uuid student_id FK
    enum_ApprovalStatus status
    uuid applied_by_id FK
    uuid reviewed_by_id FK
  }
  leave_types ||--o{ leave_applications : "leaveType"
  campuses ||--o{ leave_applications : "campus"
  employees ||--o{ leave_applications : "employee"
  students ||--o{ leave_applications : "student"
  users ||--o{ leave_applications : "appliedBy"
  users ||--o{ leave_applications : "reviewedBy"
  leave_balances {
    uuid id PK
    uuid employee_id FK
    uuid leave_type_id FK
  }
  employees ||--o{ leave_balances : "employee"
  leave_types ||--o{ leave_balances : "leaveType"
  leave_types {
    uuid id PK
    uuid institution_id FK
    string code
    string name
  }
  institutions ||--o{ leave_types : "institution"
  payroll_items {
    uuid id PK
    uuid payroll_id FK
    string code
    string name
  }
  payrolls ||--o{ payroll_items : "payroll"
  payroll_runs {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    enum_PayrollStatus status
    uuid approved_by_id FK
    uuid journal_entry_id FK
    uuid created_by_id FK
  }
  institutions ||--o{ payroll_runs : "institution"
  campuses ||--o{ payroll_runs : "campus"
  users ||--o{ payroll_runs : "approvedBy"
  users ||--o{ payroll_runs : "createdBy"
  payrolls {
    uuid id PK
    uuid payroll_run_id FK
    uuid employee_id FK
  }
  payroll_runs ||--o{ payrolls : "run"
  employees ||--o{ payrolls : "employee"
  performance_evaluations {
    uuid id PK
    uuid employee_id FK
    uuid evaluator_id FK
  }
  employees ||--o{ performance_evaluations : "employee"
  users ||--o{ performance_evaluations : "evaluator"
  qualifications {
    uuid id PK
    uuid employee_id FK
  }
  employees ||--o{ qualifications : "employee"
  salary_components {
    uuid id PK
    uuid institution_id FK
    string code
    string name
  }
  institutions ||--o{ salary_components : "institution"
  salary_structure_items {
    uuid id PK
    uuid structure_id FK
    uuid component_id FK
  }
  salary_structures ||--o{ salary_structure_items : "structure"
  salary_components ||--o{ salary_structure_items : "component"
  salary_structures {
    uuid id PK
    uuid employee_id FK
    uuid created_by_id FK
  }
  employees ||--o{ salary_structures : "employee"
  users ||--o{ salary_structures : "createdBy"
  tax_slabs {
    uuid id PK
    uuid institution_id FK
  }
  institutions ||--o{ tax_slabs : "institution"
```

## LMS

```mermaid
erDiagram
  course_announcements {
    uuid id PK
    uuid course_id FK
    string title
  }
  learning_courses ||--o{ course_announcements : "course"
  forum_posts {
    uuid id PK
    uuid thread_id FK
    uuid author_id FK
  }
  forum_threads ||--o{ forum_posts : "thread"
  users ||--o{ forum_posts : "author"
  forum_threads {
    uuid id PK
    uuid course_id FK
    uuid author_id FK
    string title
  }
  learning_courses ||--o{ forum_threads : "course"
  users ||--o{ forum_threads : "author"
  learning_courses {
    uuid id PK
    uuid session_id FK
    uuid section_id FK
    uuid subject_id FK
    uuid teacher_id FK
    string title
  }
  academic_sessions ||--o{ learning_courses : "session"
  sections ||--o{ learning_courses : "section"
  subjects ||--o{ learning_courses : "subject"
  learning_modules {
    uuid id PK
    uuid course_id FK
    string title
  }
  learning_courses ||--o{ learning_modules : "course"
  learning_resources {
    uuid id PK
    uuid module_id FK
    string title
    uuid file_id FK
  }
  learning_modules ||--o{ learning_resources : "module"
  question_banks {
    uuid id PK
    uuid subject_id FK
    uuid owner_id FK
    string name
  }
  subjects ||--o{ question_banks : "subject"
  users ||--o{ question_banks : "owner"
  question_options {
    uuid id PK
    uuid question_id FK
  }
  questions ||--o{ question_options : "question"
  questions {
    uuid id PK
    uuid bank_id FK
  }
  question_banks ||--o{ questions : "bank"
  quiz_answers {
    uuid id PK
    uuid attempt_id FK
    uuid question_id FK
    uuid selected_option_id FK
  }
  quiz_attempts ||--o{ quiz_answers : "attempt"
  questions ||--o{ quiz_answers : "question"
  question_options ||--o{ quiz_answers : "selectedOption"
  quiz_attempts {
    uuid id PK
    uuid quiz_id FK
    uuid student_id FK
    enum_QuizAttemptStatus status
  }
  quizzes ||--o{ quiz_attempts : "quiz"
  students ||--o{ quiz_attempts : "student"
  quiz_questions {
    uuid quiz_id FK
    uuid question_id FK
  }
  quizzes ||--o{ quiz_questions : "quiz"
  questions ||--o{ quiz_questions : "question"
  quizzes {
    uuid id PK
    uuid course_id FK
    string title
  }
  learning_courses ||--o{ quizzes : "course"
  submissions {
    uuid id PK
    uuid assignment_id FK
    uuid student_id FK
    uuid file_id FK
    uuid graded_by_id FK
  }
  students ||--o{ submissions : "student"
  users ||--o{ submissions : "gradedBy"
```

## Library

```mermaid
erDiagram
  authors {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ authors : "institution"
  book_authors {
    uuid book_id FK
    uuid author_id FK
  }
  books ||--o{ book_authors : "book"
  authors ||--o{ book_authors : "author"
  book_categories {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ book_categories : "institution"
  book_copies {
    uuid id PK
    uuid book_id FK
    uuid campus_id FK
    enum_CopyStatus status
  }
  books ||--o{ book_copies : "book"
  campuses ||--o{ book_copies : "campus"
  book_issues {
    uuid id PK
    uuid copy_id FK
    uuid member_id FK
    enum_IssueStatus status
    uuid issued_by_id FK
  }
  book_copies ||--o{ book_issues : "copy"
  library_members ||--o{ book_issues : "member"
  users ||--o{ book_issues : "issuedBy"
  books {
    uuid id PK
    uuid institution_id FK
    string title
    uuid category_id FK
    uuid publisher_id FK
  }
  book_categories ||--o{ books : "category"
  publishers ||--o{ books : "publisher"
  institutions ||--o{ books : "institution"
  library_fines {
    uuid id PK
    uuid issue_id FK
    enum_FineStatus status
    uuid invoice_id FK
  }
  book_issues ||--o{ library_fines : "issue"
  library_members {
    uuid id PK
    uuid campus_id FK
    string card_no
    uuid student_id FK
    uuid employee_id FK
  }
  campuses ||--o{ library_members : "campus"
  students ||--o{ library_members : "student"
  employees ||--o{ library_members : "employee"
  publishers {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ publishers : "institution"
  reservations {
    uuid id PK
    uuid book_id FK
    uuid member_id FK
    string status
  }
  books ||--o{ reservations : "book"
  library_members ||--o{ reservations : "member"
```

## Transport

```mermaid
erDiagram
  drivers {
    uuid id PK
    uuid campus_id FK
    uuid employee_id FK
    string license_no
  }
  campuses ||--o{ drivers : "campus"
  employees ||--o{ drivers : "employee"
  fuel_logs {
    uuid id PK
    uuid vehicle_id FK
  }
  vehicles ||--o{ fuel_logs : "vehicle"
  route_stops {
    uuid id PK
    uuid route_id FK
    string name
  }
  routes ||--o{ route_stops : "route"
  routes {
    uuid id PK
    uuid campus_id FK
    string name
    uuid vehicle_id FK
    uuid driver_id FK
  }
  vehicles ||--o{ routes : "vehicle"
  drivers ||--o{ routes : "driver"
  campuses ||--o{ routes : "campus"
  transport_allocations {
    uuid id PK
    uuid route_id FK
    uuid stop_id FK
    uuid student_id FK
    uuid employee_id FK
    enum_AllocationStatus status
  }
  routes ||--o{ transport_allocations : "route"
  route_stops ||--o{ transport_allocations : "stop"
  students ||--o{ transport_allocations : "student"
  employees ||--o{ transport_allocations : "employee"
  vehicle_maintenance {
    uuid id PK
    uuid vehicle_id FK
  }
  vehicles ||--o{ vehicle_maintenance : "vehicle"
  vehicles {
    uuid id PK
    uuid campus_id FK
    string registration_no
    string gps_device_id FK
  }
  campuses ||--o{ vehicles : "campus"
```

## Hostel

```mermaid
erDiagram
  hostel_allocations {
    uuid id PK
    uuid bed_id FK
    uuid student_id FK
    enum_AllocationStatus status
  }
  hostel_beds ||--o{ hostel_allocations : "bed"
  students ||--o{ hostel_allocations : "student"
  hostel_beds {
    uuid id PK
    uuid room_id FK
  }
  hostel_rooms ||--o{ hostel_beds : "room"
  hostel_leaves {
    uuid id PK
    uuid student_id FK
    enum_ApprovalStatus status
  }
  students ||--o{ hostel_leaves : "student"
  hostel_rooms {
    uuid id PK
    uuid hostel_id FK
  }
  hostels ||--o{ hostel_rooms : "hostel"
  hostel_visitors {
    uuid id PK
    uuid hostel_id FK
    uuid student_id FK
  }
  hostels ||--o{ hostel_visitors : "hostel"
  students ||--o{ hostel_visitors : "student"
  hostels {
    uuid id PK
    uuid campus_id FK
    string name
    uuid warden_id FK
  }
  campuses ||--o{ hostels : "campus"
  employees ||--o{ hostels : "warden"
```

## Inventory

```mermaid
erDiagram
  asset_maintenance {
    uuid id PK
    uuid asset_id FK
  }
  assets ||--o{ asset_maintenance : "asset"
  assets {
    uuid id PK
    uuid item_id FK
    string tag_no
    string status
  }
  inventory_items ||--o{ assets : "item"
  inventory_items {
    uuid id PK
    uuid campus_id FK
    string name
  }
  campuses ||--o{ inventory_items : "campus"
  inventory_transactions {
    uuid id PK
    uuid item_id FK
    uuid purchase_order_id FK
    uuid created_by_id FK
  }
  inventory_items ||--o{ inventory_transactions : "item"
  purchase_orders ||--o{ inventory_transactions : "purchaseOrder"
  users ||--o{ inventory_transactions : "createdBy"
  purchase_order_items {
    uuid id PK
    uuid purchase_order_id FK
    uuid item_id FK
  }
  purchase_orders ||--o{ purchase_order_items : "purchaseOrder"
  inventory_items ||--o{ purchase_order_items : "item"
  purchase_orders {
    uuid id PK
    uuid campus_id FK
    string po_no
    uuid supplier_id FK
    uuid request_id FK
    enum_PurchaseStatus status
    uuid approved_by_id FK
  }
  suppliers ||--o{ purchase_orders : "supplier"
  campuses ||--o{ purchase_orders : "campus"
  purchase_requests ||--o{ purchase_orders : "request"
  users ||--o{ purchase_orders : "approvedBy"
  purchase_requests {
    uuid id PK
    uuid campus_id FK
    string title
    enum_PurchaseStatus status
    uuid requested_by_id FK
    uuid approved_by_id FK
  }
  campuses ||--o{ purchase_requests : "campus"
  users ||--o{ purchase_requests : "requestedBy"
  users ||--o{ purchase_requests : "approvedBy"
  suppliers {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ suppliers : "institution"
```

## Front desk

```mermaid
erDiagram
  appointments {
    uuid id PK
    uuid campus_id FK
    enum_ApprovalStatus status
  }
  campuses ||--o{ appointments : "campus"
  call_logs {
    uuid id PK
    uuid campus_id FK
    string name
  }
  campuses ||--o{ call_logs : "campus"
  inquiries {
    uuid id PK
    uuid campus_id FK
    string name
    string status
  }
  campuses ||--o{ inquiries : "campus"
  postal_records {
    uuid id PK
    uuid campus_id FK
  }
  campuses ||--o{ postal_records : "campus"
  visitors {
    uuid id PK
    uuid campus_id FK
    string pass_no
    uuid photo_file_id FK
    uuid created_by_id FK
  }
  campuses ||--o{ visitors : "campus"
  users ||--o{ visitors : "createdBy"
```

## Communication & engagement

```mermaid
erDiagram
  announcements {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    string title
    enum_PublishStatus status
  }
  institutions ||--o{ announcements : "institution"
  campuses ||--o{ announcements : "campus"
  certificates {
    uuid id PK
    uuid institution_id FK
    uuid template_id FK
    string certificate_no
    string verification_code
    uuid student_id FK
    uuid employee_id FK
    enum_CertificateStatus status
  }
  document_templates ||--o{ certificates : "template"
  institutions ||--o{ certificates : "institution"
  students ||--o{ certificates : "student"
  employees ||--o{ certificates : "employee"
  users ||--o{ certificates : "issuedBy"
  certificates ||--o{ certificates : "reissueOf"
  complaint_comments {
    uuid id PK
    uuid complaint_id FK
    uuid author_id FK
    uuid file_id FK
  }
  complaints ||--o{ complaint_comments : "complaint"
  users ||--o{ complaint_comments : "author"
  complaints {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    string ticket_no
    enum_ComplaintStatus status
    uuid submitted_by_id FK
    uuid department_id FK
    uuid assigned_to_id FK
  }
  institutions ||--o{ complaints : "institution"
  campuses ||--o{ complaints : "campus"
  users ||--o{ complaints : "submittedBy"
  users ||--o{ complaints : "assignedTo"
  document_templates {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ document_templates : "institution"
  message_batches {
    uuid id PK
    uuid institution_id FK
    string title
    uuid created_by_id FK
  }
  institutions ||--o{ message_batches : "institution"
  users ||--o{ message_batches : "createdBy"
  messages {
    uuid id PK
    uuid institution_id FK
    uuid batch_id FK
    uuid user_id FK
    enum_MessageStatus status
  }
  message_batches ||--o{ messages : "batch"
  institutions ||--o{ messages : "institution"
  users ||--o{ messages : "user"
  parent_teacher_meetings {
    uuid id PK
    uuid student_id FK
    uuid guardian_id FK
    uuid teacher_id FK
    enum_ApprovalStatus status
  }
  students ||--o{ parent_teacher_meetings : "student"
  push_subscriptions {
    uuid id PK
    uuid user_id FK
    string endpoint
  }
  users ||--o{ push_subscriptions : "user"
```

## Website CMS

```mermaid
erDiagram
  achievements {
    uuid id PK
    uuid institution_id FK
    string title
    enum_PublishStatus status
  }
  institutions ||--o{ achievements : "institution"
  career_posts {
    uuid id PK
    uuid institution_id FK
    string title
    enum_PublishStatus status
  }
  institutions ||--o{ career_posts : "institution"
  contact_inquiries {
    uuid id PK
    uuid institution_id FK
    string name
    string status
  }
  institutions ||--o{ contact_inquiries : "institution"
  content_revisions {
    uuid id PK
    uuid entity_id FK
    uuid created_by_id FK
  }
  users ||--o{ content_revisions : "createdBy"
  downloads {
    uuid id PK
    uuid institution_id FK
    string title
  }
  institutions ||--o{ downloads : "institution"
  events {
    uuid id PK
    uuid institution_id FK
    uuid campus_id FK
    string title
    enum_PublishStatus status
  }
  institutions ||--o{ events : "institution"
  campuses ||--o{ events : "campus"
  facilities {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ facilities : "institution"
  faqs {
    uuid id PK
    uuid institution_id FK
  }
  institutions ||--o{ faqs : "institution"
  galleries {
    uuid id PK
    uuid institution_id FK
    string title
    enum_PublishStatus status
  }
  institutions ||--o{ galleries : "institution"
  gallery_images {
    uuid id PK
    uuid gallery_id FK
  }
  galleries ||--o{ gallery_images : "gallery"
  menu_items {
    uuid id PK
    uuid menu_id FK
    uuid parent_id FK
  }
  menus ||--o{ menu_items : "menu"
  menu_items ||--o{ menu_items : "parent"
  menus {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ menus : "institution"
  news {
    uuid id PK
    uuid institution_id FK
    string title
    enum_PublishStatus status
    uuid created_by_id FK
  }
  institutions ||--o{ news : "institution"
  users ||--o{ news : "createdBy"
  newsletter_subscribers {
    uuid id PK
    uuid institution_id FK
  }
  institutions ||--o{ newsletter_subscribers : "institution"
  page_revisions {
    uuid id PK
    uuid page_id FK
    uuid created_by_id FK
  }
  pages ||--o{ page_revisions : "page"
  users ||--o{ page_revisions : "createdBy"
  page_sections {
    uuid id PK
    uuid page_id FK
  }
  pages ||--o{ page_sections : "page"
  pages {
    uuid id PK
    uuid institution_id FK
    string title
    enum_PublishStatus status
    uuid created_by_id FK
    uuid updated_by_id FK
  }
  institutions ||--o{ pages : "institution"
  users ||--o{ pages : "createdBy"
  users ||--o{ pages : "updatedBy"
  seo_settings {
    uuid id PK
    uuid institution_id FK
    string title
  }
  institutions ||--o{ seo_settings : "institution"
  sliders {
    uuid id PK
    uuid institution_id FK
    string title
  }
  institutions ||--o{ sliders : "institution"
  testimonials {
    uuid id PK
    uuid institution_id FK
    string name
  }
  institutions ||--o{ testimonials : "institution"
  translations {
    uuid id PK
    uuid institution_id FK
  }
  institutions ||--o{ translations : "institution"
  website_settings {
    uuid id PK
    uuid institution_id FK
  }
  institutions ||--o{ website_settings : "institution"
```
