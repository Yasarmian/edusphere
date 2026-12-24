/* eslint-disable no-console */
import { INestApplicationContext } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AttendanceStatus } from '@prisma/client';
import { workingDays } from '@edusphere/validation';
import { AccessContext, AccessService } from '../common/access.service';
import { CryptoService } from '../common/crypto.service';
import { StudentsService } from '../modules/students/students.service';
import { FeesService } from '../modules/finance/fees.service';
import { ACC } from '../modules/finance/ledger.service';
import { HrService } from '../modules/hr/hr.module';
import { ExamsService } from '../modules/exams/exams.service';
import { AdmissionsService } from '../modules/admissions/admissions.module';
import { LibraryService, HostelTransportService, InventoryService } from '../modules/operations/operations.module';
import { TimetableService } from '../modules/timetable/timetable.module';
import { hashPassword } from '../modules/auth/auth.service';
import { CITIES, AREAS, FATHER, FEMALE, LAST, MALE, MOTHER } from './names';

// deterministic PRNG so every run produces the same demo data
let seedState = 20261220;
const rand = () => { seedState ^= seedState << 13; seedState ^= seedState >>> 17; seedState ^= seedState << 5; return (seedState >>> 0) / 4294967296; };
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (dt: Date) => dt.toISOString().slice(0, 10);
const digits = (n: number) => Array.from({ length: n }, () => int(0, 9)).join('');
const phone = () => `03${pick(['00', '01', '03', '05', '11', '21', '33', '45'])}${digits(7)}`;
const cnic = () => `35${digits(3)}-${digits(7)}-${int(1, 9)}`;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
function normal(mean: number, sd: number) { const u = 1 - rand(); const v = rand(); return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

/**
 * Password for the demo sign-in accounts. A hosted test site has no local DEV_CREDENTIALS.md to
 * read, so DEMO_PASSWORD (set only in the hosting dashboard, never committed) can give every demo
 * login one known password. Without it each account gets its own random password.
 */
export function demoPassword() {
  const p = process.env.DEMO_PASSWORD;
  if (!p) return strongPassword();
  if (p.length < 10 || !/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/\d/.test(p)) {
    throw new Error('DEMO_PASSWORD must be at least 10 characters with upper-case, lower-case letters and a digit');
  }
  return p;
}

export function strongPassword() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '@#%+=!'];
  const bytes = require('node:crypto').randomBytes(16) as Buffer;
  let out = '';
  for (let i = 0; i < 14; i++) { const s = sets[i % sets.length]; out += s[bytes[i] % s.length]; }
  return out;
}

interface Ctx {
  prisma: PrismaClient;
  app: INestApplicationContext;
  institutionId: string;
  ctx: AccessContext;
  credentials: Array<{ role: string; login: string; password: string; note?: string }>;
}

const log = (m: string) => console.log(`  • ${m}`);

