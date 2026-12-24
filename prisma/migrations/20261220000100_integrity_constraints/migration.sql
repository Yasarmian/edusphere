-- =====================================================================
-- EduSphere integrity rules that Prisma's schema language cannot express.
-- Hand-written migration. Safe to run on a clean database after "init".
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. NULL-safe uniqueness (PostgreSQL 15+: NULLS NOT DISTINCT)
-- ---------------------------------------------------------------------
DROP INDEX IF EXISTS "settings_institution_id_campus_id_key_key";
CREATE UNIQUE INDEX "settings_institution_id_campus_id_key_key"
  ON "settings"("institution_id", "campus_id", "key") NULLS NOT DISTINCT;

DROP INDEX IF EXISTS "user_roles_user_id_role_id_campus_id_key";
CREATE UNIQUE INDEX "user_roles_user_id_role_id_campus_id_key"
  ON "user_roles"("user_id", "role_id", "campus_id") NULLS NOT DISTINCT;

DROP INDEX IF EXISTS "teacher_assignments_session_id_section_id_subject_id_teache_key";
CREATE UNIQUE INDEX "teacher_assignments_session_id_section_id_subject_id_teache_key"
  ON "teacher_assignments"("session_id", "section_id", "subject_id", "teacher_id") NULLS NOT DISTINCT;

DROP INDEX IF EXISTS "period_definitions_shift_id_day_period_no_key";
CREATE UNIQUE INDEX "period_definitions_shift_id_day_period_no_key"
  ON "period_definitions"("shift_id", "day", "period_no") NULLS NOT DISTINCT;

-- ---------------------------------------------------------------------
-- 2. "Only one active ..." partial unique indexes
-- ---------------------------------------------------------------------
-- a bed can be held by only one active student; a student holds only one active bed
CREATE UNIQUE INDEX "hostel_allocations_one_active_per_bed"
  ON "hostel_allocations"("bed_id") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "hostel_allocations_one_active_per_student"
  ON "hostel_allocations"("student_id") WHERE "status" = 'ACTIVE';

-- a physical book copy can be issued only once at a time
CREATE UNIQUE INDEX "book_issues_one_open_per_copy"
  ON "book_issues"("copy_id") WHERE "status" = 'ISSUED';

-- one active transport allocation per student / employee
CREATE UNIQUE INDEX "transport_allocations_one_active_student"
  ON "transport_allocations"("student_id") WHERE "status" = 'ACTIVE' AND "student_id" IS NOT NULL;
CREATE UNIQUE INDEX "transport_allocations_one_active_employee"
  ON "transport_allocations"("employee_id") WHERE "status" = 'ACTIVE' AND "employee_id" IS NOT NULL;

-- one ACTIVE enrollment per student per academic session
CREATE UNIQUE INDEX "enrollments_one_active_per_session"
  ON "enrollments"("student_id", "session_id") WHERE "status" = 'ACTIVE';

-- one current academic session per institution
CREATE UNIQUE INDEX "academic_sessions_one_current"
  ON "academic_sessions"("institution_id") WHERE "is_current";

-- one default grading scale per institution
CREATE UNIQUE INDEX "grading_scales_one_default"
  ON "grading_scales"("institution_id") WHERE "is_default";

-- roll numbers unique inside a section for active enrollments
CREATE UNIQUE INDEX "enrollments_roll_no_per_section"
  ON "enrollments"("section_id", "session_id", "roll_no") WHERE "roll_no" IS NOT NULL AND "status" = 'ACTIVE';

-- ---------------------------------------------------------------------
-- 3. CHECK constraints
-- ---------------------------------------------------------------------
ALTER TABLE "journal_entry_lines"
  ADD CONSTRAINT "jel_non_negative" CHECK ("debit" >= 0 AND "credit" >= 0),
  ADD CONSTRAINT "jel_one_side" CHECK (("debit" = 0) <> ("credit" = 0));

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "payments_unallocated_range" CHECK ("unallocated" >= 0 AND "unallocated" <= "amount");

ALTER TABLE "payment_allocations"
  ADD CONSTRAINT "payment_allocations_positive" CHECK ("amount" > 0);

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_amounts_valid" CHECK (
    "subtotal" >= 0 AND "discount_total" >= 0 AND "fine_total" >= 0 AND "total" >= 0
    AND "paid_amount" >= 0 AND "paid_amount" <= "total"),
  ADD CONSTRAINT "invoices_dates_valid" CHECK ("due_date" >= "issue_date");

ALTER TABLE "invoice_items"
  ADD CONSTRAINT "invoice_items_amounts_valid" CHECK ("amount" >= 0 AND "discount" >= 0 AND "discount" <= "amount" AND "net_amount" = "amount" - "discount");

ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "other_income" ADD CONSTRAINT "other_income_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "fee_structure_items" ADD CONSTRAINT "fee_items_amount_non_negative" CHECK ("amount" >= 0);

ALTER TABLE "marks" ADD CONSTRAINT "marks_obtained_non_negative" CHECK ("obtained" IS NULL OR "obtained" >= 0);
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_total_positive" CHECK ("total_marks" > 0);
ALTER TABLE "grading_rules" ADD CONSTRAINT "grading_rules_range" CHECK ("min_percent" >= 0 AND "max_percent" <= 100 AND "min_percent" <= "max_percent");

