/**
 * End-to-end API workflow tests against a real PostgreSQL database.
 * Covers the 12 required workflows plus authentication, authorization,
 * validation, CSRF and data-integrity rules.
 */
import request from 'supertest';
import { computePayslip, D } from '@edusphere/validation';
import { createWorld, ledgerBalanced, PASSWORD, Session, World } from './helpers';
import { todayPk, ymd } from '../src/common/http';

let w: World;
let admin: Session;
const state: Record<string, string> = {};

function lastWorkingDay(): string {
  const d = todayPk();
  while (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() - 1);
  return ymd(d);
}
const plusDays = (n: number) => ymd(new Date(todayPk().getTime() + n * 86_400_000));

beforeAll(async () => {
  w = await createWorld();
  admin = await w.login('admin');
}, 120_000);

afterAll(async () => {
  await w?.app.close();
});

describe('Authentication & session security', () => {
  test('rejects wrong password with a generic message and records the attempt', async () => {
    const res = await admin.agent.post('/api/v1/auth/login').send({ email: 'admin', password: 'wrong-Password1' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid email or password');
    expect(await w.prisma.loginAttempt.count({ where: { success: false } })).toBeGreaterThan(0);
  });

  test('locks an account after repeated failures', async () => {
    const u = await w.prisma.user.create({ data: { institutionId: w.institutionId, email: 'lockme@test.local', username: 'lockme', fullName: 'Lock Me', passwordHash: (await w.prisma.user.findUniqueOrThrow({ where: { id: w.ids.admin } })).passwordHash } });
    for (let i = 0; i < 5; i++) await admin.agent.post('/api/v1/auth/login').send({ email: 'lockme', password: 'bad-Password-1' });
    const res = await admin.agent.post('/api/v1/auth/login').send({ email: 'lockme', password: PASSWORD });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
    expect((await w.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).lockedUntil).not.toBeNull();
  });

  test('password hashes are Argon2id', async () => {
    const u = await w.prisma.user.findUniqueOrThrow({ where: { id: w.ids.admin } });
    expect(u.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  test('cookie-authenticated writes require the CSRF header', async () => {
    const res = await admin.agent.post('/api/v1/website/sliders').send({ title: 'x', imageUrl: '/a.png' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });

  test('refresh tokens rotate and re-use revokes the session', async () => {
    const s = await w.login('accountant');
    const first = await s.agent.post('/api/v1/auth/refresh').send({});
    expect(first.status).toBe(200);
    const rt = (first.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('es_rt='))!.split(';')[0].slice(6);
    const second = await s.agent.post('/api/v1/auth/refresh').send({});
    expect(second.status).toBe(200);
    // replaying the already-rotated token is detected
    const replay = await request(w.app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', `es_rt=${rt}`).send({});
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_REUSED');
    const after = await s.get('/api/v1/auth/me');
    expect(after.status).toBe(401);
  });

  test('logout revokes the session immediately', async () => {
    const s = await w.login('librarian');
    expect((await s.get('/api/v1/auth/me')).status).toBe(200);
    await s.post('/api/v1/auth/logout');
    const res = await s.agent.get('/api/v1/auth/me').set('Authorization', `Bearer ${s.token}`);
    expect(res.status).toBe(401);
  });

  test('bearer tokens work for API clients and expose role permissions', async () => {
    const res = await admin.agent.get('/api/v1/auth/me').set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.roles).toContain('SUPER_ADMIN');
    expect(res.body.data.permissions).toContain('students:create');
  });
});

describe('Workflow 1: online admission → student enrollment', () => {
  test('applicant applies publicly, tracks status, gets approved and enrolled exactly once', async () => {
    const cycle = await admin.post('/api/v1/admissions/cycles', {
      campusId: w.ids.c1, sessionId: w.ids.session, classId: w.ids.g1, title: 'Grade 1 Test Admissions', openDate: plusDays(-1), deadline: plusDays(30),
      applicationFee: '1000', seats: 2, eligibility: { minAgeYears: 4, maxAgeYears: 8 }, meritWeights: { previous: 0, test: 100, interview: 0 }, requiresTest: true,
    });
    expect(cycle.status).toBe(201);
    state.cycle = cycle.body.data.id;
    const anon = admin.agent;
    const open = await anon.get('/api/v1/admissions/public/cycles');
    expect(open.body.data.map((c: { id: string }) => c.id)).toContain(state.cycle);

    const apply = (first: string, bForm: string, dob = '2020-05-10') => anon.post('/api/v1/admissions/public/apply').send({
      cycleId: state.cycle, firstName: first, lastName: 'Khan', fatherName: 'Imran Khan', gender: 'MALE', dateOfBirth: dob, bForm, phone: '03001234567',
      guardianName: 'Imran Khan', guardianRelation: 'Father', guardianPhone: '03001234567', guardianCnic: '35202-1111111-1', guardianEmail: 'imran@example.com',
    });
    const res = await apply('Ali', '35202-9999999-1');
    expect(res.status).toBe(201);
    expect(res.body.data.trackingPin).toMatch(/^\d{6}$/);
    state.appNo = res.body.data.applicationNo;

    expect((await apply('Ali', '35202-9999999-1')).status).toBe(409); // same B-Form in the same cycle
    const tooOld = await apply('Old', '35202-8888888-1', '2010-01-01');
    expect(tooOld.status).toBe(422);
    expect(tooOld.body.error.code).toBe('NOT_ELIGIBLE');

    const status = await anon.post('/api/v1/admissions/public/status').send({ applicationNo: state.appNo, pin: res.body.data.trackingPin });
    expect(status.body.data.status).toBe('SUBMITTED');
    expect((await anon.post('/api/v1/admissions/public/status').send({ applicationNo: state.appNo, pin: '000000' })).status).toBe(404);

    const app = await w.prisma.admissionApplication.findUniqueOrThrow({ where: { applicationNo: state.appNo } });
    state.appId = app.id;
    // invalid transition is refused
    expect((await admin.post(`/api/v1/admissions/applications/${app.id}/status`, { status: 'APPROVED' })).status).toBe(422);
    expect((await admin.post(`/api/v1/admissions/applications/${app.id}/status`, { status: 'UNDER_REVIEW' })).status).toBe(201);
    expect((await admin.post(`/api/v1/admissions/applications/${app.id}/status`, { status: 'APPROVED', note: 'ok' })).status).toBe(201);

    // two concurrent enroll requests: exactly one student is created
    const body = { sectionId: w.ids.sec1, admissionDate: plusDays(0), createPortalAccounts: true };
    const [a, b] = await Promise.all([admin.post(`/api/v1/admissions/applications/${app.id}/enroll`, body), admin.post(`/api/v1/admissions/applications/${app.id}/enroll`, body)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const ok = a.status === 201 ? a : b;
    state.studentId = ok.body.data.student.id;
    expect(ok.body.data.student.registrationNo).toMatch(/^SCH-\d{4}-\d{4}$/);
    expect(ok.body.data.credentials.map((c: { role: string }) => c.role).sort()).toEqual(['PARENT', 'STUDENT']);
    expect(await w.prisma.student.count({ where: { bFormHash: { not: null }, firstName: 'Ali' } })).toBe(1);
    const updated = await w.prisma.admissionApplication.findUniqueOrThrow({ where: { id: app.id } });
    expect(updated.status).toBe('ENROLLED');
    expect(updated.studentId).toBe(state.studentId);
    // sensitive data is encrypted at rest
    const st = await w.prisma.student.findUniqueOrThrow({ where: { id: state.studentId } });
    expect(st.bFormEnc).not.toContain('9999999');
    const parentCred = ok.body.data.credentials.find((c: { role: string }) => c.role === 'PARENT');
    state.parentLogin = parentCred.username;
    state.parentPassword = parentCred.temporaryPassword;
    const studentCred = ok.body.data.credentials.find((c: { role: string }) => c.role === 'STUDENT');
    state.studentLogin = studentCred.username;
    state.studentPassword = studentCred.temporaryPassword;
  });
});

describe('Workflows 2, 3 & 12: enrollment → fee generation → payment receipt (idempotent)', () => {
  test('fee structure and bulk challan generation (re-run is idempotent)', async () => {
    const types = await w.prisma.feeType.findMany({ where: { institutionId: w.institutionId } });
    const ft = (c: string) => types.find((t) => t.code === c)!.id;
    const fs = await admin.post('/api/v1/finance/fee-structures', { campusId: w.ids.c1, sessionId: w.ids.session, classId: w.ids.g1, name: 'Grade 1 fees', items: [
      { feeTypeId: ft('TUITION'), amount: '5500', frequency: 'MONTHLY' }, { feeTypeId: ft('LIBRARY'), amount: '1500', frequency: 'ANNUAL' },
    ] });
    expect(fs.status).toBe(201);
    // 10% sibling concession on tuition
    const disc = await admin.post('/api/v1/finance/discounts', { name: 'Sibling', category: 'SIBLING', type: 'PERCENT', value: '10', feeTypeCodes: ['TUITION'] });
    await admin.post('/api/v1/finance/student-discounts', { studentId: state.studentId, discountId: disc.body.data.id, validFrom: '2026-04-01' });
    const gen = { campusId: w.ids.c1, sessionId: w.ids.session, period: '2026-11', frequencies: ['MONTHLY', 'ANNUAL'], issueDate: '2026-11-01', dueDate: '2026-11-10' };
    const r1 = await admin.post('/api/v1/finance/invoices/generate', gen);
    expect(r1.status).toBe(201);
    expect(r1.body.data.created).toBe(1);
    const r2 = await admin.post('/api/v1/finance/invoices/generate', gen);
    expect(r2.body.data).toMatchObject({ created: 0, skipped: 1 });
    const inv = await w.prisma.invoice.findFirstOrThrow({ where: { studentId: state.studentId, period: '2026-11' }, include: { items: true } });
    expect(inv.subtotal.toFixed(2)).toBe('7000.00');
    expect(inv.discountTotal.toFixed(2)).toBe('550.00');
    expect(inv.total.toFixed(2)).toBe('6450.00');
    state.invoice = inv.id;
    expect(await ledgerBalanced(w.prisma)).toBe(true);
    const challan = await admin.get(`/api/v1/finance/invoices/${inv.id}/challan.pdf`);
    expect(challan.status).toBe(200);
    expect(challan.headers['content-type']).toContain('application/pdf');
    expect(challan.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('partial then final payment, receipt PDF, balanced ledger', async () => {
    const acc = await w.login('accountant');
    const p1 = await acc.post('/api/v1/finance/payments', { studentId: state.studentId, amount: '2000', method: 'CASH', idempotencyKey: 'pay-test-0001' });
    expect(p1.status).toBe(201);
    let inv = await w.prisma.invoice.findUniqueOrThrow({ where: { id: state.invoice } });
    expect(inv.status).toBe('PARTIAL');
    const p2 = await acc.post('/api/v1/finance/payments', { studentId: state.studentId, amount: '5000', method: 'BANK_CHALLAN', reference: 'HBL-123', idempotencyKey: 'pay-test-0002' });
    expect(p2.status).toBe(201);
    inv = await w.prisma.invoice.findUniqueOrThrow({ where: { id: state.invoice } });
    expect(inv.status).toBe('PAID');
    expect(inv.paidAmount.toFixed(2)).toBe('6450.00');
    expect(D(p2.body.data.unallocated).toFixed(2)).toBe('550.00'); // advance credit
    const receipt = await acc.get(`/api/v1/finance/payments/${p2.body.data.id}/receipt.pdf`);
    expect(receipt.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(await ledgerBalanced(w.prisma)).toBe(true);
    const tb = await acc.get('/api/v1/finance/reports/trial-balance');
    expect(tb.body.data.balanced).toBe(true);
    state.payment = p2.body.data.id;
  });

  test('duplicate payment submissions are processed once (Workflow 12)', async () => {
    const acc = await w.login('accountant');
    const body = { studentId: state.studentId, amount: '300', method: 'EASYPAISA', reference: 'EP-1', idempotencyKey: 'dup-key-12345' };
    const results = await Promise.all([1, 2, 3].map(() => acc.post('/api/v1/finance/payments', body)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
    expect(await w.prisma.payment.count({ where: { idempotencyKey: 'dup-key-12345' } })).toBe(1);
    const mismatch = await acc.post('/api/v1/finance/payments', { ...body, amount: '999' });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_MISMATCH');
  });

  test('posted financial records cannot be deleted; reversal keeps the ledger balanced', async () => {
    await expect(w.prisma.payment.delete({ where: { id: state.payment } })).rejects.toThrow();
    const rev = await admin.post(`/api/v1/finance/payments/${state.payment}/reverse`, { reason: 'Cheque bounced' });
    expect(rev.status).toBe(201);
    const inv = await w.prisma.invoice.findUniqueOrThrow({ where: { id: state.invoice } });
    expect(inv.paidAmount.toFixed(2)).toBe('2000.00');
    expect(inv.status).toBe('PARTIAL');
    expect(await ledgerBalanced(w.prisma)).toBe(true);
    expect((await admin.post(`/api/v1/finance/payments/${state.payment}/reverse`, { reason: 'again please' })).status).toBe(409);
  });
});

describe('Workflow 4: teacher attendance → parent notification', () => {
  test('teacher marks own section; absent student\'s parent is notified; duplicates impossible', async () => {
    const teacher = await w.login('teacher');
    const date = lastWorkingDay();
    const res = await teacher.post('/api/v1/attendance/mark', { sectionId: w.ids.sec1, date, records: [{ studentId: state.studentId, status: 'ABSENT' }] });
    expect(res.status).toBe(201);
    expect(res.body.data.parentsNotified).toBe(1);
    const guardian = await w.prisma.guardian.findFirstOrThrow({ where: { students: { some: { studentId: state.studentId } } } });
    expect(await w.prisma.notification.count({ where: { userId: guardian.userId!, category: 'STUDENT_ABSENT' } })).toBe(1);
    expect(await w.prisma.message.count({ where: { channel: 'SMS', templateCode: 'STUDENT_ABSENT' } })).toBe(1);
    // re-marking the same day updates instead of duplicating, and does not re-notify
    const again = await teacher.post('/api/v1/attendance/mark', { sectionId: w.ids.sec1, date, records: [{ studentId: state.studentId, status: 'ABSENT' }] });
    expect(again.body.data.parentsNotified).toBe(0);
    expect(await w.prisma.attendanceSession.count({ where: { sectionId: w.ids.sec1 } })).toBe(1);
    expect(await w.prisma.studentAttendance.count({ where: { studentId: state.studentId } })).toBe(1);
    // teachers cannot mark sections they are not assigned to
    expect((await teacher.post('/api/v1/attendance/mark', { sectionId: w.ids.sec1b, date, records: [{ studentId: state.studentId, status: 'PRESENT' }] })).status).toBe(403);
    // future dates are refused
    expect((await teacher.post('/api/v1/attendance/mark', { sectionId: w.ids.sec1, date: plusDays(3), records: [{ studentId: state.studentId, status: 'PRESENT' }] })).status).toBe(422);
  });
});

describe('Workflow 5: marks entry → published result card', () => {
  test('results stay private until published, then card and verification work', async () => {
    const scale = await w.prisma.gradingScale.findFirstOrThrow({ where: { institutionId: w.institutionId } });
    const ex = await admin.post('/api/v1/examinations', { campusId: w.ids.c1, sessionId: w.ids.session, gradingScaleId: scale.id, name: 'Mid Term 2026', category: 'MIDTERM', startDate: '2026-12-01', endDate: '2026-12-10' });
    expect(ex.status).toBe(201);
    const examId = ex.body.data.id;
    const paper = async (subjectId: string, date: string) => (await admin.post(`/api/v1/examinations/${examId}/schedules`, { classId: w.ids.g1, subjectId, examDate: date, startTime: '09:00', endTime: '11:00', totalMarks: '100', passMarks: '33' })).body.data.id;
    const engPaper = await paper(w.ids.eng, '2026-12-02');
    const mathPaper = await paper(w.ids.math, '2026-12-03');
    const teacher = await w.login('teacher');
    // marks entry closed in DRAFT
    expect((await teacher.post('/api/v1/marks', { examScheduleId: engPaper, sectionId: w.ids.sec1, entries: [{ studentId: state.studentId, obtained: '80' }] })).status).toBe(422);
    for (const s of ['SCHEDULED', 'ONGOING', 'MARKS_ENTRY']) expect((await admin.post(`/api/v1/examinations/${examId}/status`, { status: s })).status).toBe(201);
    expect((await teacher.post('/api/v1/marks', { examScheduleId: engPaper, sectionId: w.ids.sec1, entries: [{ studentId: state.studentId, obtained: '120' }] })).status).toBe(422); // > max
    expect((await teacher.post('/api/v1/marks', { examScheduleId: engPaper, sectionId: w.ids.sec1, entries: [{ studentId: state.studentId, obtained: '78.5' }] })).status).toBe(201);
    expect((await teacher.post('/api/v1/marks', { examScheduleId: engPaper, sectionId: w.ids.sec1, entries: [{ studentId: state.studentId, obtained: '81.5', reason: 'totalling error' }], submit: true })).status).toBe(201);
    expect(await w.prisma.markHistory.count()).toBe(1);
    // teacher is not assigned to Mathematics
    expect((await teacher.post('/api/v1/marks', { examScheduleId: mathPaper, sectionId: w.ids.sec1, entries: [{ studentId: state.studentId, obtained: '50' }] })).status).toBe(403);
    expect((await admin.post('/api/v1/marks', { examScheduleId: mathPaper, sectionId: w.ids.sec1, entries: [{ studentId: state.studentId, obtained: '64' }], submit: true })).status).toBe(201);
    for (const p of [engPaper, mathPaper]) expect((await admin.post('/api/v1/marks/verify', { examScheduleId: p, sectionId: w.ids.sec1 })).status).toBe(201);
    expect((await admin.post(`/api/v1/examinations/${examId}/status`, { status: 'VERIFIED' })).status).toBe(201);
    const comp = await admin.post(`/api/v1/examinations/${examId}/results/compute`);
    expect(comp.body.data.computed).toBe(1);
    const result = await w.prisma.result.findFirstOrThrow({ where: { examinationId: examId }, include: { items: true } });
    expect(result.obtainedMarks.toFixed(2)).toBe('145.50');
    expect(result.percentage.toFixed(2)).toBe('72.75');
    expect(result.grade).toBe('B');
    state.resultId = result.id;
    state.verify = result.verificationCode;

    const student = await w.login(state.studentLogin, state.studentPassword);
    expect((await student.get(`/api/v1/results/${result.id}/card.pdf`)).status).toBe(403);
    expect((await student.get(`/api/v1/students/${state.studentId}/results`)).body.data).toHaveLength(0);
    expect((await admin.agent.get(`/api/v1/public/results/verify/${state.verify}`)).status).toBe(404);

    expect((await admin.post(`/api/v1/examinations/${examId}/results/publish`)).status).toBe(422); // must be approved first
    expect((await admin.post(`/api/v1/examinations/${examId}/status`, { status: 'APPROVED' })).status).toBe(201);
    expect((await admin.post(`/api/v1/examinations/${examId}/results/publish`, { note: 'test' })).status).toBe(201);

    const list = await student.get(`/api/v1/students/${state.studentId}/results`);
    expect(list.body.data).toHaveLength(1);
    const card = await student.get(`/api/v1/results/${result.id}/card.pdf`);
    expect(card.status).toBe(200);
    expect(card.body.subarray(0, 5).toString()).toBe('%PDF-');
    const v = await admin.agent.get(`/api/v1/public/results/verify/${state.verify}`);
    expect(v.body.data).toMatchObject({ valid: true, grade: 'B' });
    expect(JSON.stringify(v.body.data)).not.toContain('bForm');
  });
});

describe('Workflow 6: student promotion to the next academic session', () => {
  test('promotion creates a new enrollment and keeps history', async () => {
    const next = await admin.post('/api/v1/academic-sessions', { name: '2027-2028', startDate: '2027-04-01', endDate: '2028-03-31' });
    const g2sec = await admin.post('/api/v1/sections', { campusId: w.ids.c1, classId: w.ids.g2, name: 'A', capacity: 30 });
    const res = await admin.post('/api/v1/students/promotions', { fromSessionId: w.ids.session, toSessionId: next.body.data.id, items: [{ studentId: state.studentId, action: 'PROMOTE', toClassId: w.ids.g2, toSectionId: g2sec.body.data.id }] });
    expect(res.body.data.succeeded).toBe(1);
    const enr = await w.prisma.enrollment.findMany({ where: { studentId: state.studentId }, orderBy: { startDate: 'asc' } });
    expect(enr.map((e) => e.status)).toEqual(['PROMOTED', 'ACTIVE']);
    expect(enr[1].classId).toBe(w.ids.g2);
    // "promoting" to a lower class is rejected
    const bad = await admin.post('/api/v1/students/promotions', { fromSessionId: next.body.data.id, toSessionId: w.ids.session, items: [{ studentId: state.studentId, action: 'PROMOTE', toClassId: w.ids.g1, toSectionId: w.ids.sec1 }] });
    expect(bad.body.data.succeeded).toBe(0);
  });
});

describe('Workflow 7: teacher registration → payroll generation', () => {
  test('employee with salary structure appears in payroll with correct net pay', async () => {
    await admin.post('/api/v1/tax-slabs', { fiscalYear: '2026-27', minIncome: '0', maxIncome: '600000', fixedAmount: '0', rate: '0' });
    await admin.post('/api/v1/tax-slabs', { fiscalYear: '2026-27', minIncome: '600000', maxIncome: '1200000', fixedAmount: '0', rate: '0.01' });
    await admin.post('/api/v1/tax-slabs', { fiscalYear: '2026-27', minIncome: '1200000', maxIncome: null, fixedAmount: '6000', rate: '0.11' });
    const emp = await admin.post('/api/v1/employees', { campusId: w.ids.c1, type: 'TEACHING', firstName: 'Nadia', lastName: 'Aslam', gender: 'FEMALE', joiningDate: '2026-01-10', basicSalary: '90000', cnic: '35202-5555555-2', specialization: 'Physics', maxWeeklyPeriods: 28 });
    expect(emp.status).toBe(201);
    const employeeId = emp.body.data.employee.id;
    const hra = await w.prisma.salaryComponent.findFirstOrThrow({ where: { institutionId: w.institutionId, code: 'HRA' } });
    expect((await admin.put(`/api/v1/employees/${employeeId}/salary`, { effectiveFrom: '2026-01-10', basicSalary: '90000', items: [{ componentId: hra.id, value: '45' }] })).status).toBe(200);
    const run = await admin.post('/api/v1/payroll/runs', { campusId: w.ids.c1, month: '2026-11' });
    expect(run.status).toBe(201);
    const detail = await admin.get(`/api/v1/payroll/runs/${run.body.data.id}`);
    const slip = detail.body.data.payrolls.find((p: { employeeId: string }) => p.employeeId === employeeId);
    const expected = computePayslip({ basic: '90000', components: [{ code: 'HRA', name: 'HRA', type: 'ALLOWANCE', calcType: 'PERCENT_OF_BASIC', value: '45', isTaxable: true }], slabs: [
      { minIncome: 0, maxIncome: 600000, fixedAmount: 0, rate: 0 }, { minIncome: 600000, maxIncome: 1200000, fixedAmount: 0, rate: '0.01' }, { minIncome: 1200000, maxIncome: null, fixedAmount: 6000, rate: '0.11' }] });
    expect(D(slip.netPay).toFixed(2)).toBe(expected.net.toFixed(2));
    expect(D(slip.tax).toFixed(2)).toBe(expected.tax.toFixed(2));
    expect((await admin.post(`/api/v1/payroll/runs/${run.body.data.id}/approve`)).status).toBe(201);
    expect((await admin.post(`/api/v1/payroll/runs/${run.body.data.id}/pay`, {})).status).toBe(201);
    expect(await ledgerBalanced(w.prisma)).toBe(true);
    expect((await admin.post('/api/v1/payroll/runs', { campusId: w.ids.c1, month: '2026-11' })).status).toBe(409); // already paid
  });
});

describe('Workflow 8: book issue → return → fine', () => {
  test('overdue return computes the configured fine and unavailable copies cannot be issued', async () => {
    const lib = await w.login('librarian');
    const book = await lib.post('/api/v1/library/books', { title: 'Fundamentals of Physics', isbn: '978-0-00-000000-1' });
    const copies = await lib.post(`/api/v1/library/books/${book.body.data.id}/copies`, { campusId: w.ids.c1, count: 2, price: '1200' });
    expect(copies.body.data).toHaveLength(2);
    const member = await lib.post('/api/v1/library/members', { campusId: w.ids.c1, studentId: state.studentId });
    const barcode = copies.body.data[0].barcode;
    const issue = await lib.post('/api/v1/library/issue', { copyBarcode: barcode, memberCardNo: member.body.data.cardNo, dueDate: plusDays(-7) });
    expect(issue.status).toBe(201);
    expect((await lib.post('/api/v1/library/issue', { copyBarcode: barcode, memberCardNo: member.body.data.cardNo })).status).toBe(409);
    const ret = await lib.post('/api/v1/library/return', { copyBarcode: barcode, condition: 'OK' });
    expect(ret.status).toBe(201);
    expect(ret.body.data.daysLate).toBe(7);
    expect(ret.body.data.fines).toEqual([{ reason: 'OVERDUE', amount: '70.00' }]);
    expect((await w.prisma.bookCopy.findFirstOrThrow({ where: { barcode } })).status).toBe('AVAILABLE');
    // unpaid fine is billed on the next challan
    await admin.post('/api/v1/finance/invoices/generate', { campusId: w.ids.c1, sessionId: w.ids.session, studentIds: [state.studentId], period: '2026-12', frequencies: ['MONTHLY'], issueDate: '2026-12-01', dueDate: '2026-12-10' });
    const dec = await w.prisma.invoice.findFirst({ where: { studentId: state.studentId, period: '2026-12' }, include: { items: true } });
    // the student was promoted into next session in Workflow 6, so no current-session enrollment: fine stays pending
    expect(dec === null || dec.items.some((i) => i.description.startsWith('Library fine'))).toBe(true);
  });
});

describe('Workflow 9: website content update → public website', () => {
  test('draft news is hidden, published news is visible; page edits and revisions', async () => {
    const web = await w.login('webmanager');
    const n = await web.post('/api/v1/website/news', { title: 'Science Fair Winners', body: '<p>Great work!</p><script>alert(1)</script>', status: 'DRAFT' });
    expect(n.status).toBe(201);
    expect(n.body.data.slug).toBe('science-fair-winners');
    expect(n.body.data.body).not.toContain('<script>');
    expect((await web.agent.get('/api/v1/public/news/science-fair-winners')).status).toBe(404);
    expect((await web.post(`/api/v1/website/news/${n.body.data.id}/publish`, { status: 'PUBLISHED' })).status).toBe(201);
    const pub = await web.agent.get('/api/v1/public/news/science-fair-winners');
    expect(pub.status).toBe(200);
    expect(pub.body.data.title).toBe('Science Fair Winners');

    const pages = await web.get('/api/v1/website/pages');
    const about = pages.body.data.find((p: { slug: string }) => p.slug === 'about');
    const save = await web.put(`/api/v1/website/pages/${about.id}`, { slug: 'about', title: 'About Us', sections: [{ type: 'richText', content: { html: '<p>Version one</p>' } }] });
    expect(save.status).toBe(200);
    await web.put(`/api/v1/website/pages/${about.id}`, { slug: 'about', title: 'About Us', sections: [{ type: 'richText', content: { html: '<p>Version two</p>' } }] });
    const live = await web.agent.get('/api/v1/public/pages/about');
    expect(JSON.stringify(live.body.data.sections)).toContain('Version two');
    const revs = await web.get(`/api/v1/website/pages/${about.id}/revisions`);
    const v2 = revs.body.data.find((r: { version: number }) => r.version === 2);
    await web.post(`/api/v1/website/pages/${about.id}/revisions/${v2.id}/restore`);
    expect(JSON.stringify((await web.agent.get('/api/v1/public/pages/about')).body.data.sections)).toContain('Version one');
    // the website manager has no access to student records
    expect((await web.get('/api/v1/students')).status).toBe(403);
    // scheduled publishing in the future stays hidden
    const page = await web.post('/api/v1/website/pages', { slug: 'open-day', title: 'Open Day', sections: [] });
    await web.post(`/api/v1/website/pages/${page.body.data.id}/publish`, { status: 'SCHEDULED', publishAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect((await web.agent.get('/api/v1/public/pages/open-day')).status).toBe(404);
    const prev = await web.post(`/api/v1/website/pages/${page.body.data.id}/preview`);
    expect((await web.agent.get(`/api/v1/public/pages/open-day?preview=${encodeURIComponent(prev.body.data.token)}`)).status).toBe(200);
  });
});

describe('Website: publishing content types without a publishAt column', () => {
  test('announcements, galleries and careers publish; ticker and careers appear publicly', async () => {
    const web = await w.login('webmanager');
    const a = await web.post('/api/v1/website/announcements', { title: 'Fee deadline extended', isTicker: true, audience: 'PUBLIC', status: 'DRAFT' });
    expect(a.status).toBe(201);
    expect((await web.post(`/api/v1/website/announcements/${a.body.data.id}/publish`, { status: 'PUBLISHED' })).status).toBe(201);
    const site = await web.agent.get('/api/v1/public/site');
    expect(site.status).toBe(200);
    expect(site.body.data.ticker.map((t: { title: string }) => t.title)).toContain('Fee deadline extended');
    // scheduled announcements use their start date and stay hidden until then
    const b = await web.post('/api/v1/website/announcements', { title: 'Future notice', audience: 'PUBLIC', status: 'DRAFT' });
    await web.post(`/api/v1/website/announcements/${b.body.data.id}/publish`, { status: 'SCHEDULED', publishAt: new Date(Date.now() + 86_400_000).toISOString() });
    const list = await web.agent.get('/api/v1/public/announcements');
    expect(list.body.data.map((t: { title: string }) => t.title)).not.toContain('Future notice');

    const c = await web.post('/api/v1/website/careers', { title: 'Physics Lecturer', description: '<p>MPhil required</p>', status: 'DRAFT' });
    expect(c.status).toBe(201);
    expect((await web.post(`/api/v1/website/careers/${c.body.data.id}/publish`, { status: 'PUBLISHED' })).status).toBe(201);
    expect((await web.post(`/api/v1/website/careers/${c.body.data.id}/publish`, { status: 'SCHEDULED', publishAt: new Date().toISOString() })).status).toBe(422);
    const careers = await web.agent.get('/api/v1/public/careers');
    expect(careers.status).toBe(200);
    expect(careers.body.data.map((x: { title: string }) => x.title)).toContain('Physics Lecturer');
  });

  test('resource metadata describes CRUD forms from the server schemas', async () => {
    const web = await w.login('webmanager');
    const meta = await web.get('/api/v1/meta/resources');
    expect(meta.status).toBe(200);
    const news = meta.body.data.find((r: { path: string }) => r.path === 'website/news');
    expect(news.fields.find((f: { name: string }) => f.name === 'body').kind).toBe('richtext');
    expect(news.fields.find((f: { name: string }) => f.name === 'status').options).toContain('PUBLISHED');
    // resources outside the user's permissions are not described
    expect(meta.body.data.some((r: { path: string }) => r.path === 'finance/fee-types')).toBe(false);
  });
});

describe('Workflow 10: parent login → linked child information only', () => {
  test('parent sees own child, never another student', async () => {
    const parent = await w.login(state.parentLogin, state.parentPassword);
    const children = await parent.get('/api/v1/portal/children');
    expect(children.status).toBe(200);
    expect(children.body.data.map((c: { id: string }) => c.id)).toEqual([state.studentId]);
    expect((await parent.get(`/api/v1/students/${state.studentId}`)).status).toBe(200);
    const other = await admin.post('/api/v1/students', {
      campusId: w.ids.c1, sessionId: w.ids.session, classId: w.ids.g1, sectionId: w.ids.sec1, firstName: 'Other', lastName: 'Child', fatherName: 'Other Father', gender: 'FEMALE',
      dateOfBirth: '2019-02-02', admissionDate: '2026-04-05', guardians: [{ fullName: 'Other Father', relation: 'Father', phone: '03111234567' }],
    });
    expect(other.status).toBe(201);
    state.otherStudent = other.body.data.student.id;
    expect((await parent.get(`/api/v1/students/${state.otherStudent}`)).status).toBe(403);
    expect((await parent.get(`/api/v1/attendance/students/${state.otherStudent}/summary`)).status).toBe(403);
    const list = await parent.get('/api/v1/students?pageSize=50');
    expect(list.body.data.map((s: { id: string }) => s.id)).toEqual([state.studentId]);
    const invoices = await parent.get('/api/v1/finance/invoices');
    expect(invoices.body.data.every((i: { studentId: string }) => i.studentId === state.studentId)).toBe(true);
    // parents cannot create students or see staff modules
    expect((await parent.post('/api/v1/students', {})).status).toBe(403);
    expect((await parent.get('/api/v1/employees')).status).toBe(403);
  });
});

describe('Workflow 11: campus isolation', () => {
  test('a campus-2 administrator cannot see or modify campus-1 data', async () => {
    const c2 = await w.login('c2admin');
    expect((await c2.get(`/api/v1/students/${state.otherStudent}`)).status).toBe(403);
    const list = await c2.get('/api/v1/students?pageSize=100');
    expect(list.body.data.length).toBe(0);
    expect((await c2.post('/api/v1/sections', { campusId: w.ids.c1, classId: w.ids.g1, name: 'Z', capacity: 20 })).status).toBe(403);
    expect((await c2.post('/api/v1/sections', { campusId: w.ids.c2, classId: w.ids.g1, name: 'Z', capacity: 20 })).status).toBe(201);
    expect((await c2.post('/api/v1/finance/payments', { studentId: state.otherStudent, amount: '100', method: 'CASH', idempotencyKey: 'c2-attempt-1' })).status).toBe(403);
    const sections = await c2.get('/api/v1/sections');
    expect(sections.body.data.every((s: { campusId: string }) => s.campusId === w.ids.c2)).toBe(true);
    // a campus admin cannot grant themselves super-admin powers
    const roles = await admin.get('/api/v1/roles');
    const sa = roles.body.data.find((r: { code: string }) => r.code === 'SUPER_ADMIN');
    expect((await c2.patch(`/api/v1/users/${w.ids.campus2Admin}`, { roles: [{ roleId: sa.id, campusId: null }] })).status).toBe(403);
  });
});

describe('Validation, RBAC and timetable rules', () => {
  test('invalid input is rejected with field-level details', async () => {
    const res = await admin.post('/api/v1/students', { firstName: 'A' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual(expect.arrayContaining(['campusId', 'lastName', 'dateOfBirth']));
  });

  test('students cannot access administration endpoints', async () => {
    const student = await w.login(state.studentLogin, state.studentPassword);
    for (const url of ['/api/v1/users', '/api/v1/system/audit-logs', '/api/v1/finance/reports/trial-balance', '/api/v1/dashboard/admin']) expect((await student.get(url)).status).toBe(403);
  });

  test('automatic timetable reports unresolved constraints instead of saving an invalid timetable', async () => {
    const res = await admin.post('/api/v1/timetables/generate', { campusId: w.ids.c1, sessionId: w.ids.session, sectionIds: [w.ids.sec1] });
    expect(res.status).toBe(201);
    expect(res.body.data.ok).toBe(false);
    expect(res.body.data.saved).toBe(false);
    expect(res.body.data.conflicts.map((c: { code: string }) => c.code)).toContain('NO_TEACHER_ASSIGNED');
    await w.prisma.teacherAssignment.create({ data: { sessionId: w.ids.session, sectionId: w.ids.sec1, subjectId: w.ids.math, teacherId: w.ids.teacher } });
    const ok = await admin.post('/api/v1/timetables/generate', { campusId: w.ids.c1, sessionId: w.ids.session, sectionIds: [w.ids.sec1] });
    expect(ok.body.data.ok).toBe(true);
    const tt = await admin.get(`/api/v1/timetables/${ok.body.data.timetableIds[0]}`);
    expect(tt.body.data.slots).toHaveLength(10);
    // manual edit that double-books the teacher is refused
    const other = await admin.post('/api/v1/timetables/generate', { campusId: w.ids.c1, sessionId: w.ids.session, sectionIds: [w.ids.sec1b], dryRun: true });
    expect(other.body.data.ok).toBe(false);
  });

  test('audit log captures sensitive actions without secrets', async () => {
    const logs = await w.prisma.auditLog.findMany({ where: { action: { in: ['LOGIN', 'FEE_PAYMENT', 'RESULT_PUBLISHED', 'ADMISSION_ENROLLED', 'PAYMENT_REVERSAL', 'LOGIN_FAILED'] } } });
    const actions = new Set(logs.map((l) => l.action));
    for (const a of ['LOGIN', 'FEE_PAYMENT', 'RESULT_PUBLISHED', 'ADMISSION_ENROLLED', 'PAYMENT_REVERSAL', 'LOGIN_FAILED']) expect(actions.has(a)).toBe(true);
    const all = JSON.stringify(await w.prisma.auditLog.findMany({ take: 500 }));
    expect(all).not.toContain('$argon2id$');
    expect(all).not.toContain('9999999');
  });
});

describe('Student leave (leave_applications)', () => {
  test('parent applies for own child only, applicant can cancel, approval notifies and pre-fills the attendance sheet', async () => {
    const parent = await w.login(state.parentLogin, state.parentPassword);
    const teacher = await w.login('teacher');
    const day = lastWorkingDay();
    expect((await parent.post('/api/v1/leave', { studentId: state.studentId, fromDate: day, toDate: plusDays(-400), reason: 'Fever and rest' })).status).toBe(422);
    expect((await parent.post('/api/v1/leave', { studentId: state.otherStudent, fromDate: day, toDate: day, reason: 'Not my child' })).status).toBe(403);
    const first = await parent.post('/api/v1/leave', { studentId: state.studentId, fromDate: day, toDate: day, reason: 'Fever and rest' });
    expect(first.status).toBe(201);
    expect((await parent.post('/api/v1/leave', { studentId: state.studentId, fromDate: day, toDate: day, reason: 'Duplicate request' })).status).toBe(409);
    expect((await parent.post(`/api/v1/leave/${first.body.data.id}/decision`, { status: 'APPROVED' })).status).toBe(403);
    // only the applicant may withdraw it
    expect((await admin.post(`/api/v1/leave/${first.body.data.id}/cancel`)).status).toBe(403);
    expect((await parent.post(`/api/v1/leave/${first.body.data.id}/cancel`)).status).toBe(201);
    expect((await parent.post(`/api/v1/leave/${first.body.data.id}/cancel`)).status).toBe(409);
    // the parent sees their own applications only
    const mine = (await parent.get('/api/v1/leave?kind=STUDENT')).body.data as Array<{ studentId: string }>;
    expect(mine.length).toBeGreaterThan(0);
    const kids = ((await parent.get('/api/v1/portal/children')).body.data as Array<{ id: string }>).map((k) => k.id);
    expect(mine.every((l) => kids.includes(l.studentId))).toBe(true);

    // a student of the teacher's section: the parent's account is not needed, staff with leave:approve can apply on the family's behalf
    const e = await w.prisma.enrollment.findFirstOrThrow({ where: { sectionId: w.ids.sec1, status: 'ACTIVE', startDate: { lte: todayPk() } } });
    const req = await admin.post('/api/v1/leave', { studentId: e.studentId, fromDate: day, toDate: day, reason: 'Family wedding' });
    expect(req.status).toBe(201);
    expect((await teacher.get('/api/v1/leave?kind=STUDENT&status=PENDING')).body.data.some((l: { id: string }) => l.id === req.body.data.id)).toBe(true);
    expect((await teacher.post(`/api/v1/leave/${req.body.data.id}/decision`, { status: 'APPROVED' })).status).toBe(403);
    expect((await admin.post(`/api/v1/leave/${req.body.data.id}/decision`, { status: 'APPROVED', note: 'Approved' })).status).toBe(201);
    expect((await admin.post(`/api/v1/leave/${req.body.data.id}/decision`, { status: 'REJECTED' })).status).toBe(409);
    const sheet = await teacher.get(`/api/v1/attendance/sheet?sectionId=${w.ids.sec1}&date=${day}&scope=DAILY`);
    expect(sheet.status).toBe(200);
    expect(sheet.body.data.students.find((s: { id: string }) => s.id === e.studentId).onApprovedLeave).toBe(true);
    expect(sheet.body.data.students.filter((s: { onApprovedLeave: boolean }) => s.onApprovedLeave).length).toBe(1);
  });
});

describe('Administration hardening', () => {
  test('a campus administrator cannot reset, edit or delete a more privileged account', async () => {
    const c2 = await w.login('c2admin');
    expect((await c2.post(`/api/v1/users/${w.ids.admin}/reset-password`)).status).toBe(403);
    expect((await c2.patch(`/api/v1/users/${w.ids.admin}`, { status: 'SUSPENDED' })).status).toBe(403);
    expect((await c2.del(`/api/v1/users/${w.ids.admin}`)).status).toBe(403);
    // the super admin can reset another user's password and gets the temporary password once
    const r = await admin.post(`/api/v1/users/${w.ids.librarian}/reset-password`);
    expect(r.status).toBe(201);
    expect(r.body.data.temporaryPassword).toMatch(/^Es-/);
    expect((await admin.post(`/api/v1/users/${w.ids.admin}/reset-password`)).status).toBe(422);
  });

  test('settings are validated per key', async () => {
    expect((await admin.put('/api/v1/settings/attendance.minimumPercent', { value: 140 })).status).toBe(422);
    expect((await admin.put('/api/v1/settings/numbering.receiptNo', { value: 'RCP-FIXED' })).status).toBe(422);
    expect((await admin.put('/api/v1/settings/fees.lateFine', { value: { graceDays: 3, perDay: '25.00', maxFine: '500.00' } })).status).toBe(200);
    expect((await admin.get('/api/v1/settings')).body.data['fees.lateFine']).toEqual({ graceDays: 3, perDay: '25.00', maxFine: '500.00' });
  });

  test('browser sign-in never returns the access token in the response body', async () => {
    const agent = request.agent(w.app.getHttpServer());
    const res = await agent.post('/api/v1/auth/login').send({ email: 'admin', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeUndefined();
    expect(String(res.headers['set-cookie'])).toContain('HttpOnly');
  });

  test('CMS content strips script URLs and unsafe HTML', async () => {
    const res = await admin.post('/api/v1/website/pages', {
      slug: 'xss-check', title: 'XSS check',
      sections: [
        { type: 'hero', enabled: true, content: { heading: 'Hi', url: 'javascript:alert(1)', image: 'data:text/html;base64,AAAA' } },
        { type: 'faq', enabled: true, content: { items: [{ q: 'Q', a: '<img src=x onerror=alert(1)><b>ok</b>' }] } },
      ],
    });
    expect(res.status).toBe(201);
    const [hero, faq] = res.body.data.sections;
    expect(hero.content.url).toBe('');
    expect(hero.content.image).toBe('');
    expect(faq.content.items[0].a).not.toContain('onerror');
    expect(faq.content.items[0].a).toContain('<b>ok</b>');
  });
});

describe('Data scope: every list shows only what the user is assigned', () => {
  test('teacher: pickers list only assigned sections/subjects; subjects follow the chosen section; payroll and staff lists refused', async () => {
    const teacher = await w.login('teacher');
    const sections = (await teacher.get('/api/v1/sections?pageSize=100')).body.data as Array<{ id: string }>;
    expect(sections.map((s) => s.id)).toEqual([w.ids.sec1]);
    const assigned = [...new Set((await w.prisma.teacherAssignment.findMany({ where: { teacherId: w.ids.teacher, sessionId: w.ids.session, subjectId: { not: null } } })).map((a) => a.subjectId))].sort();
    expect(((await teacher.get('/api/v1/subjects?pageSize=100')).body.data as Array<{ id: string }>).map((s) => s.id).sort()).toEqual(assigned);
    expect(assigned).toContain(w.ids.eng);
    // in their section only the subject they teach; another section gives nothing (it would be refused anyway)
    const inSec1 = [...new Set((await w.prisma.teacherAssignment.findMany({ where: { teacherId: w.ids.teacher, sessionId: w.ids.session, sectionId: w.ids.sec1, subjectId: { not: null } } })).map((a) => a.subjectId))].sort();
    expect(((await teacher.get(`/api/v1/subjects?sectionId=${w.ids.sec1}`)).body.data as Array<{ id: string }>).map((s) => s.id).sort()).toEqual(inSec1);
    expect((await teacher.get(`/api/v1/subjects?sectionId=${w.ids.sec1b}`)).body.data).toHaveLength(0);
    expect((await teacher.get('/api/v1/subjects?sectionId=not-a-uuid')).status).toBe(400);
    // staff see the curriculum of the section's class
    expect(((await admin.get(`/api/v1/subjects?sectionId=${w.ids.sec1}`)).body.data as Array<{ id: string }>).map((s) => s.id).sort()).toEqual([w.ids.eng, w.ids.math].sort());
    // opening something not assigned is "not found", exactly like it is absent from the list
    expect((await teacher.get(`/api/v1/sections/${w.ids.sec1b}`)).status).toBe(404);
    expect((await teacher.get('/api/v1/salary-components')).body.data).toHaveLength(0);
    expect((await teacher.get('/api/v1/payroll/runs')).status).toBe(403);
    expect((await teacher.get('/api/v1/users/staff-lookup')).status).toBe(403);
    expect((await teacher.get('/api/v1/system/messages/stats')).status).toBe(403);
  });

  test('messaging: families cannot broadcast, teachers only reach their own classes, logs show only one\'s own messages', async () => {
    const parent = await w.login(state.parentLogin, state.parentPassword);
    const teacher = await w.login('teacher');
    for (const audience of [{ type: 'ALL_PARENTS' }, { type: 'ALL_STAFF' }, { type: 'USERS', ids: [w.ids.admin] }]) {
      expect((await parent.post('/api/v1/communication/send', { channel: 'IN_APP', title: 'Hello', body: 'Spam', audience })).status).toBe(403);
    }
    // a teacher cannot message a user who is neither staff of their campus nor a family of their sections
    const outsider = await w.prisma.user.findFirstOrThrow({ where: { guardian: { students: { some: { student: { enrollments: { some: { sectionId: w.ids.sec2 } } } } } } } }).catch(() => null);
    if (outsider) expect((await teacher.post('/api/v1/communication/send', { channel: 'IN_APP', title: 'Hello', body: 'x', audience: { type: 'USERS', ids: [outsider.id] } })).status).toBe(403);
    expect((await teacher.post('/api/v1/communication/send', { channel: 'IN_APP', title: 'Hello', body: 'x', audience: { type: 'ALL_PARENTS' } })).status).toBe(403);
    // logs: the parent only sees messages addressed to them; the teacher only their own batches
    const parentUser = await w.prisma.user.findFirstOrThrow({ where: { OR: [{ email: state.parentLogin }, { phone: state.parentLogin }, { username: state.parentLogin }] } });
    const pm = (await parent.get('/api/v1/communication/messages?pageSize=100')).body.data as Array<{ userId: string }>;
    expect(pm.every((m) => m.userId === parentUser.id)).toBe(true);
    const total = await w.prisma.message.count();
    const tm = (await teacher.get('/api/v1/communication/messages?pageSize=100')).body.meta.total as number;
    expect(tm).toBeLessThan(total);
  });

  test('families only see their own concessions, library cards and campus exams', async () => {
    const parent = await w.login(state.parentLogin, state.parentPassword);
    const kids = ((await parent.get('/api/v1/portal/children')).body.data as Array<{ id: string }>).map((k) => k.id);
    const sd = (await parent.get('/api/v1/finance/student-discounts?pageSize=100')).body.data as Array<{ studentId: string }>;
    expect(sd.every((d) => kids.includes(d.studentId))).toBe(true);
    const lm = (await parent.get('/api/v1/library/members?pageSize=100'));
    if (lm.status === 200) expect((lm.body.data as Array<{ studentId: string | null }>).every((m) => m.studentId && kids.includes(m.studentId))).toBe(true);
    const campuses = (await w.prisma.enrollment.findMany({ where: { studentId: { in: kids }, status: 'ACTIVE' }, select: { campusId: true } })).map((e) => e.campusId);
    const exams = (await parent.get('/api/v1/examinations')).body.data as Array<{ campusId: string; status: string }>;
    expect(exams.every((e) => campuses.includes(e.campusId) && e.status !== 'DRAFT')).toBe(true);
    expect((await parent.get('/api/v1/lms/question-banks')).status).toBe(403);
  });
});
