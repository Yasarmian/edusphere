import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DataScope } from '@edusphere/types';
import { PrismaService } from '../prisma/prisma.service';
import { forbidden, notFound } from './http';

export interface AccessContext {
  userId: string;
  sessionId: string;
  institutionId: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: Set<string>;
  scope: DataScope;
  campusIds: 'ALL' | string[];
  studentId: string | null;
  guardianId: string | null;
  employeeId: string | null;
  teacherId: string | null;
  childStudentIds: string[];
  twoFactorEnabled: boolean;
  locale: string;
}

const SCOPE_RANK: Record<DataScope, number> = { ALL: 5, CAMPUS: 4, OWN_CLASSES: 3, CHILDREN: 2, SELF: 1 };

/**
 * Central authorization helper. Every service that reads or writes
 * tenant data asks AccessService for the row filter or an assertion, so
 * campus isolation, teacher-only-own-classes, student-self and
 * parent-children rules are enforced in ONE place on the backend.
 */
@Injectable()
export class AccessService {
  constructor(private prisma: PrismaService) {}

  async buildContext(userId: string, sessionId: string): Promise<AccessContext | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
        student: { select: { id: true } },
        guardian: { select: { id: true, students: { select: { studentId: true } } } },
        employee: { select: { id: true, teacher: { select: { id: true } } } },
      },
    });
    if (!user || user.deletedAt || user.status !== 'ACTIVE') return null;
    const perms = new Set<string>();
    let scope: DataScope = 'SELF';
    let allCampuses = false;
    const campusIds = new Set<string>();
    for (const ur of user.roles) {
      for (const rp of ur.role.permissions) perms.add(rp.permission.code);
      const s = ur.role.dataScope as DataScope;
      if (SCOPE_RANK[s] > SCOPE_RANK[scope]) scope = s;
      if (ur.campusId === null) allCampuses = true;
      else campusIds.add(ur.campusId);
    }
    return {
      userId: user.id,
      sessionId,
      institutionId: user.institutionId,
      email: user.email,
      fullName: user.fullName,
      roles: user.roles.map((r) => r.role.code),
      permissions: perms,
      scope,
      campusIds: allCampuses ? 'ALL' : [...campusIds],
      studentId: user.student?.id ?? null,
      guardianId: user.guardian?.id ?? null,
      employeeId: user.employee?.id ?? null,
      teacherId: user.employee?.teacher?.id ?? null,
      childStudentIds: user.guardian?.students.map((s) => s.studentId) ?? [],
      twoFactorEnabled: user.twoFactorEnabled,
      locale: user.locale,
    };
  }

  can(ctx: AccessContext, perm: string) {
    return ctx.permissions.has(perm);
  }

  require(ctx: AccessContext, perm: string) {
    if (!ctx.permissions.has(perm)) throw forbidden(`Missing permission ${perm}`);
  }

  /** Campus filter for models that have a campusId column. */
  campusWhere(ctx: AccessContext, field = 'campusId'): Record<string, unknown> {
    if (ctx.campusIds === 'ALL') return {};
    return { [field]: { in: ctx.campusIds } };
  }

  hasCampus(ctx: AccessContext, campusId: string | null | undefined): boolean {
    if (!campusId) return ctx.campusIds === 'ALL';
    return ctx.campusIds === 'ALL' || ctx.campusIds.includes(campusId);
  }

  assertCampus(ctx: AccessContext, campusId: string | null | undefined) {
    if (!this.hasCampus(ctx, campusId)) throw forbidden('You are not authorised for this campus');
  }

  async currentSessionId(institutionId: string): Promise<string | null> {
    const s = await this.prisma.academicSession.findFirst({ where: { institutionId, isCurrent: true }, select: { id: true } });
    return s?.id ?? null;
  }

  /** Sections a teacher is assigned to in the current session (subject or class teacher). */
  async teacherSectionIds(ctx: AccessContext, sessionId?: string): Promise<string[]> {
    if (!ctx.teacherId) return [];
    const sid = sessionId ?? (await this.currentSessionId(ctx.institutionId));
    const rows = await this.prisma.teacherAssignment.findMany({
      where: { teacherId: ctx.teacherId, ...(sid ? { sessionId: sid } : {}) },
      select: { sectionId: true },
      distinct: ['sectionId'],
    });
    return rows.map((r) => r.sectionId);
  }

  async teacherTeaches(ctx: AccessContext, sectionId: string, subjectId?: string | null): Promise<boolean> {
    if (!ctx.teacherId) return false;
    const n = await this.prisma.teacherAssignment.count({
      where: {
        teacherId: ctx.teacherId,
        sectionId,
        // subject-specific work (marks, subject attendance, LMS) requires that exact subject;
        // section-wide work (daily attendance, viewing the class) accepts any assignment incl. class teacher
        ...(subjectId ? { subjectId } : {}),
      },
    });
    return n > 0;
  }

  /** Row filter for Student queries according to the caller's data scope. */
  async studentWhere(ctx: AccessContext): Promise<Prisma.StudentWhereInput> {
    const base: Prisma.StudentWhereInput = { institutionId: ctx.institutionId, deletedAt: null };
    switch (ctx.scope) {
      case 'ALL':
        return base;
      case 'CAMPUS':
        return { ...base, ...(this.campusWhere(ctx) as Prisma.StudentWhereInput) };
      case 'OWN_CLASSES': {
        const sections = await this.teacherSectionIds(ctx);
        return { ...base, enrollments: { some: { sectionId: { in: sections }, status: 'ACTIVE' } } };
      }
      case 'CHILDREN':
        return { ...base, id: { in: ctx.childStudentIds } };
      case 'SELF':
      default:
        return { ...base, id: ctx.studentId ?? '00000000-0000-0000-0000-000000000000' };
    }
  }

  async assertStudent(ctx: AccessContext, studentId: string): Promise<void> {
    const where = await this.studentWhere(ctx);
    const n = await this.prisma.student.count({ where: { AND: [where, { id: studentId }] } });
    if (!n) {
      const exists = await this.prisma.student.count({ where: { id: studentId, institutionId: ctx.institutionId } });
      throw exists ? forbidden('You are not authorised to access this student') : notFound('Student');
    }
  }

  /** Section access: campus scope for staff, assignment for teachers, read-only enrollment for self/children. */
  async assertSection(ctx: AccessContext, sectionId: string, opts: { subjectId?: string | null; write?: boolean } = {}) {
    const section = await this.prisma.section.findUnique({ where: { id: sectionId }, select: { campusId: true, class: { select: { institutionId: true } } } });
    if (!section || section.class.institutionId !== ctx.institutionId) throw notFound('Section');
    if (ctx.scope === 'ALL') return section;
    if (ctx.scope === 'CAMPUS') {
      this.assertCampus(ctx, section.campusId);
      return section;
    }
    if (ctx.scope === 'OWN_CLASSES') {
      if (!(await this.teacherTeaches(ctx, sectionId, opts.subjectId))) throw forbidden('You are not assigned to this class/subject');
      return section;
    }
    if (opts.write) throw forbidden();
    const ids = ctx.scope === 'SELF' ? [ctx.studentId] : ctx.childStudentIds;
    const n = await this.prisma.enrollment.count({ where: { sectionId, studentId: { in: ids.filter(Boolean) as string[] }, status: 'ACTIVE' } });
    if (!n) throw forbidden();
    return section;
  }
}

@Global()
@Module({ providers: [AccessService], exports: [AccessService] })
export class AccessModule {}