ALTER TABLE "academic_sessions" ADD CONSTRAINT "academic_sessions_dates" CHECK ("end_date" > "start_date");
ALTER TABLE "terms" ADD CONSTRAINT "terms_dates" CHECK ("end_date" >= "start_date");
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_dates" CHECK ("end_date" >= "start_date");
ALTER TABLE "leave_applications" ADD CONSTRAINT "leave_dates" CHECK ("to_date" >= "from_date" AND "days" > 0),
  ADD CONSTRAINT "leave_subject" CHECK (("employee_id" IS NULL) <> ("student_id" IS NULL));
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_qty_non_negative" CHECK ("quantity_on_hand" >= 0);
ALTER TABLE "sections" ADD CONSTRAINT "sections_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "hostel_rooms" ADD CONSTRAINT "hostel_rooms_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "library_members" ADD CONSTRAINT "library_member_owner" CHECK (("student_id" IS NULL) <> ("employee_id" IS NULL));
ALTER TABLE "transport_allocations" ADD CONSTRAINT "transport_alloc_owner" CHECK (("student_id" IS NULL) <> ("employee_id" IS NULL));
ALTER TABLE "student_discounts" ADD CONSTRAINT "student_discount_source" CHECK (("discount_id" IS NULL) <> ("scholarship_id" IS NULL));

-- ---------------------------------------------------------------------
-- 4. Double-entry: every journal entry must balance (checked at COMMIT)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION edusphere_check_journal_balance() RETURNS trigger AS $$
DECLARE
  v_entry uuid;
  v_debit numeric;
  v_credit numeric;
  v_count int;
BEGIN
  v_entry := COALESCE(NEW.entry_id, OLD.entry_id);
  SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0), COUNT(*)
    INTO v_debit, v_credit, v_count
    FROM journal_entry_lines WHERE entry_id = v_entry;
  IF v_count < 2 THEN
    RAISE EXCEPTION 'Journal entry % must have at least two lines', v_entry USING ERRCODE = '23514';
  END IF;
  IF v_debit <> v_credit THEN
    RAISE EXCEPTION 'Journal entry % is not balanced (debit %, credit %)', v_entry, v_debit, v_credit USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "journal_lines_balanced"
  AFTER INSERT OR UPDATE ON "journal_entry_lines"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION edusphere_check_journal_balance();

-- ---------------------------------------------------------------------
-- 5. Posted financial records are immutable and never deleted.
--    Corrections are made with reversal entries.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION edusphere_forbid_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Records in % cannot be deleted; post a reversal instead', TG_TABLE_NAME USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_entries_no_delete" BEFORE DELETE ON "journal_entries" FOR EACH ROW EXECUTE FUNCTION edusphere_forbid_delete();
CREATE TRIGGER "journal_entry_lines_no_delete" BEFORE DELETE ON "journal_entry_lines" FOR EACH ROW EXECUTE FUNCTION edusphere_forbid_delete();
CREATE TRIGGER "payments_no_delete" BEFORE DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION edusphere_forbid_delete();
CREATE TRIGGER "payment_allocations_no_delete" BEFORE DELETE ON "payment_allocations" FOR EACH ROW EXECUTE FUNCTION edusphere_forbid_delete();
CREATE TRIGGER "invoices_no_delete" BEFORE DELETE ON "invoices" FOR EACH ROW EXECUTE FUNCTION edusphere_forbid_delete();
CREATE TRIGGER "invoice_items_no_delete" BEFORE DELETE ON "invoice_items" FOR EACH ROW EXECUTE FUNCTION edusphere_forbid_delete();
CREATE TRIGGER "refunds_no_delete" BEFORE DELETE ON "refunds" FOR EACH ROW EXECUTE FUNCTION edusphere_forbid_delete();
CREATE TRIGGER "audit_logs_no_delete" BEFORE DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION edusphere_forbid_delete();

CREATE OR REPLACE FUNCTION edusphere_journal_line_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Posted journal lines are immutable' USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "journal_entry_lines_immutable" BEFORE UPDATE ON "journal_entry_lines" FOR EACH ROW EXECUTE FUNCTION edusphere_journal_line_immutable();

CREATE OR REPLACE FUNCTION edusphere_journal_entry_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.entry_date <> OLD.entry_date OR NEW.entry_no <> OLD.entry_no OR NEW.institution_id <> OLD.institution_id THEN
    RAISE EXCEPTION 'Posted journal entries are immutable (only status may change)' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'REVERSED' AND NEW.status <> 'REVERSED' THEN
    RAISE EXCEPTION 'A reversed journal entry cannot be re-opened' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "journal_entries_guard" BEFORE UPDATE ON "journal_entries" FOR EACH ROW EXECUTE FUNCTION edusphere_journal_entry_guard();

CREATE OR REPLACE FUNCTION edusphere_payment_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.amount <> OLD.amount OR NEW.student_id <> OLD.student_id OR NEW.receipt_no <> OLD.receipt_no THEN
    RAISE EXCEPTION 'Payment amount, student and receipt number are immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "payments_guard" BEFORE UPDATE ON "payments" FOR EACH ROW EXECUTE FUNCTION edusphere_payment_guard();

-- ---------------------------------------------------------------------
-- 6. Search helpers
-- ---------------------------------------------------------------------
CREATE INDEX "students_search_idx" ON "students"
  (lower("first_name" || ' ' || "last_name"), "registration_no");
CREATE INDEX "employees_search_idx" ON "employees"
  (lower("first_name" || ' ' || "last_name"), "employee_no");
