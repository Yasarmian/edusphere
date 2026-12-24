import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';
import { AccessService } from '../src/common/access.service';
import { seedCore } from '../src/seed/core';
import { hashPassword } from '../src/modules/auth/auth.service';
import { resetEnvCache } from '../src/config/env';

export const PASSWORD = 'Test-Password-123';

export interface World {
  app: INestApplication;
  prisma: PrismaService;
  institutionId: string;
  ids: Record<string, string>;
  /** cookie-based browser-like session (exercises CSRF) */
  login: (login: string, password?: string) => Promise<Session>;
}

export interface Session {
  agent: TestAgent;
  csrf: string;
  token: string;
  get: (url: string) => request.Test;
  post: (url: string, body?: object) => request.Test;
  put: (url: string, body?: object) => request.Test;
  patch: (url: string, body?: object) => request.Test;
  del: (url: string) => request.Test;
}

/** Wipes the test DB, applies migrations, seeds core data and a small fixture world. */
export async function createWorld(): Promise<World> {
  resetEnvCache();
  execFileSync('node', [resolve(__dirname, '../../../infrastructure/scripts/migrate.mjs'), '--reset', '--url', process.env.DATABASE_URL!], { stdio: 'pipe' });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ bodyParser: false, logger: ['error'] });
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  const inst = await seedCore(prisma as never, { name: 'Test Institution', shortName: 'TST' });
  const institutionId = inst.id;
  const ids: Record<string, string> = { institutionId };
  const role = async (code: string) => (await prisma.role.findUniqueOrThrow({ where: { institutionId_code: { institutionId, code } } })).id;
  const user = async (username: string, roleCode: string, campusId: string | null) => {
    const u = await prisma.user.create({ data: { institutionId, email: `${username}@test.local`, username, fullName: username, passwordHash: await hashPassword(PASSWORD), roles: { create: { roleId: await role(roleCode), campusId } } } });
    return u.id;
  };
  const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

  const c1 = await prisma.campus.create({ data: { institutionId, code: 'C1', name: 'Campus One' } });
  const c2 = await prisma.campus.create({ data: { institutionId, code: 'C2', name: 'Campus Two' } });
  const s = await prisma.academicSession.create({ data: { institutionId, name: '2026-2027', startDate: d('2026-04-01'), endDate: d('2027-03-31'), isCurrent: true } });
  const sh1 = await prisma.shift.create({ data: { campusId: c1.id, name: 'Morning', startTime: '08:00', endTime: '13:00' } });
  const prog = await prisma.program.create({ data: { institutionId, code: 'PRI', name: 'Primary', level: 'PRIMARY', examSystem: 'ANNUAL' } });
  const g1 = await prisma.class.create({ data: { institutionId, code: 'G1', name: 'Grade 1', sequence: 4, programId: prog.id } });
  const g2 = await prisma.class.create({ data: { institutionId, code: 'G2', name: 'Grade 2', sequence: 5, programId: prog.id } });
  const sec1 = await prisma.section.create({ data: { campusId: c1.id, classId: g1.id, name: 'A', capacity: 30, shiftId: sh1.id } });
  const sec1b = await prisma.section.create({ data: { campusId: c1.id, classId: g1.id, name: 'B', capacity: 30, shiftId: sh1.id } });
  const sec2 = await prisma.section.create({ data: { campusId: c2.id, classId: g1.id, name: 'A', capacity: 30 } });
  const eng = await prisma.subject.create({ data: { institutionId, code: 'ENG', name: 'English' } });
  const math = await prisma.subject.create({ data: { institutionId, code: 'MATH', name: 'Mathematics' } });
  for (const cls of [g1, g2]) for (const sub of [eng, math]) await prisma.curriculum.create({ data: { classId: cls.id, subjectId: sub.id, weeklyPeriods: 5, totalMarks: '100', passMarks: '33' } });
  for (let p = 1; p <= 5; p++) await prisma.periodDefinition.create({ data: { shiftId: sh1.id, periodNo: p, startTime: `0${7 + p}:00`, endTime: `0${7 + p}:40` } });
  await prisma.classroom.create({ data: { campusId: c1.id, code: 'R1', name: 'Room 1', capacity: 40 } });
  await prisma.classroom.create({ data: { campusId: c1.id, code: 'R2', name: 'Room 2', capacity: 40 } });

  ids.admin = await user('admin', 'SUPER_ADMIN', null);
  ids.campus2Admin = await user('c2admin', 'CAMPUS_ADMIN', c2.id);
  ids.accountant = await user('accountant', 'ACCOUNTANT', null);
  ids.librarian = await user('librarian', 'LIBRARIAN', c1.id);
  ids.webmanager = await user('webmanager', 'WEBSITE_MANAGER', null);
  ids.examController = await user('exams', 'EXAM_CONTROLLER', null);
  // teacher (employee + teacher profile) assigned to Grade 1 A, English
  const teacherUser = await user('teacher', 'TEACHER', c1.id);
  const emp = await prisma.employee.create({ data: { institutionId, campusId: c1.id, employeeNo: 'EMP-0001', type: 'TEACHING', firstName: 'Tina', lastName: 'Teacher', gender: 'FEMALE', joiningDate: d('2020-01-01'), userId: teacherUser, teacher: { create: { maxWeeklyPeriods: 30 } } } });
  const teacher = await prisma.teacher.findUniqueOrThrow({ where: { employeeId: emp.id } });
  await prisma.teacherAssignment.create({ data: { sessionId: s.id, sectionId: sec1.id, subjectId: eng.id, teacherId: teacher.id } });
  await prisma.teacherAssignment.create({ data: { sessionId: s.id, sectionId: sec1.id, subjectId: null, teacherId: teacher.id, isClassTeacher: true } });

  Object.assign(ids, {
    c1: c1.id, c2: c2.id, session: s.id, g1: g1.id, g2: g2.id, program: prog.id, sec1: sec1.id, sec1b: sec1b.id, sec2: sec2.id, eng: eng.id, math: math.id,
    teacherUser, teacherEmployee: emp.id, teacher: teacher.id,
  });

  const login = async (loginName: string, password = PASSWORD): Promise<Session> => {
    const agent = request.agent(app.getHttpServer());
    const res = await agent.post('/api/v1/auth/login').set('X-Token-Delivery', 'body').send({ email: loginName, password });
    if (res.status !== 200) throw new Error(`login failed for ${loginName}: ${res.status} ${JSON.stringify(res.body)}`);
    const csrf = res.body.data.csrfToken as string;
    const wrap = (r: request.Test) => r.set('X-CSRF-Token', csrf);
    return {
      agent, csrf, token: res.body.data.accessToken,
      get: (u) => agent.get(u), post: (u, b) => wrap(agent.post(u)).send(b ?? {}), put: (u, b) => wrap(agent.put(u)).send(b ?? {}),
      patch: (u, b) => wrap(agent.patch(u)).send(b ?? {}), del: (u) => wrap(agent.delete(u)),
    };
  };
  return { app, prisma, institutionId, ids, login };
}

export async function ledgerBalanced(prisma: PrismaService) {
  const [r] = await prisma.$queryRaw<Array<{ d: string; c: string; bad: bigint }>>`
    SELECT COALESCE(SUM(debit),0)::text AS d, COALESCE(SUM(credit),0)::text AS c,
           (SELECT COUNT(*) FROM (SELECT entry_id FROM journal_entry_lines GROUP BY entry_id HAVING SUM(debit) <> SUM(credit)) x) AS bad
      FROM journal_entry_lines`;
  return r.d === r.c && Number(r.bad) === 0;
}

export function access(world: World) {
  return world.app.get(AccessService);
}