export async function seedDemo(app: INestApplicationContext, prisma: PrismaClient, institutionId: string) {
  const crypto = app.get(CryptoService);
  const access = app.get(AccessService);
  const credentials: Ctx['credentials'] = [];

  // ------------------------------------------------------------- admin user & context
  const role = async (code: string) => prisma.role.findUniqueOrThrow({ where: { institutionId_code: { institutionId, code } } });
  const makeUser = async (email: string, fullName: string, roleCode: string, campusId: string | null, username?: string) => {
    const password = demoPassword();
    const u = await prisma.user.create({ data: { institutionId, email, username, fullName, passwordHash: await hashPassword(password), emailVerifiedAt: new Date(), roles: { create: { roleId: (await role(roleCode)).id, campusId } } } });
    credentials.push({ role: roleCode, login: username ?? email, password });
    return u;
  };
  const admin = await makeUser('superadmin@edusphere.test', 'System Administrator', 'SUPER_ADMIN', null, 'superadmin');
  const ctx = (await access.buildContext(admin.id, randomUUID()))!;
  const C: Ctx = { prisma, app, institutionId, ctx, credentials };

  await prisma.institution.update({ where: { id: institutionId }, data: { name: 'Al-Noor Model School & College', shortName: 'ANMSC', email: 'info@alnoor-demo.edu.pk', phone: '042-35000000', address: '12-A Canal View Road, Lahore, Punjab', website: 'https://alnoor-demo.edu.pk' } });

  // ------------------------------------------------------------- campuses, sessions, shifts, rooms
  const c1 = await prisma.campus.create({ data: { institutionId, code: 'MAIN', name: 'Main Campus (Lahore)', nameUr: 'مین کیمپس لاہور', address: '12-A Canal View Road, Lahore', city: 'Lahore', phone: '042-35000000', email: 'main@alnoor-demo.edu.pk', latitude: '31.4697', longitude: '74.2728' } });
  const c2 = await prisma.campus.create({ data: { institutionId, code: 'FSD', name: 'Faisalabad Campus', nameUr: 'فیصل آباد کیمپس', address: 'Susan Road, Madina Town, Faisalabad', city: 'Faisalabad', phone: '041-8700000', email: 'fsd@alnoor-demo.edu.pk', latitude: '31.4180', longitude: '73.0790' } });
  const prev = await prisma.academicSession.create({ data: { institutionId, name: '2025-2026', startDate: d('2025-04-01'), endDate: d('2026-03-31') } });
  const cur = await prisma.academicSession.create({ data: { institutionId, name: '2026-2027', startDate: d('2026-04-01'), endDate: d('2027-03-31'), isCurrent: true, isAdmissionOpen: true } });
  for (const s of [prev, cur]) {
    const y = Number(s.name.slice(0, 4));
    await prisma.term.createMany({ data: [
      { sessionId: s.id, name: 'First Term', type: 'TERM', sequence: 1, startDate: d(`${y}-04-01`), endDate: d(`${y}-09-30`) },
      { sessionId: s.id, name: 'Second Term', type: 'TERM', sequence: 2, startDate: d(`${y}-10-01`), endDate: d(`${y + 1}-03-31`) },
    ] });
  }
  await prisma.holiday.createMany({ data: [
    { sessionId: cur.id, name: 'Summer Vacation', startDate: d('2026-06-01'), endDate: d('2026-08-13') },
    { sessionId: cur.id, name: 'Independence Day', startDate: d('2026-08-14'), endDate: d('2026-08-14') },
    { sessionId: cur.id, name: 'Iqbal Day', startDate: d('2026-11-09'), endDate: d('2026-11-09') },
    { sessionId: cur.id, name: 'Quaid-e-Azam Day / Winter Vacation', startDate: d('2026-12-24'), endDate: d('2027-01-01') },
    { sessionId: cur.id, name: 'Kashmir Solidarity Day', startDate: d('2027-02-05'), endDate: d('2027-02-05') },
  ] });
  const shifts: Record<string, { id: string; campusId: string }> = {};
  for (const [campus, name, start, end] of [[c1, 'Morning', '07:45', '13:45'], [c2, 'Morning', '07:45', '13:45'], [c2, 'Evening', '14:00', '19:00']] as const) {
    const sh = await prisma.shift.create({ data: { campusId: campus.id, name, startTime: start, endTime: end } });
    shifts[`${campus.code}:${name}`] = sh;
    const base = name === 'Morning' ? 8 * 60 : 14 * 60 + 15;
    const periods = Array.from({ length: 8 }, (_, i) => i + 1);
    const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    for (const p of periods) {
      const isBreak = p === 5;
      const st = base + (p - 1) * 40;
      await prisma.periodDefinition.create({ data: { shiftId: sh.id, day: null, periodNo: p, startTime: hm(st), endTime: hm(st + (isBreak ? 30 : 40)), isBreak } });
    }
    for (const p of [1, 2, 3, 4]) await prisma.periodDefinition.create({ data: { shiftId: sh.id, day: 'FRI', periodNo: p, startTime: hm(base + (p - 1) * 35), endTime: hm(base + p * 35), isBreak: false } });
  }
  const rooms: Record<string, Array<{ id: string; isLab: boolean }>> = { [c1.id]: [], [c2.id]: [] };
  for (const [campus, count] of [[c1, 22], [c2, 12]] as const) {
    for (let i = 1; i <= count; i++) rooms[campus.id].push(await prisma.classroom.create({ data: { campusId: campus.id, code: `R-${100 + i}`, name: `Room ${100 + i}`, capacity: 40 } }));
    for (const [code, name, type] of [['LAB-PHY', 'Physics Laboratory', 'PHYSICS'], ['LAB-CHEM', 'Chemistry Laboratory', 'CHEMISTRY'], ['LAB-BIO', 'Biology Laboratory', 'BIOLOGY'], ['LAB-CS', 'Computer Laboratory', 'COMPUTER']]) {
      rooms[campus.id].push(await prisma.classroom.create({ data: { campusId: campus.id, code, name, capacity: 40, isLab: true, labType: type } }));
    }
  }
  log('campuses, sessions, shifts, period timings, rooms');

  // ------------------------------------------------------------- departments, subjects, programs, classes
  const dept = async (code: string, name: string, description: string) => prisma.department.create({ data: { institutionId, code, name, description: `<p>${description}</p>` } });
  const dSci = await dept('SCI', 'Department of Sciences', 'Physics, chemistry, biology and mathematics taught through laboratory-based learning.');
  const dHum = await dept('HUM', 'Department of Humanities', 'Languages, Islamic studies, Pakistan studies and social sciences.');
  const dCS = await dept('CS', 'Department of Computer Science', 'Computing from foundations to software engineering, with modern laboratories.');
  const dCom = await dept('COM', 'Department of Commerce', 'Accounting, commerce, economics and business mathematics.');
  const dEarly = await dept('EARLY', 'Early Years & Primary', 'Activity-based learning for our youngest students.');
  await prisma.department.create({ data: { institutionId, code: 'ADMIN', name: 'Administration', isAcademic: false, showOnWebsite: false } });

  const subjectsDef: Array<[string, string, string, string, boolean]> = [
    ['ENG', 'English', 'انگریزی', dHum.id, false], ['URDU', 'Urdu', 'اردو', dHum.id, false], ['MATH', 'Mathematics', 'ریاضی', dSci.id, false], ['ISL', 'Islamiyat', 'اسلامیات', dHum.id, false],
    ['PST', 'Pakistan Studies', 'مطالعہ پاکستان', dHum.id, false], ['GSCI', 'General Science', 'جنرل سائنس', dSci.id, false], ['SST', 'Social Studies', 'معاشرتی علوم', dHum.id, false],
    ['COMP', 'Computer Science', 'کمپیوٹر سائنس', dCS.id, true], ['PHY', 'Physics', 'طبیعیات', dSci.id, true], ['CHEM', 'Chemistry', 'کیمیا', dSci.id, true], ['BIO', 'Biology', 'حیاتیات', dSci.id, true],
    ['GK', 'General Knowledge', 'معلومات عامہ', dEarly.id, false], ['ART', 'Art & Craft', 'آرٹ', dEarly.id, false], ['NAZRA', 'Nazra Quran', 'ناظرہ قرآن', dHum.id, false], ['ARB', 'Arabic', 'عربی', dHum.id, false],
    ['ECO', 'Economics', 'معاشیات', dCom.id, false], ['CIV', 'Civics', 'شہریت', dHum.id, false], ['EDU', 'Education', 'تعلیم', dHum.id, false], ['PSY', 'Psychology', 'نفسیات', dHum.id, false],
    ['ISLH', 'Islamic History', 'تاریخ اسلام', dHum.id, false], ['ACC', 'Principles of Accounting', 'اکاؤنٹنگ', dCom.id, false], ['COMM', 'Principles of Commerce', 'کامرس', dCom.id, false],
    ['BMATH', 'Business Mathematics', 'بزنس ریاضی', dCom.id, false], ['STAT', 'Statistics', 'شماریات', dSci.id, false], ['PF', 'Programming Fundamentals', 'پروگرامنگ', dCS.id, true],
    ['OOP', 'Object Oriented Programming', 'او او پی', dCS.id, true], ['DSA', 'Data Structures & Algorithms', 'ڈیٹا اسٹرکچرز', dCS.id, true], ['DB', 'Database Systems', 'ڈیٹابیس', dCS.id, true],
    ['DLD', 'Digital Logic Design', 'ڈیجیٹل لاجک', dCS.id, true], ['CALC', 'Calculus & Analytical Geometry', 'کیلکولس', dSci.id, false], ['LA', 'Linear Algebra', 'لینیئر الجبرا', dSci.id, false],
    ['COMSK', 'Communication Skills', 'ابلاغی مہارتیں', dHum.id, false], ['PE', 'Physical Education', 'جسمانی تعلیم', dEarly.id, false],
  ];
  const sub: Record<string, string> = {};
  for (const [code, name, nameUr, departmentId, hasPractical] of subjectsDef) sub[code] = (await prisma.subject.create({ data: { institutionId, code, name, nameUr, departmentId, hasPractical } })).id;

  const program = (code: string, name: string, level: Prisma.ProgramCreateInput['level'], examSystem: 'ANNUAL' | 'SEMESTER', years: string, departmentId: string, regNoFormat: string | null, description: string) =>
    prisma.program.create({ data: { institutionId, code, name, level, examSystem, durationYears: years, departmentId, regNoFormat, description: `<p>${description}</p>` } });
  const pEarly = await program('EARLY', 'Early Years (Playgroup – KG)', 'PRE_PRIMARY', 'ANNUAL', '3', dEarly.id, null, 'A caring, play-based start that builds language, numeracy and social skills.');
  const pPrimary = await program('PRIMARY', 'Primary (Grade 1 – 5)', 'PRIMARY', 'ANNUAL', '5', dEarly.id, null, 'Strong foundations in English, Urdu, mathematics and science with Nazra Quran.');
  const pMiddle = await program('MIDDLE', 'Middle (Grade 6 – 8)', 'MIDDLE', 'ANNUAL', '3', dSci.id, null, 'Subject specialists, computer literacy and project work.');
  const pMatric = await program('MATRIC', 'Matric Science (Grade 9 – 10)', 'SECONDARY', 'ANNUAL', '2', dSci.id, null, 'BISE-aligned Science group with Physics, Chemistry, Biology/Computer.');
  const pFSCM = await program('FSC-PM', 'FSc Pre-Medical', 'INTERMEDIATE', 'ANNUAL', '2', dSci.id, 'FA{YY}-FSC-{SEQ:3}', 'Biology, Chemistry and Physics for students aiming at MBBS, BDS and allied health.');
  const pFSCE = await program('FSC-PE', 'FSc Pre-Engineering', 'INTERMEDIATE', 'ANNUAL', '2', dSci.id, 'FA{YY}-FSE-{SEQ:3}', 'Mathematics, Physics and Chemistry for engineering aspirants.');
  const pICS = await program('ICS', 'ICS (Computer Science)', 'INTERMEDIATE', 'ANNUAL', '2', dCS.id, 'FA{YY}-ICS-{SEQ:3}', 'Computer Science with Mathematics and Physics or Statistics.');
  const pICOM = await program('ICOM', 'I.Com', 'INTERMEDIATE', 'ANNUAL', '2', dCom.id, 'FA{YY}-COM-{SEQ:3}', 'Accounting, commerce, economics and business mathematics.');
  const pFA = await program('FA', 'FA (Humanities)', 'INTERMEDIATE', 'ANNUAL', '2', dHum.id, 'FA{YY}-FA-{SEQ:3}', 'Flexible humanities combinations: Education, Psychology, Islamic History, Civics, Economics.');
  const pADP = await program('ADP-CS', 'ADP Computer Science', 'ADP', 'SEMESTER', '2', dCS.id, 'SP{YY}-ADP-{SEQ:3}', 'Two-year Associate Degree in Computer Science (4 semesters).');
  const pBS = await program('BSCS', 'BS Computer Science', 'BS', 'SEMESTER', '4', dCS.id, 'FA{YY}-BSCS-{SEQ:3}', 'Four-year BS in Computer Science (8 semesters) with industry projects.');
  await prisma.program.update({ where: { id: pADP.id }, data: { totalSemesters: 4 } });
  await prisma.program.update({ where: { id: pBS.id }, data: { totalSemesters: 8 } });

  type ClassDef = { code: string; name: string; seq: number; programId: string; subjects: Array<[string, number, string]> };
  const sch = (core: Array<[string, number, string]>) => core;
  const classDefs: ClassDef[] = [
    { code: 'PG', name: 'Playgroup', seq: 1, programId: pEarly.id, subjects: sch([['ENG', 6, '50'], ['URDU', 6, '50'], ['MATH', 6, '50'], ['GK', 4, '50'], ['ART', 4, '50']]) },
    { code: 'NUR', name: 'Nursery', seq: 2, programId: pEarly.id, subjects: sch([['ENG', 6, '50'], ['URDU', 6, '50'], ['MATH', 6, '50'], ['GK', 4, '50'], ['ART', 4, '50']]) },
    { code: 'KG', name: 'Kindergarten', seq: 3, programId: pEarly.id, subjects: sch([['ENG', 6, '50'], ['URDU', 6, '50'], ['MATH', 6, '50'], ['GK', 4, '50'], ['NAZRA', 3, '50']]) },
    ...[1, 2, 3, 4, 5].map((g) => ({ code: `G${g}`, name: `Grade ${g}`, seq: 3 + g, programId: pPrimary.id, subjects: sch([['ENG', 6, '100'], ['URDU', 5, '100'], ['MATH', 6, '100'], ['GSCI', 4, '100'], ['SST', 3, '50'], ['ISL', 3, '50'], ['COMP', 2, '50']]) })),
    ...[6, 7, 8].map((g) => ({ code: `G${g}`, name: `Grade ${g}`, seq: 3 + g, programId: pMiddle.id, subjects: sch([['ENG', 6, '100'], ['URDU', 5, '100'], ['MATH', 6, '100'], ['GSCI', 5, '100'], ['SST', 3, '75'], ['ISL', 3, '50'], ['COMP', 3, '75']]) })),
    ...[9, 10].map((g) => ({ code: `G${g}`, name: `Grade ${g}`, seq: 3 + g, programId: pMatric.id, subjects: sch([['ENG', 5, '75'], ['URDU', 4, '75'], ['MATH', 5, '75'], ['PHY', 5, '85'], ['CHEM', 5, '85'], ['BIO', 4, '85'], ['ISL', 2, '50'], ['PST', 2, '50']]) })),
    ...(['I', 'II'] as const).flatMap((part, i) => [
      { code: `FSCM-${part}`, name: `FSc Pre-Medical Part-${part}`, seq: 20 + i, programId: pFSCM.id, subjects: sch([['ENG', 5, '100'], ['URDU', 4, '100'], ['BIO', 6, '100'], ['CHEM', 6, '100'], ['PHY', 6, '100'], [i ? 'PST' : 'ISL', 2, '50']]) },
      { code: `FSCE-${part}`, name: `FSc Pre-Engineering Part-${part}`, seq: 22 + i, programId: pFSCE.id, subjects: sch([['ENG', 5, '100'], ['URDU', 4, '100'], ['MATH', 6, '100'], ['CHEM', 6, '100'], ['PHY', 6, '100'], [i ? 'PST' : 'ISL', 2, '50']]) },
      { code: `ICS-${part}`, name: `ICS Part-${part}`, seq: 24 + i, programId: pICS.id, subjects: sch([['ENG', 5, '100'], ['URDU', 4, '100'], ['MATH', 6, '100'], ['COMP', 6, '100'], ['PHY', 5, '100'], [i ? 'PST' : 'ISL', 2, '50']]) },
      { code: `ICOM-${part}`, name: `I.Com Part-${part}`, seq: 26 + i, programId: pICOM.id, subjects: sch([['ENG', 5, '100'], ['URDU', 4, '100'], ['ACC', 6, '100'], ['COMM', 5, '100'], ['ECO', 4, '100'], ['BMATH', 4, '100']]) },
      { code: `FA-${part}`, name: `FA Part-${part}`, seq: 28 + i, programId: pFA.id, subjects: sch([['ENG', 5, '100'], ['URDU', 4, '100'], ['EDU', 5, '100'], ['PSY', 5, '100'], ['ISLH', 4, '100'], ['CIV', 4, '100']]) },
    ]),
    { code: 'ADP-S1', name: 'ADP CS Semester 1', seq: 40, programId: pADP.id, subjects: sch([['PF', 5, '100'], ['CALC', 4, '100'], ['COMSK', 3, '100'], ['DLD', 4, '100']]) },
    { code: 'ADP-S3', name: 'ADP CS Semester 3', seq: 42, programId: pADP.id, subjects: sch([['DSA', 5, '100'], ['DB', 4, '100'], ['STAT', 3, '100'], ['LA', 3, '100']]) },
    { code: 'BSCS-S1', name: 'BSCS Semester 1', seq: 50, programId: pBS.id, subjects: sch([['PF', 5, '100'], ['CALC', 4, '100'], ['COMSK', 3, '100'], ['DLD', 4, '100'], ['ISL', 2, '100']]) },
    { code: 'BSCS-S3', name: 'BSCS Semester 3', seq: 52, programId: pBS.id, subjects: sch([['DSA', 5, '100'], ['DB', 4, '100'], ['OOP', 4, '100'], ['STAT', 3, '100'], ['LA', 3, '100']]) },
    { code: 'BSCS-S5', name: 'BSCS Semester 5', seq: 54, programId: pBS.id, subjects: sch([['DB', 4, '100'], ['DSA', 4, '100'], ['STAT', 3, '100'], ['COMSK', 3, '100']]) },
  ];
  const credit = (programId: string) => (programId === pADP.id || programId === pBS.id ? '3.0' : '0');
  const classes: Record<string, { id: string; seq: number; programId: string; def: ClassDef }> = {};
  for (const cd of classDefs) {
    const c = await prisma.class.create({ data: { institutionId, code: cd.code, name: cd.name, sequence: cd.seq, programId: cd.programId } });
    classes[cd.code] = { id: c.id, seq: cd.seq, programId: cd.programId, def: cd };
    for (const [s, periods, total] of cd.subjects) {
      const t = Number(total);
      await prisma.curriculum.create({ data: { classId: c.id, subjectId: sub[s], weeklyPeriods: periods, requiresLab: ['PHY', 'CHEM', 'BIO'].includes(s) && cd.seq >= 12, totalMarks: total, passMarks: String(Math.ceil(t * 0.33)), creditHours: credit(cd.programId), courseCode: cd.programId === pBS.id || cd.programId === pADP.id ? `CS-${100 + Object.keys(sub).indexOf(s)}` : null } });
    }
  }
  log(`${subjectsDef.length} subjects, ${classDefs.length} classes, 11 programs`);

  // ------------------------------------------------------------- sections (with student targets)
  type Sec = { id: string; campusId: string; classCode: string; name: string; target: number; prevTarget: number };
  const sections: Sec[] = [];
  const addSec = async (campus: typeof c1, classCode: string, name: string, target: number, shift = 'Morning', gender: 'COED' | 'BOYS' | 'GIRLS' = 'COED', homeRoom?: string) => {
    const s = await prisma.section.create({ data: { campusId: campus.id, classId: classes[classCode].id, name, capacity: 35, gender, shiftId: shifts[`${campus.code}:${shift}`].id, roomId: homeRoom } });
    sections.push({ id: s.id, campusId: campus.id, classCode, name, target, prevTarget: 0 });
  };
  let r1 = 0;
  for (const cc of ['PG', 'NUR', 'KG', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10']) await addSec(c1, cc, 'A', cc.startsWith('G') ? 18 : 14, 'Morning', 'COED', rooms[c1.id][r1++].id);
  await addSec(c1, 'G9', 'B', 14, 'Morning', 'GIRLS', rooms[c1.id][r1++].id);
  await addSec(c1, 'G10', 'B', 14, 'Morning', 'GIRLS', rooms[c1.id][r1++].id);
  for (const cc of ['FSCM-I', 'FSCM-II', 'FSCE-I', 'FSCE-II', 'ICS-I', 'ICS-II', 'ICOM-I', 'FA-I', 'BSCS-S1', 'BSCS-S3', 'BSCS-S5']) await addSec(c1, cc, 'A', cc.startsWith('BSCS') ? 12 : 15, 'Morning', 'COED', rooms[c1.id][r1++ % 22].id);
  let r2 = 0;
  for (const cc of ['G6', 'G7', 'G8', 'G9', 'G10']) await addSec(c2, cc, 'A', 14, 'Morning', 'COED', rooms[c2.id][r2++].id);
  for (const cc of ['ICS-I', 'ICS-II', 'FA-II', 'ICOM-II', 'ADP-S1', 'ADP-S3']) await addSec(c2, cc, 'A', 12, 'Evening', 'COED', rooms[c2.id][r2++ % 12].id);
  // students promoted from the previous session (historical enrollments)
  const prevClass: Record<string, string> = { G2: 'G1', G3: 'G2', G4: 'G3', G5: 'G4', G6: 'G5', G7: 'G6', G8: 'G7', G9: 'G8', G10: 'G9', 'FSCM-II': 'FSCM-I', 'FSCE-II': 'FSCE-I', 'ICS-II': 'ICS-I', 'BSCS-S3': 'BSCS-S1', 'BSCS-S5': 'BSCS-S3', 'ADP-S3': 'ADP-S1', 'FA-II': 'FA-I', 'ICOM-II': 'ICOM-I', NUR: 'PG', KG: 'NUR', G1: 'KG' };
  for (const s of sections) {
    const pc = prevClass[s.classCode];
    if (pc && sections.some((x) => x.campusId === s.campusId && x.classCode === pc)) s.prevTarget = Math.round(s.target * 0.6);
  }
  const total = sections.reduce((a, s) => a + s.target, 0);
  // scale to exactly 500 students
  let diff = 500 - total;
  for (let i = 0; diff !== 0; i = (i + 1) % sections.length) { sections[i].target += Math.sign(diff); diff -= Math.sign(diff); }
  log(`${sections.length} sections across 2 campuses`);

  // ------------------------------------------------------------- employees & teachers
  const hr = app.get(HrService);
  const designations: Record<string, string> = {};
  for (const n of ['Principal', 'Vice Principal', 'Director', 'Head of Department', 'Senior Teacher', 'Teacher', 'Lecturer', 'Assistant Professor', 'Accountant', 'Librarian', 'Admission Officer', 'Examination Controller', 'HR Manager', 'Transport Manager', 'Hostel Warden', 'Receptionist', 'Store Keeper', 'Web Content Manager', 'Lab Assistant', 'Office Assistant']) {
    designations[n] = (await prisma.designation.create({ data: { institutionId, name: n } })).id;
  }
  const specs: Array<[string, string[]]> = [
    ['English', ['ENG', 'COMSK']], ['Urdu', ['URDU', 'NAZRA']], ['Mathematics', ['MATH', 'BMATH', 'CALC', 'LA', 'STAT']], ['Physics', ['PHY', 'GSCI']], ['Chemistry', ['CHEM', 'GSCI']],
    ['Biology', ['BIO', 'GSCI']], ['Computer Science', ['COMP', 'PF', 'OOP', 'DSA', 'DB', 'DLD']], ['Islamic Studies', ['ISL', 'ISLH', 'NAZRA', 'ARB']], ['Social Sciences', ['SST', 'PST', 'CIV', 'EDU', 'PSY']],
    ['Commerce', ['ACC', 'COMM', 'ECO']], ['Early Childhood Education', ['ENG', 'URDU', 'MATH', 'GK', 'ART', 'PE']],
  ];
  const teacherPlan: Array<[string, number]> = [['English', 5], ['Urdu', 4], ['Mathematics', 5], ['Physics', 3], ['Chemistry', 3], ['Biology', 2], ['Computer Science', 5], ['Islamic Studies', 3], ['Social Sciences', 3], ['Commerce', 2], ['Early Childhood Education', 5]];
  type T = { teacherId: string; employeeId: string; campusId: string; spec: string; subjects: string[]; load: number; userId: string | null; name: string };
  const teachers: T[] = [];
  let tIndex = 0;
  for (const [spec, count] of teacherPlan) {
    for (let i = 0; i < count; i++) {
      const female = rand() < 0.55;
      const first = female ? pick(FEMALE) : pick(MALE);
      const last = pick(LAST);
      // the last teacher(s) of every specialisation serve the Faisalabad campus
      const campus = spec !== 'Early Childhood Education' && (i === count - 1 || (count >= 4 && i === count - 2)) ? c2 : c1;
      const { employee } = await hr.create(ctx, {
        campusId: campus.id, departmentId: ({ English: dHum.id, Urdu: dHum.id, Mathematics: dSci.id, Physics: dSci.id, Chemistry: dSci.id, Biology: dSci.id, 'Computer Science': dCS.id, 'Islamic Studies': dHum.id, 'Social Sciences': dHum.id, Commerce: dCom.id } as Record<string, string>)[spec] ?? dEarly.id,
        designationId: designations[['Physics', 'Chemistry', 'Computer Science', 'Commerce'].includes(spec) && i === 0 ? 'Lecturer' : i === 0 ? 'Senior Teacher' : 'Teacher'],
        type: 'TEACHING', employmentType: rand() < 0.8 ? 'PERMANENT' : 'CONTRACT', firstName: first, lastName: last, fatherName: pick(FATHER), gender: female ? 'FEMALE' : 'MALE',
        dateOfBirth: `${int(1975, 1996)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`, cnic: cnic(), phone: phone(),
        email: `${first.toLowerCase()}.${last.toLowerCase()}${tIndex}@alnoor-demo.edu.pk`, address: `${pick(AREAS)}, ${campus.city}`, joiningDate: `${int(2008, 2024)}-0${int(1, 8)}-01`,
        basicSalary: String(int(45, 120) * 1000), specialization: spec, maxWeeklyPeriods: 32, createPortalAccount: false, showOnWebsite: i < 2, websiteBio: i < 2 ? `${first} ${last} teaches ${spec} and has guided students to excellent board results.` : null,
      } as never);
      const t = await prisma.teacher.findUniqueOrThrow({ where: { employeeId: employee.id } });
      await prisma.qualification.create({ data: { employeeId: employee.id, degree: pick(['M.Sc', 'M.A', 'M.Phil', 'BS (Hons)', 'MS']) + ` ${spec}`, institution: pick(['University of the Punjab', 'GC University Lahore', 'University of Agriculture Faisalabad', 'UET Lahore', 'Lahore College for Women University']), year: int(2000, 2020) } });
      const comps = await prisma.salaryComponent.findMany({ where: { institutionId, code: { in: ['HRA', 'MED', 'CONV', 'EOBI'] } } });
      const s = await prisma.salaryStructure.findFirst({ where: { employeeId: employee.id } });
      if (s) await prisma.salaryStructureItem.createMany({ data: comps.map((c) => ({ structureId: s.id, componentId: c.id, value: c.defaultValue })) });
      teachers.push({ teacherId: t.id, employeeId: employee.id, campusId: campus.id, spec, subjects: specs.find(([n]) => n === spec)![1], load: 0, userId: null, name: `${first} ${last}` });
      tIndex++;
    }
  }
  // portal accounts for all teachers
  const teacherRole = await role('TEACHER');
  for (const t of teachers) {
    const e = await prisma.employee.findUniqueOrThrow({ where: { id: t.employeeId } });
    const u = await prisma.user.create({ data: { institutionId, email: e.email!, username: e.employeeNo.toLowerCase(), fullName: t.name, phone: e.phone, passwordHash: await hashPassword(strongPassword()), mustChangePassword: true, roles: { create: { roleId: teacherRole.id, campusId: t.campusId } } } });
    await prisma.employee.update({ where: { id: e.id }, data: { userId: u.id } });
    t.userId = u.id;
  }
  // staff with specific roles
  const staffPlan: Array<[string, string, string, typeof c1 | null, boolean]> = [
    ['Principal', 'PRINCIPAL', 'principal', null, true], ['Vice Principal', 'VICE_PRINCIPAL', 'vp', c1, true], ['Director', 'CAMPUS_ADMIN', 'director', null, true],
    ['Accountant', 'ACCOUNTANT', 'accountant', null, false], ['Librarian', 'LIBRARIAN', 'librarian', c1, false], ['Admission Officer', 'ADMISSION_OFFICER', 'admissions', c1, false],
    ['Examination Controller', 'EXAM_CONTROLLER', 'exams', null, false], ['HR Manager', 'HR_MANAGER', 'hr', null, false], ['Transport Manager', 'TRANSPORT_MANAGER', 'transport', c1, false],
    ['Hostel Warden', 'HOSTEL_MANAGER', 'hostel', c1, false], ['Receptionist', 'RECEPTIONIST', 'reception', c1, false], ['Store Keeper', 'STORE_MANAGER', 'store', c1, false],
    ['Web Content Manager', 'WEBSITE_MANAGER', 'webmanager', null, false], ['Vice Principal', 'CAMPUS_ADMIN', 'fsd-admin', c2, true], ['Accountant', 'ACCOUNTANT', 'fsd-accounts', c2, false],
    ['Receptionist', 'RECEPTIONIST', 'fsd-reception', c2, false], ['Lab Assistant', '', '', c1, false], ['Lab Assistant', '', '', c2, false], ['Office Assistant', '', '', c1, false], ['Office Assistant', '', '', c2, false],
  ];
  const staffUsers: Record<string, string> = {};
  let principalEmployeeId = '';
  let directorEmployeeId = '';
  for (const [desig, roleCode, login, campus, management] of staffPlan) {
    const female = rand() < 0.45;
    const first = female ? pick(FEMALE) : pick(MALE);
    const last = pick(LAST);
    const cmp = campus ?? c1;
    const { employee } = await hr.create(ctx, {
      campusId: cmp.id, departmentId: null, designationId: designations[desig], type: 'NON_TEACHING', employmentType: 'PERMANENT', firstName: first, lastName: last, fatherName: pick(FATHER),
      gender: female ? 'FEMALE' : 'MALE', dateOfBirth: `${int(1968, 1995)}-0${int(1, 9)}-1${int(0, 9)}`, cnic: cnic(), phone: phone(), email: login ? `${login}@alnoor-demo.edu.pk` : null,
      joiningDate: `${int(2005, 2022)}-0${int(1, 9)}-01`, basicSalary: String(desig === 'Principal' ? 250000 : desig === 'Director' ? 300000 : management ? 180000 : int(35, 95) * 1000), createPortalAccount: false,
      showOnWebsite: management, websiteBio: management ? `${first} ${last} has over ${int(12, 30)} years of experience in education leadership.` : null,
    } as never);
    if (management) await prisma.employee.update({ where: { id: employee.id }, data: { isManagement: true, websiteOrder: desig === 'Director' ? 0 : desig === 'Principal' ? 1 : 2 } });
    if (desig === 'Principal') principalEmployeeId = employee.id;
    if (desig === 'Director') directorEmployeeId = employee.id;
    if (roleCode) {
      const u = await makeUser(`${login}@alnoor-demo.edu.pk`, `${first} ${last}`, roleCode, campus?.id ?? null, login);
      await prisma.employee.update({ where: { id: employee.id }, data: { userId: u.id } });
      staffUsers[login] = u.id;
    }
  }
  log(`${teachers.length} teachers and ${staffPlan.length} administrative employees`);

  // ------------------------------------------------------------- teacher assignments (workload-aware)
  for (const s of sections) {
    const cd = classes[s.classCode].def;
    const pool = teachers.filter((t) => t.campusId === s.campusId);
    for (const [code, periods] of cd.subjects) {
      const early = cd.seq <= 3;
      const candidates = pool.filter((t) => (early ? t.spec === 'Early Childhood Education' : t.subjects.includes(code) && t.spec !== 'Early Childhood Education') && t.load + periods <= 32).sort((a, b) => a.load - b.load);
      const t = candidates[0] ?? pool.filter((x) => x.subjects.includes(code) && x.load + periods <= 32).sort((a, b) => a.load - b.load)[0];
      if (!t) continue;
      t.load += periods;
      await prisma.teacherAssignment.create({ data: { sessionId: cur.id, sectionId: s.id, subjectId: sub[code], teacherId: t.teacherId } });
    }
    const ct = await prisma.teacherAssignment.findFirst({ where: { sectionId: s.id, sessionId: cur.id } });
    if (ct) await prisma.teacherAssignment.create({ data: { sessionId: cur.id, sectionId: s.id, subjectId: null, teacherId: ct.teacherId, isClassTeacher: true } });
  }
  log('teacher subject and class-teacher assignments');

  // ------------------------------------------------------------- students (via the real enrollment service)
  const students = app.get(StudentsService);
  type Fam = { father: string; cnic: string; phone: string; email: string | null; area: string; city: string; last: string; children: number; portal: boolean };
  const families: Fam[] = [];
  const newFamily = (city: string): Fam => ({ father: `${pick(FATHER)} ${pick(LAST)}`, cnic: cnic(), phone: phone(), email: rand() < 0.4 ? `parent${families.length}@example.com` : null, area: pick(AREAS), city, last: pick(LAST), children: 0, portal: families.length < 40 });
  const famFor = (city: string) => {
    const existing = families.filter((f) => f.city === city && f.children < 3);
    if (existing.length && rand() < 0.22) { const f = pick(existing); f.children++; return f; }
    const f = newFamily(city);
    f.children = 1;
    families.push(f);
    return f;
  };
  const created: Array<{ id: string; sectionId: string; campusId: string; classCode: string; gender: 'MALE' | 'FEMALE'; fam: Fam }> = [];
  const promoteItems: Array<{ studentId: string; toClassId: string; toSectionId: string; fromSectionId: string }> = [];
  const ages: Record<string, number> = { PG: 3, NUR: 4, KG: 5 };
  const ageFor = (cc: string) => ages[cc] ?? (cc.startsWith('G') ? 5 + Number(cc.slice(1)) : cc.startsWith('BSCS') || cc.startsWith('ADP') ? 18 : cc.endsWith('II') ? 17 : 16);
  for (const s of sections) {
    const sec = await prisma.section.findUniqueOrThrow({ where: { id: s.id } });
    for (let i = 0; i < s.target; i++) {
      const fam = famFor(s.campusId === c1.id ? 'Lahore' : 'Faisalabad');
      const gender = sec.gender === 'GIRLS' ? 'FEMALE' : sec.gender === 'BOYS' ? 'MALE' : rand() < 0.48 ? 'FEMALE' : 'MALE';
      const promoted = i < s.prevTarget;
      const classCode = promoted ? prevClass[s.classCode] : s.classCode;
      const targetSection = promoted ? sections.find((x) => x.campusId === s.campusId && x.classCode === classCode)! : s;
      const age = ageFor(s.classCode);
      const dob = `${2026 - age}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;
      const first = gender === 'FEMALE' ? pick(FEMALE) : pick(MALE);
      const portal = fam.portal && i % 3 === 0;
      const res = await prisma.$transaction((tx) => students.createInTx(tx, ctx, {
        campusId: s.campusId, sessionId: promoted ? prev.id : cur.id, classId: classes[classCode].id, sectionId: targetSection.id, programId: classes[classCode].programId,
        firstName: first, lastName: fam.last, fatherName: fam.father, motherName: `${pick(MOTHER)} ${fam.last}`, gender, dateOfBirth: dob, bForm: cnic(), nationality: 'Pakistani', religion: rand() < 0.97 ? 'Islam' : 'Christianity',
        bloodGroup: pick(['A+', 'B+', 'O+', 'AB+', 'A-', 'B-', 'O-']), email: null, phone: age >= 15 ? phone() : null, permanentAddress: `House ${int(1, 400)}, ${fam.area}, ${fam.city}`, presentAddress: `House ${int(1, 400)}, ${fam.area}, ${fam.city}`,
        city: fam.city, emergencyName: fam.father, emergencyPhone: fam.phone, previousInstitution: age > 5 && !promoted ? pick(['Government Model School', 'The City School (branch)', 'Local Public School', 'Home schooled']) : null,
        admissionDate: promoted ? `2025-04-${String(int(1, 20)).padStart(2, '0')}` : `2026-04-${String(int(1, 20)).padStart(2, '0')}`, needsTransport: false, needsHostel: false,
        guardians: [{ fullName: fam.father, relation: 'Father', phone: fam.phone.replace(/^0/, '+92'), cnic: fam.cnic, email: fam.email, occupation: pick(['Businessman', 'Government Servant', 'Engineer', 'Doctor', 'Teacher', 'Shopkeeper', 'Banker', 'Farmer']), address: `${fam.area}, ${fam.city}`, isPrimary: true, createPortalAccount: fam.portal && fam.children === 1 }],
        createPortalAccount: portal,
      } as never), { timeout: 60_000 });
      created.push({ id: res.student.id, sectionId: s.id, campusId: s.campusId, classCode: s.classCode, gender, fam });
      if (promoted) promoteItems.push({ studentId: res.student.id, toClassId: classes[s.classCode].id, toSectionId: s.id, fromSectionId: targetSection.id });
    }
  }
  const promo = await students.promote(ctx, { fromSessionId: prev.id, toSessionId: cur.id, items: promoteItems.map((p) => ({ studentId: p.studentId, action: 'PROMOTE' as const, toClassId: p.toClassId, toSectionId: p.toSectionId })) });
  log(`${created.length} students with guardians (${promo.succeeded} promoted from 2025-2026, history kept)`);
  if (promo.succeeded !== promoteItems.length) console.warn('    promotion failures:', promo.results.filter((r) => !r.ok).slice(0, 3));

  // ------------------------------------------------------------- attendance (3 months, daily)
  const holidays = await prisma.holiday.findMany({ where: { sessionId: cur.id } });
  const days = workingDays(d('2026-09-21'), d('2026-12-18'), ['SUN'], holidays);
  const bias = new Map(created.map((s) => [s.id, rand() < 0.07 ? 0.68 : rand() < 0.2 ? 0.86 : 0.95]));
  const enrollments = await prisma.enrollment.findMany({ where: { sessionId: cur.id, status: 'ACTIVE' }, select: { studentId: true, sectionId: true, campusId: true } });
  const bySection = new Map<string, string[]>();
  for (const e of enrollments) (bySection.get(e.sectionId) ?? bySection.set(e.sectionId, []).get(e.sectionId)!).push(e.studentId);
  const sessionsRows: Prisma.AttendanceSessionCreateManyInput[] = [];
  const recordRows: Prisma.StudentAttendanceCreateManyInput[] = [];
  for (const s of sections) {
    const ct = await prisma.teacherAssignment.findFirst({ where: { sectionId: s.id, isClassTeacher: true }, include: { teacher: { include: { employee: true } } } });
    const takenBy = ct?.teacher.employee.userId ?? admin.id;
    for (const day of days) {
      const id = randomUUID();
      sessionsRows.push({ id, campusId: s.campusId, sectionId: s.id, date: day, scope: 'DAILY', scopeKey: 'DAILY', takenById: takenBy });
      for (const st of bySection.get(s.id) ?? []) {
        const r = rand();
        const p = bias.get(st) ?? 0.94;
        const status: AttendanceStatus = r < p ? (rand() < 0.06 ? 'LATE' : 'PRESENT') : r < p + 0.03 ? 'LEAVE' : 'ABSENT';
        recordRows.push({ sessionId: id, studentId: st, status });
      }
    }
  }
  for (let i = 0; i < sessionsRows.length; i += 2000) await prisma.attendanceSession.createMany({ data: sessionsRows.slice(i, i + 2000) });
  for (let i = 0; i < recordRows.length; i += 5000) await prisma.studentAttendance.createMany({ data: recordRows.slice(i, i + 5000) });
  const emps = await prisma.employee.findMany({ where: { institutionId } });
  const empRows: Prisma.EmployeeAttendanceCreateManyInput[] = [];
  for (const e of emps) for (const day of days) {
    const r = rand();
    const ci = new Date(day.getTime() + (2 * 60 + 40 + int(0, 35)) * 60_000);
    empRows.push({ employeeId: e.id, date: day, status: r < 0.9 ? (ci.getUTCHours() * 60 + ci.getUTCMinutes() > 175 ? 'LATE' : 'PRESENT') : r < 0.95 ? 'LEAVE' : 'ABSENT', checkIn: r < 0.9 ? ci : null, checkOut: r < 0.9 ? new Date(ci.getTime() + 6 * 3_600_000) : null, source: rand() < 0.7 ? 'BIOMETRIC' : 'MANUAL' });
  }
  await prisma.employeeAttendance.createMany({ data: empRows });
  log(`${sessionsRows.length} attendance sheets, ${recordRows.length} student records, ${empRows.length} staff records (${days.length} working days)`);

  // ------------------------------------------------------------- examinations & results
  const exams = app.get(ExamsService);
  const scale = await prisma.gradingScale.findFirstOrThrow({ where: { institutionId, isDefault: true } });
  const ability = new Map(created.map((s) => [s.id, clamp(normal(68, 14), 25, 98)]));
  const makeExam = async (campus: typeof c1, name: string, category: 'MIDTERM' | 'FINAL', start: string, end: string, mode: 'PUBLISH' | 'ENTRY') => {
    const ex = await prisma.examination.create({ data: { institutionId, campusId: campus.id, sessionId: cur.id, gradingScaleId: scale.id, name, category, startDate: d(start), endDate: d(end), status: 'MARKS_ENTRY' } });
    const classCodes = [...new Set(sections.filter((s) => s.campusId === campus.id).map((s) => s.classCode))];
    const startDay = d(start);
    for (const cc of classCodes) {
      const cl = classes[cc];
      for (const [i, [code, , total]] of cl.def.subjects.entries()) {
        const practical = ['PHY', 'CHEM', 'BIO'].includes(code) && Number(total) >= 85 ? '15' : '0';
        await prisma.examSchedule.create({ data: { examinationId: ex.id, classId: cl.id, subjectId: sub[code], examDate: new Date(startDay.getTime() + (i % 6) * 86_400_000), startTime: '09:00', endTime: '11:30', totalMarks: total, passMarks: String(Math.ceil(Number(total) * 0.33)), practicalMarks: practical, creditHours: credit(cl.programId) } });
      }
    }
    const schedules = await prisma.examSchedule.findMany({ where: { examinationId: ex.id } });
    const markRows: Prisma.MarkCreateManyInput[] = [];
    for (const s of sections.filter((x) => x.campusId === campus.id)) {
      const studs = bySection.get(s.id) ?? [];
      for (const p of schedules.filter((x) => x.classId === classes[s.classCode].id)) {
        if (mode === 'ENTRY' && rand() < 0.3) continue;
        const components: Array<['THEORY' | 'PRACTICAL', number]> = Number(p.practicalMarks) > 0 ? [['THEORY', Number(p.totalMarks) - Number(p.practicalMarks)], ['PRACTICAL', Number(p.practicalMarks)]] : [['THEORY', Number(p.totalMarks)]];
        for (const [component, max] of components) {
          const a = await prisma.assessment.create({ data: { sectionId: s.id, subjectId: p.subjectId, examScheduleId: p.id, name: `${name} ${component.toLowerCase()}`, category, component, totalMarks: String(max), assessedOn: p.examDate, isLocked: mode === 'PUBLISH', createdById: admin.id } });
          for (const st of studs) {
            const absent = rand() < 0.015;
            const score = clamp(normal(ability.get(st) ?? 65, 9), 5, 100) / 100;
            markRows.push({ assessmentId: a.id, studentId: st, obtained: absent ? null : (Math.round(max * score * 2) / 2).toFixed(2), isAbsent: absent, status: mode === 'PUBLISH' ? 'VERIFIED' : rand() < 0.5 ? 'SUBMITTED' : 'DRAFT', enteredById: admin.id, verifiedById: mode === 'PUBLISH' ? admin.id : null });
          }
        }
      }
    }
    for (let i = 0; i < markRows.length; i += 5000) await prisma.mark.createMany({ data: markRows.slice(i, i + 5000) });
    if (mode === 'PUBLISH') {
      await exams.setStatus(ctx, ex.id, 'VERIFIED');
      await exams.computeResults(ctx, ex.id);
      await exams.setStatus(ctx, ex.id, 'APPROVED');
      await exams.publish(ctx, ex.id, 'Seed publication');
    }
    return { ex, marks: markRows.length };
  };
  let marks = 0;
  for (const campus of [c1, c2]) {
    marks += (await makeExam(campus, 'First Term Examination 2026', 'MIDTERM', '2026-09-14', '2026-09-19', 'PUBLISH')).marks;
    marks += (await makeExam(campus, 'Second Term (Mid-Year) Examination 2026', 'FINAL', '2026-12-07', '2026-12-12', 'ENTRY')).marks;
  }
  log(`4 examinations (2 published with results, 2 in marks entry), ${marks} marks`);

  // ------------------------------------------------------------- finance setup, discounts, fee structures
  const fees = app.get(FeesService);
  const acct = async (code: string) => (await prisma.chartOfAccount.findUniqueOrThrow({ where: { institutionId_code: { institutionId, code } } })).id;
  const hblLedger = await prisma.chartOfAccount.create({ data: { institutionId, code: '1011', name: 'HBL – Main Campus Collection A/C', type: 'ASSET' } });
  const mznLedger = await prisma.chartOfAccount.create({ data: { institutionId, code: '1012', name: 'Meezan Bank – Faisalabad A/C', type: 'ASSET' } });
  const hbl = await prisma.bankAccount.create({ data: { institutionId, campusId: c1.id, title: 'Al-Noor Model School Collection', bankName: 'Habib Bank Limited', branch: 'Canal View, Lahore', accountNo: '0123-79001234-01', iban: 'PK36HABB0001237900123401', ledgerAccountId: hblLedger.id } });
  const mzn = await prisma.bankAccount.create({ data: { institutionId, campusId: c2.id, title: 'Al-Noor Model School Faisalabad', bankName: 'Meezan Bank', branch: 'Madina Town, Faisalabad', accountNo: '0301-0104567890', iban: 'PK57MEZN0003010104567890', ledgerAccountId: mznLedger.id } });
  const capital = await acct(ACC.CAPITAL);
  await prisma.$transaction(async (tx) => {
    const je = await tx.journalEntry.create({ data: { institutionId, entryNo: 'JV-OPENING-0001', entryDate: d('2026-04-01'), description: 'Opening balances (demo)', sourceType: 'OPENING', postedById: admin.id } });
    await tx.journalEntryLine.createMany({ data: [
      { entryId: je.id, accountId: hblLedger.id, debit: '2500000.00' }, { entryId: je.id, accountId: mznLedger.id, debit: '2400000.00' }, { entryId: je.id, accountId: await acct(ACC.CASH), debit: '150000.00' },
      { entryId: je.id, accountId: capital, credit: '5050000.00' },
    ] });
  });
  const disc = {
    sibling: await prisma.discount.create({ data: { institutionId, name: 'Sibling Concession', category: 'SIBLING', type: 'PERCENT', value: '10', feeTypeCodes: ['TUITION'] } }),
    staff: await prisma.discount.create({ data: { institutionId, name: 'Staff Child Concession', category: 'STAFF_CHILD', type: 'PERCENT', value: '50', feeTypeCodes: ['TUITION'] } }),
  };
  const merit = await prisma.scholarship.create({ data: { institutionId, name: 'Merit Scholarship (85%+)', description: '<p>For students securing 85% or more marks in the previous annual examination.</p>', type: 'PERCENT', value: '25', feeTypeCodes: ['TUITION'], criteria: '85% or above in previous annual exam' } });
  const need = await prisma.scholarship.create({ data: { institutionId, name: 'Need-Based Scholarship', description: '<p>Financial assistance for deserving students, assessed by the scholarship committee.</p>', type: 'PERCENT', value: '50', feeTypeCodes: ['TUITION'], criteria: 'Household income assessment' } });
  await prisma.scholarship.create({ data: { institutionId, name: 'Hafiz-e-Quran Scholarship', description: '<p>Fee concession for students who have memorised the Holy Quran.</p>', type: 'FIXED', value: '1500', feeTypeCodes: ['TUITION'], criteria: 'Hafiz-e-Quran certificate' } });
  const famSeen = new Map<Fam, number>();
  let concessions = 0;
  for (const s of created) {
    const n = (famSeen.get(s.fam) ?? 0) + 1;
    famSeen.set(s.fam, n);
    if (n >= 2) { await prisma.studentDiscount.create({ data: { studentId: s.id, discountId: disc.sibling.id, validFrom: d('2026-04-01') } }); concessions++; }
    else if (rand() < 0.03) { await prisma.studentDiscount.create({ data: { studentId: s.id, discountId: disc.staff.id, validFrom: d('2026-04-01') } }); concessions++; }
    else if ((ability.get(s.id) ?? 0) > 88 && rand() < 0.5) { await prisma.studentDiscount.create({ data: { studentId: s.id, scholarshipId: merit.id, validFrom: d('2026-04-01') } }); concessions++; }
    else if (rand() < 0.03) { await prisma.studentDiscount.create({ data: { studentId: s.id, scholarshipId: need.id, validFrom: d('2026-04-01') } }); concessions++; }
  }
  const ft = async (code: string) => (await prisma.feeType.findUniqueOrThrow({ where: { institutionId_code: { institutionId, code } } })).id;
  const tuition = (cc: string) => (['PG', 'NUR', 'KG'].includes(cc) ? 4500 : /^G[1-5]$/.test(cc) ? 5500 : /^G[6-8]$/.test(cc) ? 6500 : /^G(9|10)$/.test(cc) ? 7500 : cc.startsWith('BSCS') ? 14000 : cc.startsWith('ADP') ? 11000 : cc.startsWith('FSC') ? 9500 : 8500);
  for (const campus of [c1, c2]) {
    for (const cc of [...new Set(sections.filter((s) => s.campusId === campus.id).map((s) => s.classCode))]) {
      const science = /FSC|ICS|G9|G10|BSCS|ADP/.test(cc);
      const factor = campus.id === c2.id ? 0.9 : 1;
      await fees.saveStructure(ctx, {
        campusId: campus.id, sessionId: cur.id, classId: classes[cc].id, programId: null, name: `${classes[cc].def.name} – ${campus.code} 2026-27`, showOnWebsite: true,
        items: [
          { feeTypeId: await ft('TUITION'), amount: String(Math.round(tuition(cc) * factor)), frequency: 'MONTHLY' },
          { feeTypeId: await ft('ANNUAL'), amount: '5000', frequency: 'ANNUAL' },
          { feeTypeId: await ft('LIBRARY'), amount: '1500', frequency: 'ANNUAL' },
          ...(science ? [{ feeTypeId: await ft('LAB'), amount: '3000', frequency: 'ANNUAL' as const }] : []),
          { feeTypeId: await ft('EXAM'), amount: '1500', frequency: 'QUARTERLY' },
          { feeTypeId: await ft('ADMISSION'), amount: '10000', frequency: 'ONE_TIME' },
        ],
      });
    }
  }
  log(`fee structures, 2 bank accounts, ${concessions} student concessions/scholarships`);

  // ------------------------------------------------------------- transport & hostel (before invoicing so charges are billed)
  const ht = app.get(HostelTransportService);
  const routeNames = [['Route 1 – Johar Town', ['Expo Centre', 'Shaukat Khanum Chowk', 'Doctors Hospital', 'Akbar Chowk', 'Campus']], ['Route 2 – Model Town', ['Model Town Park', 'Kalma Chowk', 'Garden Town', 'Faisal Town', 'Campus']], ['Route 3 – DHA', ['DHA Phase 5', 'Phase 3 Y-Block', 'Walton Road', 'Cantt', 'Campus']], ['Route 4 – Iqbal Town', ['Moon Market', 'Karim Block', 'Wahdat Road', 'Samanabad', 'Campus']]] as const;
  const routes = [];
  for (const [i, [name, stops]] of routeNames.entries()) {
    const v = await prisma.vehicle.create({ data: { campusId: c1.id, registrationNo: `LEB-${int(1000, 9999)}`, type: i % 2 ? 'COASTER' : 'BUS', make: i % 2 ? 'Toyota' : 'Hino', model: i % 2 ? 'Coaster' : 'Liesse II', capacity: i % 2 ? 26 : 45, insuranceExpiry: d(i === 0 ? '2027-01-05' : '2027-08-30'), fitnessExpiry: d('2027-05-31'), routePermitExpiry: d(i === 2 ? '2026-12-31' : '2027-06-30'), gpsDeviceId: `GPS-${1000 + i}` } });
    const dr = await prisma.driver.create({ data: { campusId: c1.id, fullName: `${pick(MALE)} ${pick(LAST)}`, phone: phone(), licenseNo: `LHR-${digits(8)}`, licenseExpiry: d(i === 1 ? '2027-01-10' : '2028-03-15') } });
    const r = await prisma.route.create({ data: { campusId: c1.id, name, vehicleId: v.id, driverId: dr.id, monthlyFee: String(3000 + i * 500) } });
    for (const [j, st] of stops.entries()) await prisma.routeStop.create({ data: { routeId: r.id, name: st, sortOrder: j + 1, pickupTime: `07:${String(j * 8).padStart(2, '0')}`, dropTime: `14:${String(j * 8 + 5).padStart(2, '0')}`, feeOverride: j === 0 ? String(3500 + i * 500) : null } });
    routes.push(r);
  }
  const c1Students = created.filter((s) => s.campusId === c1.id);
  let transportCount = 0;
  for (const s of c1Students.filter(() => rand() < 0.16)) {
    const r = routes[transportCount % routes.length];
    const stops = await prisma.routeStop.findMany({ where: { routeId: r.id } });
    try { await ht.transportAllocate(ctx, { routeId: r.id, stopId: pick(stops.slice(0, -1)).id, studentId: s.id, employeeId: null, startDate: '2026-04-15' }); transportCount++; } catch { /* vehicle full */ }
  }
  const boys = await prisma.hostel.create({ data: { campusId: c1.id, name: 'Iqbal Hall (Boys)', gender: 'BOYS', monthlyFee: '12000', messFee: '9000' } });
  const girls = await prisma.hostel.create({ data: { campusId: c1.id, name: 'Fatima Jinnah Hall (Girls)', gender: 'GIRLS', monthlyFee: '12000', messFee: '9000' } });
  for (const h of [boys, girls]) for (let f = 1; f <= 2; f++) for (let r = 1; r <= 5; r++) {
    const room = await prisma.hostelRoom.create({ data: { hostelId: h.id, block: 'A', floor: f, roomNo: `${f}0${r}`, capacity: 3 } });
    for (let b = 1; b <= 3; b++) await prisma.hostelBed.create({ data: { roomId: room.id, bedNo: `B${b}` } });
  }
  let hostelCount = 0;
  const collegeC1 = c1Students.filter((s) => /FSC|ICS|ICOM|FA|BSCS/.test(s.classCode));
  for (const s of collegeC1.filter(() => rand() < 0.3)) {
    const hostel = s.gender === 'MALE' ? boys : girls;
    const bed = await prisma.hostelBed.findFirst({ where: { room: { hostelId: hostel.id }, allocations: { none: { status: 'ACTIVE' } } } });
    if (!bed) continue;
    await ht.allocate(ctx, { bedId: bed.id, studentId: s.id, startDate: '2026-04-10' });
    hostelCount++;
  }
  log(`${routes.length} transport routes (${transportCount} riders), 2 hostels (${hostelCount} residents)`);

  // ------------------------------------------------------------- invoices & payments through the fee service
  for (const campus of [c1, c2]) {
    await fees.generate(ctx, { campusId: campus.id, sessionId: cur.id, period: '2026-Y', frequencies: ['ANNUAL'], issueDate: '2026-09-01', dueDate: '2026-09-15', includePreviousBalance: true, description: 'Annual charges 2026-27' });
    await fees.generate(ctx, { campusId: campus.id, sessionId: cur.id, period: '2026-Q4', frequencies: ['QUARTERLY'], issueDate: '2026-10-01', dueDate: '2026-10-15', includePreviousBalance: true, description: 'Examination fee Q4' });
    for (const m of ['10', '11', '12']) {
      await fees.generate(ctx, { campusId: campus.id, sessionId: cur.id, period: `2026-${m}`, frequencies: ['MONTHLY'], issueDate: `2026-${m}-01`, dueDate: `2026-${m}-10`, includePreviousBalance: true, description: `Monthly fee ${['October', 'November', 'December'][Number(m) - 10]} 2026` });
    }
  }
  const invoices = await prisma.invoice.findMany({ where: { institutionId }, orderBy: { dueDate: 'asc' } });
  const payProb: Record<string, number> = { '2026-Y': 0.96, '2026-Q4': 0.9, '2026-10': 0.93, '2026-11': 0.82, '2026-12': 0.42 };
  let payments = 0;
  for (const inv of invoices) {
    const r = rand();
    const p = payProb[inv.period] ?? 0.8;
    if (r > p + 0.05) continue;
    const partial = r > p;
    const amount = partial ? (Number(inv.total) * 0.5).toFixed(2) : Number(inv.total).toFixed(2);
    if (Number(amount) <= 0) continue;
    const method = pick(['BANK_CHALLAN', 'BANK_CHALLAN', 'CASH', 'BANK_TRANSFER', 'EASYPAISA', 'JAZZCASH'] as const);
    const day = new Date(inv.issueDate.getTime() + int(1, 12) * 86_400_000 + 6 * 3_600_000);
    if (day > new Date('2026-12-19T12:00:00Z')) continue;
    await fees.recordPayment(ctx, {
      studentId: inv.studentId, amount, method, reference: method === 'CASH' ? null : `TXN${digits(10)}`, bankAccountId: method === 'BANK_CHALLAN' || method === 'BANK_TRANSFER' ? (inv.campusId === c1.id ? hbl.id : mzn.id) : null,
      receivedAt: day.toISOString(), invoiceIds: [inv.id], idempotencyKey: `seed-${inv.id}`,
    });
    payments++;
  }
  const fines = await fees.applyLateFines(institutionId, d('2026-12-20'), admin.id);
  log(`${invoices.length} fee challans, ${payments} payments, late fines on ${fines.updated} overdue challans`);

  // expenses & other income
  const expenseHeads: Array<[string, string, number, number]> = [[ACC.UTILITIES, 'LESCO / FESCO electricity', 180000, 320000], [ACC.UTILITIES, 'SNGPL gas & PTCL internet', 25000, 60000], [ACC.MAINTENANCE, 'Building & AC maintenance', 30000, 120000], [ACC.STATIONERY, 'Stationery & printing', 15000, 70000], [ACC.FUEL, 'School bus diesel', 120000, 220000], [ACC.GENERAL_EXPENSE, 'Security & janitorial services', 90000, 140000]];
  for (const m of ['09', '10', '11', '12']) for (const campus of [c1, c2]) for (const [head, payee, lo, hi] of expenseHeads) {
    if (campus.id === c2.id && head === ACC.FUEL) continue;
    await fees.recordExpense(ctx, { campusId: campus.id, expenseDate: `2026-${m}-${String(int(3, 18)).padStart(2, '0')}`, expenseAccountId: await acct(head), amount: String(Math.round(int(lo, hi) * (campus.id === c2.id ? 0.5 : 1))), payee, description: `${payee} – 2026-${m}`, method: rand() < 0.7 ? 'BANK_TRANSFER' : 'CASH', bankAccountId: campus.id === c1.id ? hbl.id : mzn.id, reference: null });
  }
  await fees.recordIncome(ctx, { campusId: c1.id, incomeDate: '2026-11-20', incomeAccountId: await acct(ACC.OTHER_INCOME), amount: '85000', source: 'Canteen rent (Q4)', method: 'BANK_TRANSFER', bankAccountId: hbl.id });
  log('expenses and other income posted to the ledger');

  // ------------------------------------------------------------- cash deposits
  // Cash collected at each campus is banked at month end, as schools do; without this the demo
  // would show cash piling up in the cash box while salaries are paid from the bank.
  for (const [campus, bank] of [[c1, hbl], [c2, mzn]] as const) {
    const rows = await prisma.$queryRaw<Array<{ month: string; total: string }>>`
      SELECT to_char(received_at AT TIME ZONE 'Asia/Karachi', 'YYYY-MM') AS month, sum(amount)::text AS total
      FROM payments WHERE campus_id = ${campus.id}::uuid AND method = 'CASH' AND status = 'COMPLETED' GROUP BY 1 ORDER BY 1`;
    for (const r of rows) {
      const [y, m] = r.month.split('-').map(Number);
      const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      const date = last > '2026-12-20' ? '2026-12-20' : last;
      await fees.manualJournal(ctx, { campusId: campus.id, entryDate: date, description: `Cash deposited to ${bank.bankName} (${r.month} collections)`, lines: [
        { accountId: bank.ledgerAccountId, debit: r.total, credit: '0' }, { accountId: await acct(ACC.CASH), debit: '0', credit: r.total },
      ] });
    }
  }

  // ------------------------------------------------------------- payroll
  await prisma.taxSlab.createMany({ data: [
    { institutionId, fiscalYear: '2026-27', minIncome: '0', maxIncome: '600000', fixedAmount: '0', rate: '0' },
    { institutionId, fiscalYear: '2026-27', minIncome: '600000', maxIncome: '1200000', fixedAmount: '0', rate: '0.01' },
    { institutionId, fiscalYear: '2026-27', minIncome: '1200000', maxIncome: '2200000', fixedAmount: '6000', rate: '0.11' },
    { institutionId, fiscalYear: '2026-27', minIncome: '2200000', maxIncome: '3200000', fixedAmount: '116000', rate: '0.23' },
    { institutionId, fiscalYear: '2026-27', minIncome: '3200000', maxIncome: '4100000', fixedAmount: '346000', rate: '0.30' },
    { institutionId, fiscalYear: '2026-27', minIncome: '4100000', maxIncome: null, fixedAmount: '616000', rate: '0.35' },
  ] });
  const someTeacher = teachers[3];
  await hr.addLoan(ctx, someTeacher.employeeId, { type: 'ADVANCE', principal: '30000', installment: '10000', issuedOn: '2026-09-25', bankAccountId: hbl.id });
  for (const month of ['2026-10', '2026-11']) for (const campus of [c1, c2]) {
    const run = await hr.generatePayroll(ctx, { campusId: campus.id, month });
    await hr.approvePayroll(ctx, run.id);
    await hr.payPayroll(ctx, run.id, campus.id === c1.id ? hbl.id : mzn.id);
  }
  await hr.generatePayroll(ctx, { campusId: c1.id, month: '2026-12' });
  log('payroll: Oct & Nov approved and paid, Dec in draft');

  // ------------------------------------------------------------- library
  const lib = app.get(LibraryService);
  const cats = await Promise.all(['Science', 'Mathematics', 'Computer Science', 'Urdu Literature', 'English Literature', 'Islamic Studies', 'History', 'Reference', 'Children'].map((name) => prisma.bookCategory.create({ data: { institutionId, name } })));
  const pubs = await Promise.all(['Punjab Textbook Board', 'Oxford University Press Pakistan', 'Ilmi Kitab Khana', 'Sang-e-Meel Publications', 'Caravan Book House', 'Paramount Books'].map((name) => prisma.publisher.create({ data: { institutionId, name } })));
  const authors = await Promise.all(Array.from({ length: 30 }, (_, i) => prisma.author.create({ data: { institutionId, name: `${pick(['Dr.', 'Prof.', ''])} ${pick([...MALE, ...FEMALE])} ${pick(LAST)} ${i}`.trim().replace(/ \d+$/, '') + (i ? ` ${String.fromCharCode(65 + (i % 26))}.` : '') } })));
  const topics: Record<string, string[]> = {
    Science: ['Fundamentals of Physics', 'Organic Chemistry Made Simple', 'Human Biology', 'Experiments in General Science', 'Introduction to Astronomy'],
    Mathematics: ['Algebra for Secondary Classes', 'Calculus Workbook', 'Geometry Essentials', 'Statistics for Beginners', 'Mathematical Puzzles'],
    'Computer Science': ['Programming in C++', 'Python for Students', 'Database Concepts', 'Data Structures Illustrated', 'Digital Logic Basics'],
    'Urdu Literature': ['Urdu Nasr ka Intikhab', 'Afsanon ka Majmua', 'Urdu Shairi ka Safar', 'Bachon ki Kahaniyan'],
    'English Literature': ['Selected Short Stories', 'An Anthology of Poems', 'English Grammar in Practice', 'Essay Writing Guide'],
    'Islamic Studies': ['Seerat-un-Nabi for Students', 'Islamic History: An Overview', 'Islamic Ethics', 'Tajweed Rules'],
    History: ['History of the Subcontinent', 'The Pakistan Movement', 'Ancient Civilizations'],
    Reference: ['Oxford Student Dictionary', 'Urdu–English Dictionary', 'World Atlas', 'General Knowledge Encyclopedia'],
    Children: ['Stories for Young Readers', 'Animals Around Us', 'My First Science Book', 'Colourful Alphabet'],
  };
  let bookCount = 0;
  for (const cat of cats) for (const [i, title] of (topics[cat.name] ?? []).entries()) for (const edition of ['1st', '2nd', '3rd'].slice(0, 1 + (i % 2))) {
    const b = await lib.saveBook(ctx, { isbn: `978969${digits(7)}`, title: edition === '1st' ? title : `${title} (${edition} ed.)`, edition, publishYear: int(2005, 2025), language: cat.name.startsWith('Urdu') ? 'Urdu' : 'English', categoryId: cat.id, publisherId: pick(pubs).id, authorIds: [pick(authors).id], subtitle: null, digitalUrl: null } as never);
    await lib.addCopies(ctx, b.id, { campusId: c1.id, count: int(2, 4), shelf: `${cat.name.slice(0, 3).toUpperCase()}-${int(1, 12)}`, price: String(int(5, 30) * 100), acquiredOn: '2024-08-01' });
    if (rand() < 0.4) await lib.addCopies(ctx, b.id, { campusId: c2.id, count: int(1, 2), shelf: `F-${int(1, 6)}`, price: String(int(5, 30) * 100), acquiredOn: '2025-02-01' });
    bookCount++;
  }
  const members = [];
  for (const s of c1Students.filter((x) => !/PG|NUR|KG/.test(x.classCode)).slice(0, 160)) members.push(await lib.member(ctx, { campusId: c1.id, studentId: s.id }));
  for (const t of teachers.filter((x) => x.campusId === c1.id).slice(0, 10)) members.push(await lib.member(ctx, { campusId: c1.id, employeeId: t.employeeId }));
  const copies = await prisma.bookCopy.findMany({ where: { campusId: c1.id, status: 'AVAILABLE' } });
  let issues = 0;
  for (let i = 0; i < 140 && i < copies.length; i++) {
    const m = members[i % members.length];
    try {
      const due = new Date(d('2026-10-01').getTime() + int(0, 70) * 86_400_000);
      await lib.issue(ctx, { copyBarcode: copies[i].barcode, memberCardNo: m.cardNo, dueDate: iso(due) });
      await prisma.bookIssue.updateMany({ where: { copyId: copies[i].id, status: 'ISSUED' }, data: { issuedAt: new Date(due.getTime() - 14 * 86_400_000) } });
      issues++;
    } catch { /* member limit */ }
  }
  // return ~60% (late returns generate fines through the real return logic)
  const open = await prisma.bookIssue.findMany({ where: { status: 'ISSUED' }, include: { copy: true } });
  for (const iss of open.slice(0, Math.floor(open.length * 0.6))) await lib.return(ctx, { copyBarcode: iss.copy.barcode, condition: rand() < 0.03 ? 'DAMAGED' : 'OK' });
  log(`${bookCount} titles with individual copies, ${members.length} members, ${issues} issues (fines calculated on return)`);

  // ------------------------------------------------------------- inventory
  const inv = app.get(InventoryService);
  const supplier = await prisma.supplier.create({ data: { institutionId, name: 'Hafeez Centre Computers', contactPerson: 'Mr. Naeem', phone: phone(), address: 'Hafeez Centre, Gulberg, Lahore', ntn: `${digits(7)}-${digits(1)}` } });
  await prisma.supplier.create({ data: { institutionId, name: 'Urdu Bazaar Stationers', contactPerson: 'Haji Rafiq', phone: phone(), address: 'Urdu Bazaar, Lahore' } });
  const items: Array<[string, string, string, string, boolean, number]> = [
    ['ST-A4', 'A4 Paper Ream (80gsm)', 'STATIONERY', 'ream', false, 40], ['ST-MRK', 'Whiteboard Markers (box)', 'STATIONERY', 'box', false, 20], ['ST-CHK', 'Chalk (box)', 'STATIONERY', 'box', false, 10],
    ['CL-SAN', 'Hand Sanitizer 500ml', 'CLEANING', 'bottle', false, 25], ['EL-BLB', 'LED Bulb 18W', 'ELECTRICAL', 'pcs', false, 30], ['LB-BKR', 'Glass Beaker 250ml', 'LAB_EQUIPMENT', 'pcs', false, 30],
    ['IT-PC', 'Desktop Computer (Core i5)', 'COMPUTER', 'pcs', true, 0], ['IT-PRJ', 'Multimedia Projector', 'COMPUTER', 'pcs', true, 0], ['FR-DSK', 'Student Desk (double)', 'FURNITURE', 'pcs', true, 0], ['SP-BAL', 'Football (size 5)', 'SPORTS', 'pcs', false, 6],
  ];
  for (const [sku, name, category, unit, isAsset, reorder] of items) {
    const it = await prisma.inventoryItem.create({ data: { campusId: c1.id, sku, name, category, unit, isAsset, reorderLevel: String(reorder) } });
    await inv.move(ctx, { itemId: it.id, type: 'RECEIVE', quantity: isAsset ? int(10, 40) : int(reorder + 5, reorder * 3 + 10), unitCost: String(isAsset ? int(15, 120) * 1000 : int(2, 30) * 100), reference: 'Opening stock' });
    if (!isAsset) await inv.move(ctx, { itemId: it.id, type: 'ISSUE', quantity: int(3, reorder + 2), issuedTo: pick(['Staff room', 'Grade 9 A', 'Science lab', 'Admin office']) });
    if (isAsset) for (let k = 1; k <= 3; k++) await prisma.asset.create({ data: { itemId: it.id, tagNo: `${sku}-${String(k).padStart(3, '0')}`, location: pick(['Computer Lab', 'Room 101', 'Principal Office', 'Library']), status: 'IN_USE', purchaseDate: d('2024-07-01'), cost: String(int(20, 120) * 1000) } });
  }
  const pcs = await prisma.inventoryItem.findFirstOrThrow({ where: { sku: 'IT-PC' } });
  const po = await inv.createPO(ctx, { campusId: c1.id, supplierId: supplier.id, orderDate: '2026-12-01', items: [{ itemId: pcs.id, quantity: 10, unitCost: '115000' }] });
  await inv.decidePO({ ...ctx, userId: staffUsers.principal } as AccessContext, po.id, true);
  log('inventory items, stock movements, assets and a purchase order');

  // ------------------------------------------------------------- admissions (through the public workflow)
  const adm = app.get(AdmissionsService);
  const cycle1 = await adm.saveCycle(ctx, { campusId: c1.id, sessionId: cur.id, classId: classes.G1.id, programId: pPrimary.id, title: 'Grade 1 Admissions 2027 (Main Campus)', openDate: '2026-11-15', deadline: '2027-01-31', applicationFee: '1500', seats: 6, eligibility: { minAgeYears: 5, maxAgeYears: 7 }, meritWeights: { previous: 0, test: 70, interview: 30 }, requiresTest: true, requiresInterview: true, isOpen: true } as never);
  const cycle2 = await adm.saveCycle(ctx, { campusId: c1.id, sessionId: cur.id, classId: classes['ICS-I'].id, programId: pICS.id, title: 'ICS Part-I Admissions 2027', openDate: '2026-12-01', deadline: '2027-02-15', applicationFee: '2000', seats: 5, eligibility: { minPreviousPercent: 50 }, meritWeights: { previous: 60, test: 40, interview: 0 }, requiresTest: true, requiresInterview: false, isOpen: true } as never);
  const apps: Array<{ applicationNo: string; cycle: string }> = [];
  for (let i = 0; i < 26; i++) {
    const g = rand() < 0.5 ? 'FEMALE' : 'MALE';
    const ics = i % 2 === 1;
    const r = await adm.apply({
      cycleId: ics ? cycle2.id : cycle1.id, firstName: g === 'FEMALE' ? pick(FEMALE) : pick(MALE), lastName: pick(LAST), fatherName: `${pick(FATHER)}`, motherName: pick(MOTHER), gender: g,
      dateOfBirth: ics ? `2010-0${int(1, 9)}-1${int(0, 9)}` : `2020-0${int(1, 9)}-1${int(0, 9)}`, bForm: cnic(), nationality: 'Pakistani', religion: 'Islam', bloodGroup: 'B+', email: null, phone: phone(),
      address: `${pick(AREAS)}, Lahore`, guardianName: pick(FATHER), guardianRelation: 'Father', guardianPhone: phone(), guardianCnic: cnic(), guardianEmail: rand() < 0.5 ? `applicant${i}@example.com` : null,
      guardianOccupation: 'Business', previousInstitution: ics ? 'Government High School' : null, previousPercentage: ics ? String(int(55, 95)) : null, needsTransport: rand() < 0.3, needsHostel: false,
    } as never, { ip: '127.0.0.1', userAgent: 'seed' });
    apps.push({ applicationNo: r.applicationNo, cycle: ics ? 'ICS' : 'G1' });
  }
  const all = await prisma.admissionApplication.findMany({ where: { applicationNo: { in: apps.map((a) => a.applicationNo) } }, orderBy: { applicationNo: 'asc' } });
  for (const a of all) await adm.decide(ctx, a.id, { status: 'UNDER_REVIEW', note: 'Documents received' });
  for (const a of all.filter((x) => x.cycleId === cycle2.id)) await adm.scores(ctx, a.id, { testMarks: String(int(40, 95)), interviewScore: null });
  await adm.scheduleTest(ctx, cycle1.id, { title: 'Grade 1 Readiness Assessment', testDate: '2027-01-10T04:00:00.000Z', venue: 'Main Campus Hall', totalMarks: '50', applicationIds: all.filter((x) => x.cycleId === cycle1.id).map((x) => x.id) });
  await adm.generateMerit(ctx, cycle2.id, { title: 'ICS Part-I – First Merit List', publish: true });
  const shortlisted = await prisma.admissionApplication.findMany({ where: { cycleId: cycle2.id, status: 'SHORTLISTED' }, take: 3 });
  for (const a of shortlisted) await adm.decide(ctx, a.id, { status: 'APPROVED', note: 'Merit list selection' });
  const icsSection = sections.find((s) => s.campusId === c1.id && s.classCode === 'ICS-I')!;
  for (const a of shortlisted.slice(0, 2)) await adm.enroll(ctx, a.id, { sectionId: icsSection.id, admissionDate: '2026-12-18', createPortalAccounts: false });
  log(`2 admission cycles, ${apps.length} online applications, merit list, 2 enrolled`);

  // ------------------------------------------------------------- LMS (teacher's courses)
  const lmsTeacher = teachers.find((t) => t.spec === 'Computer Science' && t.campusId === c1.id)!;
  const lmsAssign = await prisma.teacherAssignment.findMany({ where: { teacherId: lmsTeacher.teacherId, subjectId: { not: null } }, take: 2 });
  const qb = await prisma.questionBank.create({ data: { subjectId: sub.COMP, ownerId: lmsTeacher.userId!, name: 'Computer Science – Basics' } });
  const qIds: string[] = [];
  const mcqs: Array<[string, string[], number]> = [['Which device is used to input text?', ['Keyboard', 'Monitor', 'Speaker', 'Printer'], 0], ['1 byte equals how many bits?', ['4', '8', '16', '32'], 1], ['Which of these is an operating system?', ['MS Word', 'Windows', 'Chrome', 'Excel'], 1], ['CPU stands for…', ['Central Processing Unit', 'Computer Personal Unit', 'Central Program Utility', 'Control Processing Unit'], 0]];
  for (const [text, opts, correct] of mcqs) qIds.push((await prisma.question.create({ data: { bankId: qb.id, type: 'MCQ', text, marks: '1', options: { create: opts.map((o, i) => ({ text: o, isCorrect: i === correct, sortOrder: i })) } } })).id);
  qIds.push((await prisma.question.create({ data: { bankId: qb.id, type: 'TRUE_FALSE', text: 'RAM is non-volatile memory.', marks: '1', options: { create: [{ text: 'True', isCorrect: false, sortOrder: 0 }, { text: 'False', isCorrect: true, sortOrder: 1 }] } } })).id);
  qIds.push((await prisma.question.create({ data: { bankId: qb.id, type: 'DESCRIPTIVE', text: 'Explain the difference between hardware and software with two examples each.', marks: '5' } })).id);
  for (const a of lmsAssign) {
    const course = await prisma.learningCourse.create({ data: { sessionId: cur.id, sectionId: a.sectionId, subjectId: a.subjectId!, teacherId: lmsTeacher.teacherId, title: 'Computer Science', description: '<p>Course materials, assignments and quizzes.</p>' } });
    for (const [w, title] of [[1, 'Introduction to Computers'], [2, 'Input & Output Devices'], [3, 'Memory & Storage']] as const) {
      const mod = await prisma.learningModule.create({ data: { courseId: course.id, week: w, title } });
      await prisma.learningResource.create({ data: { moduleId: mod.id, type: 'NOTE', title: `${title} – notes`, body: `<p>Key points for <b>${title}</b>. Read the textbook chapter and attempt the exercise questions.</p>` } });
    }
    await prisma.assignment.create({ data: { courseId: course.id, title: 'Draw and label the parts of a computer', instructions: '<p>Draw a neat diagram and label at least eight parts. Submit a photo or PDF.</p>', dueAt: new Date('2027-01-08T18:59:00Z'), maxMarks: '10', allowLate: true, latePenaltyPercent: '20', lateCutoffAt: new Date('2027-01-12T18:59:00Z') } });
    const quiz = await prisma.quiz.create({ data: { courseId: course.id, title: 'Quiz 1 – Computer basics', timeLimitMinutes: 15, maxAttempts: 2, opensAt: new Date('2026-12-15T03:00:00Z'), closesAt: new Date('2027-01-15T18:00:00Z'), randomize: true, answersVisibleAt: new Date('2027-01-16T03:00:00Z'), isPublished: true, questions: { create: qIds.map((q, i) => ({ questionId: q, sortOrder: i })) } } });
    void quiz;
    await prisma.courseAnnouncement.create({ data: { courseId: course.id, title: 'Welcome to the course', body: '<p>Materials will be posted every week. Attempt Quiz 1 before winter break.</p>' } });
  }
  log('LMS courses, weekly modules, assignment, question bank and quiz');

  // ------------------------------------------------------------- timetable (automatic generation, Faisalabad evening shift)
  const tt = app.get(TimetableService);
  const evening = sections.filter((s) => s.campusId === c2.id && ['ICS-I', 'ICS-II', 'FA-II', 'ICOM-II', 'ADP-S1', 'ADP-S3'].includes(s.classCode)).map((s) => s.id);
  const morningFsd = sections.filter((s) => s.campusId === c2.id && /^G/.test(s.classCode)).map((s) => s.id);
  for (const ids of [morningFsd, evening]) {
    const r = await tt.generate(ctx, { campusId: c2.id, sessionId: cur.id, sectionIds: ids });
    if (r.ok) for (const id of (r as { timetableIds: string[] }).timetableIds) await tt.publish(ctx, id).catch(() => undefined);
    log(`timetable generation (${ids.length} sections): ${r.ok ? 'generated & published' : `not generated - ${(r.conflicts ?? []).length} conflict(s), e.g. ${(r.conflicts ?? [])[0]?.message}`}`);
  }

  // ------------------------------------------------------------- website content
  const pub = { status: 'PUBLISHED' as const, publishAt: new Date('2026-09-01T00:00:00Z') };
  const img = (n: string) => `/files/public/seed/${n}`;
  const apiBase = process.env.API_PUBLIC_URL ?? 'http://localhost:4000';
  const abs = (n: string) => `${apiBase}${img(n)}`;
  await prisma.websiteSetting.update({ where: { institutionId }, data: {
    siteName: 'Al-Noor Model School & College', siteNameUr: 'النور ماڈل اسکول اینڈ کالج', tagline: 'Knowledge · Character · Excellence', taglineUr: 'علم · کردار · فضیلت', logoUrl: abs('logo.svg'),
    phone: '042-35000000', email: 'info@alnoor-demo.edu.pk', address: '12-A Canal View Road, Lahore, Punjab, Pakistan', addressUr: '۱۲-اے کینال ویو روڈ، لاہور', whatsapp: '923001234567',
    mapEmbedUrl: 'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d13610.0!2d74.2728!3d31.4697!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0%3A0x0!2zMzHCsDI4JzExLjAiTiA3NMKwMTYnMjIuMSJF!5e0!3m2!1sen!2s!4v1',
    latitude: '31.4697', longitude: '74.2728', prospectusUrl: abs('prospectus-2026.pdf'),
    socialLinks: { facebook: 'https://facebook.com/', instagram: 'https://instagram.com/', youtube: 'https://youtube.com/', linkedin: 'https://linkedin.com/' },
    footerText: 'Al-Noor Model School & College is a demonstration institution created by EduSphere sample data.', footerTextUr: 'یہ ایک فرضی ادارہ ہے۔',
  } });
  const slides: Array<[string, string, string, string, string]> = [
    ['Admissions Open 2027', 'Grade 1 and ICS Part-I seats available. Apply online in minutes.', 'slide-1.svg', 'Apply Online', '/admissions/apply'],
    ['Science Labs that Inspire', 'Fully equipped Physics, Chemistry, Biology and Computer laboratories.', 'slide-3.svg', 'Explore Facilities', '/facilities'],
    ['A Library of 1,000+ Books', 'Reading culture from Playgroup to BS Computer Science.', 'slide-2.svg', 'Visit Library', '/library'],
    ['Champions On and Off the Field', 'Inter-school sports, debates and science olympiads.', 'slide-4.svg', 'Achievements', '/achievements'],
  ];
  for (const [i, [title, subtitle, file, ctaLabel, ctaUrl]] of slides.entries()) await prisma.slider.create({ data: { institutionId, title, subtitle, imageUrl: abs(file), ctaLabel, ctaUrl, sortOrder: i } });

  const home = await prisma.page.findUniqueOrThrow({ where: { institutionId_slug: { institutionId, slug: 'home' } } });
  const homeSections: Array<[string, Prisma.InputJsonValue]> = [
    ['message', { heading: "Principal's Welcome", name: 'Principal', html: '<p>Welcome to Al-Noor Model School & College. For over two decades we have combined academic rigour with strong values, preparing our students for board examinations, universities and life.</p><p>Our dedicated faculty, modern laboratories and caring environment help every child discover their potential.</p>', link: '/principal-message' }],
    ['imageText', { heading: 'About Our Institution', html: '<p>From Playgroup to BS Computer Science, two campuses in Lahore and Faisalabad serve over five hundred students with a balanced curriculum, co-curricular activities and modern facilities.</p>', image: abs('photo-1.svg'), link: '/about', linkLabel: 'Read more' }],
    ['stats', { heading: 'EduSphere at a Glance' }],
    ['programs', { heading: 'Academic Programs', subheading: 'School, intermediate, ADP and BS programs' }],
    ['cards', { heading: 'Why Choose Us', items: [
      { icon: 'GraduationCap', title: 'Qualified Faculty', text: 'Subject specialists with M.Phil and MS degrees.' }, { icon: 'FlaskConical', title: 'Modern Laboratories', text: 'Hands-on learning in science and computing.' },
      { icon: 'ShieldCheck', title: 'Safe Campus', text: 'CCTV, trained guards and transport tracking.' }, { icon: 'Trophy', title: 'Proven Results', text: 'Consistent board positions and university admissions.' },
      { icon: 'Bus', title: 'Transport', text: 'Four routes covering major Lahore areas.' }, { icon: 'BookOpen', title: 'Digital Learning', text: 'LMS with notes, assignments and online quizzes.' },
    ] }],
    ['faculty', { heading: 'Meet Our Faculty' }],
    ['news', { heading: 'Latest News' }],
    ['events', { heading: 'Upcoming Events' }],
    ['achievements', { heading: 'Achievements' }],
    ['testimonials', { heading: 'What Parents & Students Say' }],
    ['gallery', { heading: 'Campus Gallery' }],
    ['facilities', { heading: 'Our Facilities' }],
    ['cta', { heading: 'Download Our Prospectus', text: 'Programs, fee structure, scholarships and admission policy in one document.', buttonLabel: 'Download Prospectus', kind: 'prospectus' }],
    ['map', { heading: 'Visit Our Campus' }],
  ];
  await prisma.pageSection.createMany({ data: homeSections.map(([type, content], i) => ({ pageId: home.id, type, sortOrder: i, content })) });
  const richPages: Record<string, string> = {
    about: '<h2>About Al-Noor</h2><p>Founded in 2001, Al-Noor Model School & College began as a primary school with 60 students. Today two campuses serve students from Playgroup to BS Computer Science.</p><p>Our curriculum follows the Single National Curriculum and Punjab board requirements at the school and intermediate level, and university-affiliated outlines at ADP and BS level.</p>',
    history: '<h2>Our Journey</h2><ul><li><b>2001</b> – Primary school founded in Lahore.</li><li><b>2008</b> – Matric science section and laboratories.</li><li><b>2013</b> – Intermediate college (FSc, ICS, I.Com, FA).</li><li><b>2019</b> – Faisalabad campus opened.</li><li><b>2023</b> – ADP and BS Computer Science launched.</li></ul>',
    'vision-mission': '<h2>Vision</h2><p>To nurture confident, ethical and capable citizens who contribute to Pakistan and the world.</p><h2>Mission</h2><p>To provide high-quality, affordable education through committed teachers, modern methods and strong values.</p>',
    'principal-message': "<h2>Principal's Message</h2><p>Education is a partnership between school and home. We set high expectations, track every child's progress and keep parents informed through our parent portal.</p><p>I invite you to visit our campus and see our students at work.</p>",
    'director-message': "<h2>Director's Message</h2><p>Our investment in faculty development, laboratories and technology reflects one goal: excellent learning outcomes for every student.</p>",
    'admission-information': '<h2>Admission Procedure</h2><ol><li>Apply online or collect the form from the front desk.</li><li>Attach B-Form, photographs and previous result.</li><li>Appear in the admission test / interview where required.</li><li>Check the merit list and admission status online.</li><li>Deposit dues through the fee challan.</li></ol>',
    library: '<h2>Library</h2><p>Over 1,000 books, reference material and a quiet reading hall. Students may borrow up to three books for 14 days.</p>',
    laboratories: '<h2>Laboratories</h2><p>Separate Physics, Chemistry, Biology and Computer laboratories at both campuses, maintained by trained lab assistants.</p>',
    transport: '<h2>Transport</h2><p>Air-conditioned buses on four routes with GPS tracking and trained drivers. Transport fee is added to the monthly challan.</p>',
    hostel: '<h2>Hostel</h2><p>Separate boys and girls hostels with mess, study hours and resident wardens for college students.</p>',
    sports: '<h2>Sports</h2><p>Cricket, football, badminton, table tennis and athletics, with an annual sports day.</p>',
    alumni: '<h2>Alumni</h2><p>Our graduates study and work at leading universities and organisations. Alumni can stay connected through our annual reunion.</p>',
    'privacy-policy': '<h2>Privacy Policy</h2><p>We collect only the personal information needed for admission, education and fee management. Student records, CNIC/B-Form numbers, medical information and results are stored securely and shared only with authorised staff and the student\'s guardians, or as required by law.</p><p>Contact the administration office to request a copy or correction of your data.</p>',
    terms: '<h2>Terms & Conditions</h2><p>Use of the parent and student portals is subject to the institution\'s rules. Keep your password confidential. Fees once paid are refundable only according to the published refund policy.</p>',
  };
  for (const [slug, html] of Object.entries(richPages)) {
    const p = await prisma.page.findUniqueOrThrow({ where: { institutionId_slug: { institutionId, slug } } });
    await prisma.pageSection.create({ data: { pageId: p.id, type: 'richText', sortOrder: 0, content: { html } } });
    if (['library', 'laboratories', 'transport', 'hostel', 'sports'].includes(slug)) await prisma.pageSection.create({ data: { pageId: p.id, type: 'facilities', sortOrder: 1, content: { category: slug === 'laboratories' ? 'LABORATORY' : slug.toUpperCase() } } });
  }
  const newsItems: Array<[string, string, string, number]> = [
    ['Students shine in Punjab Board Matric results', 'Our Grade 10 class achieved a 98% pass rate with 14 students scoring above 1000 marks.', 'photo-2.svg', 90],
    ['Annual Science Exhibition 2026', 'More than 60 projects on renewable energy, robotics and health were displayed.', 'photo-3.svg', 60],
    ['New Computer Laboratory inaugurated', '40 new workstations with high-speed internet for ICS, ADP and BS students.', 'photo-4.svg', 45],
    ['Inter-school debate championship', 'Our English and Urdu debating teams won first and second positions.', 'photo-5.svg', 30],
    ['Parent-teacher meetings scheduled', 'Second-term PTMs will be held after the mid-year examinations.', 'photo-6.svg', 12],
    ['Winter vacation notice', 'Classes remain suspended from 24 December to 1 January; online assignments continue.', 'photo-7.svg', 5],
  ];
  for (const [i, [title, excerpt, file, ago]] of newsItems.entries()) {
    const dt = new Date(Date.UTC(2026, 11, 20) - ago * 86_400_000);
    await prisma.news.create({ data: { institutionId, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, ''), title, excerpt, body: `<p>${excerpt}</p><p>The principal congratulated students, teachers and parents on this achievement and thanked everyone who contributed.</p>`, coverUrl: abs(file), status: 'PUBLISHED', publishAt: dt, isFeatured: i === 0, createdById: admin.id } });
  }
  await prisma.news.create({ data: { institutionId, slug: 'spring-admissions-announcement', title: 'Spring admissions announcement (scheduled)', excerpt: 'Scheduled post that will appear automatically.', body: '<p>This article is scheduled and becomes visible on its publish date.</p>', status: 'SCHEDULED', publishAt: new Date('2027-01-05T04:00:00Z'), coverUrl: abs('photo-8.svg') } });
  const events: Array<[string, string, string, string]> = [
    ['Annual Sports Day', '2027-01-20T04:00:00Z', 'Main Campus Ground', 'photo-9.svg'], ['Science Olympiad', '2027-02-10T04:30:00Z', 'Faisalabad Campus', 'photo-10.svg'],
    ['Parent-Teacher Meeting', '2026-12-22T05:00:00Z', 'All campuses', 'photo-11.svg'], ['Quaid Day Celebration', '2026-12-23T04:00:00Z', 'Main Campus Auditorium', 'photo-12.svg'],
    ['Independence Day Assembly', '2026-08-13T04:00:00Z', 'Main Campus', 'photo-1.svg'], ['Annual Result Day', '2026-04-05T04:00:00Z', 'Main Campus', 'photo-2.svg'],
  ];
  for (const [title, at, venue, file] of events) await prisma.event.create({ data: { institutionId, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), title, startsAt: new Date(at), venue, coverUrl: abs(file), description: `<p>${title} at ${venue}. Parents are cordially invited.</p>`, ...pub } });
  await prisma.announcement.createMany({ data: [
    { institutionId, title: 'Admissions open for Grade 1 and ICS Part-I 2027 – apply online now', titleUr: 'گریڈ 1 اور آئی سی ایس پارٹ ون میں داخلے جاری ہیں', link: '/admissions/apply', audience: 'PUBLIC', isTicker: true, priority: 10, status: 'PUBLISHED' },
    { institutionId, title: 'Winter vacation: 24 December – 1 January', titleUr: 'موسم سرما کی تعطیلات: 24 دسمبر تا یکم جنوری', audience: 'ALL', isTicker: true, priority: 5, status: 'PUBLISHED' },
    { institutionId, title: 'December fee challans are due on 10 December', audience: 'PARENTS', status: 'PUBLISHED', body: '<p>Please pay at any HBL branch or via Easypaisa/JazzCash.</p>' },
    { institutionId, title: 'Mid-year examination marks entry closes on 23 December', audience: 'STAFF', status: 'PUBLISHED' },
    { institutionId, title: 'Science Olympiad registrations open', audience: 'STUDENTS', status: 'PUBLISHED', body: '<p>Register with your class teacher by 15 January.</p>' },
  ] });
  for (const [i, title] of ['Science Exhibition 2026', 'Sports Day 2026', 'Independence Day', 'Campus Life'].entries()) {
    const g = await prisma.gallery.create({ data: { institutionId, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), title, coverUrl: abs(`photo-${i + 3}.svg`), eventDate: d(`2026-0${i + 3}-15`) } });
    await prisma.galleryImage.createMany({ data: Array.from({ length: 5 }, (_, k) => ({ galleryId: g.id, imageUrl: abs(`photo-${((i * 5 + k) % 12) + 1}.svg`), caption: `${title} – ${k + 1}`, sortOrder: k })) });
  }
  await prisma.gallery.create({ data: { institutionId, slug: 'video-highlights', title: 'Video Highlights', type: 'VIDEO', coverUrl: abs('slide-4.svg') } });
  await prisma.testimonial.createMany({ data: [
    { institutionId, name: 'Mrs. Shazia Malik', role: 'Parent, Grade 5', quote: 'The parent portal keeps me informed about attendance, fees and results. Teachers are always approachable.', sortOrder: 0 },
    { institutionId, name: 'Hamza Qureshi', role: 'Alumnus, FSc Pre-Engineering', quote: 'The physics and maths faculty prepared me thoroughly for ECAT. I am now at UET Lahore.', sortOrder: 1 },
    { institutionId, name: 'Ayesha Iqbal', role: 'Student, ICS Part-II', quote: 'Computer labs and online quizzes make learning practical and fun.', sortOrder: 2 },
    { institutionId, name: 'Mr. Tariq Mehmood', role: 'Parent, Grade 9', quote: 'Discipline, values and regular feedback – exactly what we wanted for our children.', sortOrder: 3 },
  ] });
  await prisma.achievement.createMany({ data: [
    { institutionId, title: '98% pass rate in Matric 2026', description: '14 students scored A+ grades in the Lahore board.', achievedOn: d('2026-07-30'), imageUrl: abs('photo-2.svg'), sortOrder: 0 },
    { institutionId, title: '1st position – Inter-school Debate', description: 'English debating team won the divisional championship.', achievedOn: d('2026-11-15'), imageUrl: abs('photo-5.svg'), sortOrder: 1 },
    { institutionId, title: 'Science Olympiad gold medal', description: 'Grade 8 team won gold in the provincial Science Olympiad.', achievedOn: d('2026-02-20'), imageUrl: abs('photo-3.svg'), sortOrder: 2 },
    { institutionId, title: 'Cricket champions', description: 'Under-16 team won the inter-school cricket tournament.', achievedOn: d('2026-03-12'), imageUrl: abs('photo-9.svg'), sortOrder: 3 },
  ] });
  await prisma.faq.createMany({ data: [
    { institutionId, category: 'Admissions', question: 'When do admissions open?', answer: '<p>Admissions for Grade 1 open in November and for intermediate classes after matric results. Announcements are posted on the website.</p>', sortOrder: 0 },
    { institutionId, category: 'Admissions', question: 'Which documents are required?', answer: '<p>B-Form, father/guardian CNIC copy, four photographs and the previous school result card.</p>', sortOrder: 1 },
    { institutionId, category: 'Admissions', question: 'How can I track my application?', answer: '<p>Use the Admission Status page with your application number and the 6-digit PIN shown after submission.</p>', sortOrder: 2 },
    { institutionId, category: 'Fees', question: 'How can I pay fees?', answer: '<p>Pay with the challan at any HBL/Meezan branch, by bank transfer, Easypaisa or JazzCash. Payment is recorded on the parent portal.</p>', sortOrder: 3 },
    { institutionId, category: 'Fees', question: 'Is there a sibling discount?', answer: '<p>Yes, a 10% tuition concession for the second and subsequent children.</p>', sortOrder: 4 },
    { institutionId, category: 'Academics', question: 'How can I see my child\'s result?', answer: '<p>Results appear on the parent portal once published. You can also use the Result Portal with registration number and date of birth.</p>', sortOrder: 5 },
    { institutionId, category: 'Transport', question: 'Is transport available?', answer: '<p>Yes, on four routes in Lahore. Apply at the front desk; the fee is added to the monthly challan.</p>', sortOrder: 6 },
  ] });
  const facilities: Array<[string, string, string, string, string]> = [
    ['Library', 'LIBRARY', 'BookOpen', 'photo-2.svg', 'Over 1,000 books, reference section and reading hall.'], ['Physics Laboratory', 'LABORATORY', 'Atom', 'photo-3.svg', 'Equipment for all practicals of matric and intermediate.'],
    ['Chemistry Laboratory', 'LABORATORY', 'FlaskConical', 'photo-4.svg', 'Fume hoods, safety equipment and chemical store.'], ['Computer Laboratory', 'LABORATORY', 'Monitor', 'photo-5.svg', '40 workstations with internet and projector.'],
    ['Transport', 'TRANSPORT', 'Bus', 'photo-6.svg', 'Buses with GPS tracking on four routes.'], ['Hostel', 'HOSTEL', 'BedDouble', 'photo-7.svg', 'Separate boys and girls hostels with mess.'],
    ['Sports Ground', 'SPORTS', 'Trophy', 'photo-9.svg', 'Cricket and football ground, badminton courts.'], ['Medical Room', 'GENERAL', 'HeartPulse', 'photo-10.svg', 'First aid and nurse on duty during school hours.'],
  ];
  for (const [i, [name, category, icon, file, text]] of facilities.entries()) await prisma.facility.create({ data: { institutionId, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, category, icon, imageUrl: abs(file), description: `<p>${text}</p>`, sortOrder: i } });
  await prisma.download.createMany({ data: [
    { institutionId, title: 'Prospectus 2026-27', category: 'Admissions', fileUrl: abs('prospectus-2026.pdf'), isProspectus: true },
    { institutionId, title: 'Academic Calendar 2026-27 (PDF)', category: 'Academics', fileUrl: abs('prospectus-2026.pdf') },
  ] });
  await prisma.careerPost.createMany({ data: [
    { institutionId, title: 'Lecturer Computer Science', department: 'Computer Science', description: '<p>MS (CS) with two years teaching experience. Apply with CV by email.</p>', closingDate: d('2027-01-31'), status: 'PUBLISHED' },
    { institutionId, title: 'Primary Teacher (English)', department: 'Early Years & Primary', description: '<p>BS/MA English with strong communication skills.</p>', closingDate: d('2027-01-15'), status: 'PUBLISHED' },
  ] });
  await prisma.studentSociety.createMany({ data: [
    { institutionId, name: 'Debating Society', description: 'English and Urdu debates, declamation and MUN.', imageUrl: abs('photo-5.svg') }, { institutionId, name: 'Science Society', description: 'Experiments, exhibitions and olympiad preparation.', imageUrl: abs('photo-3.svg') },
    { institutionId, name: 'Computing Club', description: 'Coding challenges, robotics and web projects.', imageUrl: abs('photo-4.svg') }, { institutionId, name: 'Literary Society', description: 'Mushaira, creative writing and the school magazine.', imageUrl: abs('photo-6.svg') },
    { institutionId, name: 'Sports Club', description: 'Inter-house tournaments and fitness programmes.', imageUrl: abs('photo-9.svg') },
  ] });
  await prisma.calendarEvent.createMany({ data: [
    { institutionId, sessionId: cur.id, title: 'First Term Examinations', category: 'EXAM', startDate: d('2026-09-14'), endDate: d('2026-09-19') },
    { institutionId, sessionId: cur.id, title: 'Mid-Year Examinations', category: 'EXAM', startDate: d('2026-12-07'), endDate: d('2026-12-12') },
    { institutionId, sessionId: cur.id, title: 'Parent-Teacher Meetings', category: 'MEETING', startDate: d('2026-12-22'), endDate: d('2026-12-22') },
    { institutionId, sessionId: cur.id, title: 'Annual Sports Day', category: 'EVENT', startDate: d('2027-01-20'), endDate: d('2027-01-20') },
    { institutionId, sessionId: cur.id, title: 'Annual Examinations', category: 'EXAM', startDate: d('2027-03-01'), endDate: d('2027-03-12') },
    { institutionId, sessionId: cur.id, title: 'Result Day', category: 'ACADEMIC', startDate: d('2027-03-31'), endDate: d('2027-03-31') },
  ] });
  await prisma.seoSetting.create({ data: { institutionId, path: '/', title: 'Al-Noor Model School & College – Lahore & Faisalabad', description: 'Playgroup to BS Computer Science. Admissions open. Qualified faculty, modern labs, transport and hostel.' } });
  await prisma.contactInquiry.createMany({ data: [
    { institutionId, name: 'Kashif Raza', email: 'kashif@example.com', phone: phone(), subject: 'Transport availability in Wapda Town', message: 'Is there a bus route covering Wapda Town for Grade 3?' },
    { institutionId, name: 'Sadia Noor', email: 'sadia@example.com', subject: 'BS CS admission criteria', message: 'Please share eligibility and fee details for BS Computer Science.' },
  ] });
  log('website: sliders, home sections, pages, news, events, announcements, galleries, faculty, FAQs, facilities');

  // ------------------------------------------------------------- engagement: complaints, visitors, inquiries, leave, certificates
  const complaintsData: Array<[string, string, 'LOW' | 'MEDIUM' | 'HIGH', string, string]> = [
    ['TRANSPORT', 'Bus arrived late three times this week', 'MEDIUM', 'Route 2 bus has been 20 minutes late on Monday, Tuesday and Thursday.', 'IN_PROGRESS'],
    ['FACILITIES', 'Water cooler not working in block B', 'HIGH', 'The water cooler near Grade 7 has not been working for two days.', 'RESOLVED'],
    ['ACADEMIC', 'Request for extra mathematics class', 'LOW', 'Grade 10 students request an extra revision class before the annual exam.', 'OPEN'],
    ['FEES', 'Sibling discount not applied', 'MEDIUM', 'My second child\'s November challan does not show the sibling concession.', 'ASSIGNED'],
  ];
  for (const [category, subject, priority, description, status] of complaintsData) {
    const c = await prisma.complaint.create({ data: { institutionId, campusId: c1.id, ticketNo: `TKT-2612-${String(complaintsData.findIndex((x) => x[1] === subject) + 1).padStart(5, '0')}`, category, priority, subject, description, status: status as never, submittedById: admin.id, assignedToId: status !== 'OPEN' ? staffUsers.vp : null, resolution: status === 'RESOLVED' ? 'Cooler repaired by maintenance on 18 December.' : null, resolvedAt: status === 'RESOLVED' ? new Date() : null } });
    await prisma.complaintComment.create({ data: { complaintId: c.id, authorId: staffUsers.vp ?? admin.id, body: 'Forwarded to the concerned department.', isInternal: true } });
  }
  await prisma.idSequence.upsert({ where: { institutionId_scope: { institutionId, scope: 'ticket|TKT-2612-#' } }, create: { institutionId, scope: 'ticket|TKT-2612-#', nextValue: 10 }, update: { nextValue: 10 } });
  for (let i = 0; i < 8; i++) await inv.visitorIn(ctx, { campusId: c1.id, fullName: `${pick(MALE)} ${pick(LAST)}`, phone: phone(), cnic: cnic(), purpose: pick(['Admission inquiry', 'Fee submission', 'Meet class teacher', 'Vendor meeting']), personToMeet: pick(['Principal', 'Accounts', 'Class Teacher', 'Admission Office']) });
  const visitors = await prisma.visitor.findMany({ take: 5 });
  for (const v of visitors) await prisma.visitor.update({ where: { id: v.id }, data: { checkOut: new Date(v.checkIn.getTime() + 45 * 60_000) } });
  await prisma.inquiry.createMany({ data: Array.from({ length: 8 }, (_, i) => ({ campusId: i % 3 ? c1.id : c2.id, type: 'ADMISSION', name: `${pick(MALE)} ${pick(LAST)}`, phone: phone(), details: `Inquiry for ${pick(['Grade 1', 'Grade 6', 'ICS', 'BS CS'])}`, source: pick(['WALK_IN', 'PHONE', 'WEBSITE', 'SOCIAL']), status: pick(['OPEN', 'FOLLOW_UP', 'CONVERTED']), followUpAt: new Date(Date.now() + int(1, 10) * 86_400_000) })) });
  const cl = await prisma.leaveType.findUniqueOrThrow({ where: { institutionId_code: { institutionId, code: 'CL' } } });
  for (const t of teachers.slice(0, 6)) {
    const from = d(`2026-1${int(0, 2)}-${String(int(2, 20)).padStart(2, '0')}`);
    const la = await prisma.leaveApplication.create({ data: { campusId: t.campusId, leaveTypeId: cl.id, employeeId: t.employeeId, fromDate: from, toDate: from, days: '1', reason: pick(['Family function', 'Medical appointment', 'Personal work']), appliedById: t.userId!, status: rand() < 0.6 ? 'APPROVED' : 'PENDING', reviewedById: staffUsers.principal } });
    if (la.status === 'APPROVED') await prisma.leaveBalance.updateMany({ where: { employeeId: t.employeeId, leaveTypeId: cl.id }, data: { used: { increment: 1 } } });
  }
  const tplBonafide = await prisma.documentTemplate.findFirstOrThrow({ where: { institutionId, type: 'BONAFIDE' } });
  const { EngagementModule } = await import('../modules/engagement/engagement.module');
  void EngagementModule;
  const svcEng = app.get((await import('../modules/engagement/engagement.module')).EngagementService);
  for (const s of created.slice(0, 3)) await svcEng.issueCertificate(ctx, { templateId: tplBonafide.id, studentId: s.id, employeeId: null, extra: { purpose: 'bank account opening' } });
  log('complaints, visitors, inquiries, leave applications, certificates');

  // ------------------------------------------------------------- demo portal accounts with known (generated) passwords
  const setPassword = async (userId: string, roleLabel: string, login: string, note: string) => {
    const pw = demoPassword();
    await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(pw), mustChangePassword: false, emailVerifiedAt: new Date() } });
    credentials.push({ role: roleLabel, login, password: pw, note });
  };
  const demoTeacher = lmsTeacher;
  const te = await prisma.employee.findUniqueOrThrow({ where: { id: demoTeacher.employeeId }, include: { user: true } });
  await setPassword(te.userId!, 'TEACHER', te.user!.username!, `${demoTeacher.name} – Computer Science, Main Campus (has LMS courses)`);
  const studentUser = (await prisma.student.findFirst({ where: { userId: { not: null }, campusId: c1.id, enrollments: { some: { status: 'ACTIVE', sectionId: { in: lmsAssign.map((a) => a.sectionId) } } } }, include: { user: true } }))
    ?? await prisma.student.findFirstOrThrow({ where: { userId: { not: null } }, include: { user: true } });
  await setPassword(studentUser.userId!, 'STUDENT', studentUser.user!.username!, `${studentUser.firstName} ${studentUser.lastName} (${studentUser.registrationNo})`);
  const parent = await prisma.guardian.findFirstOrThrow({ where: { userId: { not: null }, students: { some: {} } }, include: { user: true, students: true } });
  const multi = await prisma.guardian.findFirst({ where: { userId: { not: null } }, include: { user: true, _count: { select: { students: true } } }, orderBy: { students: { _count: 'desc' } } });
  const parentToUse = multi ?? parent;
  await setPassword(parentToUse.userId!, 'PARENT', parentToUse.user!.username!, `${parentToUse.fullName} – linked to ${'_count' in parentToUse ? (parentToUse as { _count: { students: number } })._count.students : 1} child(ren)`);

  // Messages queued while seeding are demo artefacts: mark them so they are never sent.
  await prisma.message.updateMany({ where: { status: 'QUEUED' }, data: { status: 'CANCELLED', lastError: 'Created by demo seed - not sent' } });
  void principalEmployeeId; void directorEmployeeId; void crypto; void dCS;
  return credentials;
}
