import { Body, Controller, Delete, Get, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Weekday } from '@prisma/client';
import { z } from 'zod';
import { Day, findClashes, generateTimetable, TTAssignment, TTInput, uuid } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService, SettingsService } from '../../common/platform.services';
import { ExportService } from '../../common/export.service';
import { conflict, DomainError, notFound, ZodPipe } from '../../common/http';

const ALL_DAYS: Day[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const slotSchema = z.object({ day: z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']), periodNo: z.number().int().min(1).max(16), subjectId: uuid, teacherId: uuid.nullable().optional(), classroomId: uuid.nullable().optional() });

@Injectable()
export class TimetableService {
  constructor(private prisma: PrismaService, private access: AccessService, private audit: AuditService, private settings: SettingsService, private exporter: ExportService) {}

  private async periodsFor(shiftId: string | null, offDays: string[]) {
    const defs = shiftId ? await this.prisma.periodDefinition.findMany({ where: { shiftId }, orderBy: { periodNo: 'asc' } }) : [];
    const days = ALL_DAYS.filter((d) => !offDays.includes(d));
    const out: Partial<Record<Day, number[]>> = {};
    for (const d of days) {
      const specific = defs.filter((p) => p.day === d);
      const use = specific.length ? specific : defs.filter((p) => p.day === null);
      out[d] = use.filter((p) => !p.isBreak).map((p) => p.periodNo);
    }
    return { days, periods: out, defs };
  }

  /** Builds solver input from the database and either saves draft timetables or reports conflicts. */
  async generate(ctx: AccessContext, b: { campusId: string; sessionId: string; sectionIds?: string[]; dryRun?: boolean }) {
    this.access.assertCampus(ctx, b.campusId);
    const offDays = (await this.settings.get(ctx.institutionId, 'attendance.weeklyOffDays')) as unknown as string[];
    const sections = await this.prisma.section.findMany({
      where: { campusId: b.campusId, isActive: true, ...(b.sectionIds?.length ? { id: { in: b.sectionIds } } : {}) },
      include: { _count: { select: { enrollments: { where: { status: 'ACTIVE', sessionId: b.sessionId } } } } },
    });
    if (!sections.length) throw new DomainError('NO_SECTIONS', 'No active sections found');
    const shiftIds = [...new Set(sections.map((s) => s.shiftId))];
    if (shiftIds.length > 1) throw new DomainError('MIXED_SHIFTS', 'Generate one shift at a time (select sections from the same shift)');
    const { days, periods } = await this.periodsFor(shiftIds[0] ?? null, offDays);
    if (!Object.values(periods).some((p) => p && p.length)) throw new DomainError('NO_PERIODS', 'Define period timings for this shift first');

    const assignments = await this.prisma.teacherAssignment.findMany({ where: { sessionId: b.sessionId, sectionId: { in: sections.map((s) => s.id) }, subjectId: { not: null } } });
    const curriculum = await this.prisma.curriculum.findMany({ where: { classId: { in: [...new Set(sections.map((s) => s.classId))] } }, include: { subject: { select: { name: true } } } });
    const requirements: TTInput['requirements'] = [];
    const missingTeacher: Array<{ sectionId: string; subjectId: string; subject: string }> = [];
    for (const s of sections) {
      for (const c of curriculum.filter((x) => x.classId === s.classId && x.weeklyPeriods > 0)) {
        const a = assignments.find((x) => x.sectionId === s.id && x.subjectId === c.subjectId);
        if (!a) { missingTeacher.push({ sectionId: s.id, subjectId: c.subjectId, subject: c.subject.name }); continue; }
        requirements.push({ sectionId: s.id, subjectId: c.subjectId, teacherId: a.teacherId, periodsPerWeek: c.weeklyPeriods, requiresLab: c.requiresLab });
      }
    }
    const teacherIds = [...new Set(requirements.map((r) => r.teacherId))];
    const [teachers, unavail, rooms, busySlots] = await Promise.all([
      this.prisma.teacher.findMany({ where: { id: { in: teacherIds } } }),
      this.prisma.teacherAvailability.findMany({ where: { teacherId: { in: teacherIds }, available: false } }),
      this.prisma.classroom.findMany({ where: { campusId: b.campusId } }),
      // slots of other sections' published timetables in this session block teachers and rooms
      this.prisma.timetableSlot.findMany({ where: { timetable: { sessionId: b.sessionId, status: 'PUBLISHED', sectionId: { notIn: sections.map((s) => s.id) } } } }),
    ]);
    const input: TTInput = {
      days: days as Day[], periods,
      sections: sections.map((s) => ({ id: s.id, size: Math.max(1, s._count.enrollments || s.capacity), homeRoomId: s.roomId })),
      teachers: teachers.map((t) => ({ id: t.id, maxWeeklyPeriods: t.maxWeeklyPeriods, unavailable: unavail.filter((u) => u.teacherId === t.id).map((u) => ({ day: u.day as Day, period: u.periodNo })) })),
      rooms: rooms.map((r) => ({ id: r.id, capacity: r.capacity, isLab: r.isLab })),
      requirements,
      busy: busySlots.map((x) => ({ day: x.day as Day, period: x.periodNo, teacherId: x.teacherId ?? undefined, roomId: x.classroomId ?? undefined })),
      maxSteps: 400_000, restarts: 10,
    };
    const result = generateTimetable(input);
    const names = await this.names(sections.map((s) => s.id), [...new Set(requirements.map((r) => r.subjectId))], teacherIds);
    const conflicts = [
      ...missingTeacher.map((m) => ({ code: 'NO_TEACHER_ASSIGNED', message: `${m.subject} has no teacher assigned in ${names.section[m.sectionId]}`, sectionId: m.sectionId, subjectId: m.subjectId })),
      ...result.conflicts.map((c) => ({ ...c, sectionName: c.sectionId ? names.section[c.sectionId] : undefined, subjectName: c.subjectId ? names.subject[c.subjectId] : undefined, teacherName: c.teacherId ? names.teacher[c.teacherId] : undefined })),
    ];
    if (!result.ok || missingTeacher.length) {
      // Never save a partial or invalid timetable.
      return { ok: false, saved: false, conflicts, stats: result.stats };
    }
    if (findClashes(result.assignments).length) throw new Error('Solver produced a clash - aborting');
    if (b.dryRun) return { ok: true, saved: false, assignments: result.assignments, stats: result.stats };
    const saved = await this.prisma.tx(async (tx) => {
      const ids: string[] = [];
      for (const s of sections) {
        await tx.timetable.deleteMany({ where: { sessionId: b.sessionId, sectionId: s.id, status: 'DRAFT' } });
        const t = await tx.timetable.create({
          data: { sessionId: b.sessionId, sectionId: s.id, name: `${names.section[s.id]} (auto)`, generatedBy: 'AUTO', slots: { create: result.assignments.filter((a) => a.sectionId === s.id).map((a) => ({ day: a.day as Weekday, periodNo: a.period, subjectId: a.subjectId, teacherId: a.teacherId, classroomId: a.roomId })) } },
        });
        ids.push(t.id);
      }
      return ids;
    });
    await this.audit.log(ctx, { action: 'TIMETABLE_GENERATED', module: 'timetable', campusId: b.campusId, newValues: { sections: sections.length, lessons: result.assignments.length } });
    return { ok: true, saved: true, timetableIds: saved, stats: result.stats };
  }

  private async names(sectionIds: string[], subjectIds: string[], teacherIds: string[]) {
    const [sections, subjects, teachers] = await Promise.all([
      this.prisma.section.findMany({ where: { id: { in: sectionIds } }, include: { class: true } }),
      this.prisma.subject.findMany({ where: { id: { in: subjectIds } } }),
      this.prisma.teacher.findMany({ where: { id: { in: teacherIds } }, include: { employee: true } }),
    ]);
    return {
      section: Object.fromEntries(sections.map((s) => [s.id, `${s.class.name} ${s.name}`])),
      subject: Object.fromEntries(subjects.map((s) => [s.id, s.name])),
      teacher: Object.fromEntries(teachers.map((t) => [t.id, `${t.employee.firstName} ${t.employee.lastName}`])),
    };
  }

  async list(ctx: AccessContext, sessionId: string, campusId?: string) {
    return this.prisma.timetable.findMany({
      where: { sessionId, section: { ...(campusId ? { campusId } : this.access.campusWhere(ctx)) } },
      include: { section: { include: { class: true } }, _count: { select: { slots: true } } }, orderBy: [{ section: { class: { sequence: 'asc' } } }, { section: { name: 'asc' } }],
    });
  }

  async get(ctx: AccessContext, id: string) {
    const t = await this.prisma.timetable.findUnique({ where: { id }, include: { section: { include: { class: true } }, slots: { orderBy: [{ day: 'asc' }, { periodNo: 'asc' }] } } });
    if (!t) throw notFound('Timetable');
    await this.access.assertSection(ctx, t.sectionId);
    const n = await this.names([t.sectionId], [...new Set(t.slots.map((s) => s.subjectId))], [...new Set(t.slots.flatMap((s) => [s.teacherId, s.substituteTeacherId]).filter(Boolean) as string[])]);
    const rooms = await this.prisma.classroom.findMany({ where: { id: { in: t.slots.map((s) => s.classroomId).filter(Boolean) as string[] } } });
    const offDays = (await this.settings.get(ctx.institutionId, 'attendance.weeklyOffDays')) as unknown as string[];
    const { defs } = await this.periodsFor(t.section.shiftId, offDays);
    return {
      ...t, periods: defs,
      slots: t.slots.map((s) => ({ ...s, subjectName: n.subject[s.subjectId], teacherName: s.teacherId ? n.teacher[s.teacherId] : null, substituteName: s.substituteTeacherId ? n.teacher[s.substituteTeacherId] : null, roomName: rooms.find((r) => r.id === s.classroomId)?.code ?? null })),
    };
  }

  /** Manual create/edit of a slot (drag & drop). Rejects any teacher/room/section clash in the session. */
  async setSlot(ctx: AccessContext, timetableId: string, b: z.infer<typeof slotSchema>) {
    const t = await this.prisma.timetable.findUnique({ where: { id: timetableId } });
    if (!t) throw notFound('Timetable');
    await this.access.assertSection(ctx, t.sectionId, { write: true });
    const clashes = await this.prisma.timetableSlot.findMany({
      where: {
        day: b.day, periodNo: b.periodNo, timetable: { sessionId: t.sessionId, status: { in: ['DRAFT', 'PUBLISHED'] } }, timetableId: { not: timetableId },
        OR: [...(b.teacherId ? [{ teacherId: b.teacherId }, { substituteTeacherId: b.teacherId }] : []), ...(b.classroomId ? [{ classroomId: b.classroomId }] : [])],
      },
      include: { timetable: { include: { section: { include: { class: true } } } } },
    });
    if (clashes.length) {
      const c = clashes[0];
      const what = b.teacherId && (c.teacherId === b.teacherId || c.substituteTeacherId === b.teacherId) ? 'Teacher' : 'Room';
      throw new DomainError('TIMETABLE_CLASH', `${what} is already booked on ${b.day} period ${b.periodNo} (${c.timetable.section.class.name} ${c.timetable.section.name})`, 409);
    }
    if (b.teacherId) {
      const unavailable = await this.prisma.teacherAvailability.findFirst({ where: { teacherId: b.teacherId, day: b.day, periodNo: b.periodNo, available: false } });
      if (unavailable) throw new DomainError('TEACHER_UNAVAILABLE', 'The teacher is marked unavailable for this period', 409);
    }
    const r = await this.prisma.timetableSlot.upsert({
      where: { timetableId_day_periodNo: { timetableId, day: b.day, periodNo: b.periodNo } },
      create: { timetableId, day: b.day, periodNo: b.periodNo, subjectId: b.subjectId, teacherId: b.teacherId ?? null, classroomId: b.classroomId ?? null },
      update: { subjectId: b.subjectId, teacherId: b.teacherId ?? null, classroomId: b.classroomId ?? null },
    });
    await this.audit.log(ctx, { action: 'TIMETABLE_SLOT', module: 'timetable', recordId: timetableId, newValues: b });
    return r;
  }

  async moveSlot(ctx: AccessContext, timetableId: string, b: { fromDay: Weekday; fromPeriod: number; toDay: Weekday; toPeriod: number }) {
    const slot = await this.prisma.timetableSlot.findUnique({ where: { timetableId_day_periodNo: { timetableId, day: b.fromDay, periodNo: b.fromPeriod } } });
    if (!slot) throw notFound('Slot');
    const target = await this.prisma.timetableSlot.findUnique({ where: { timetableId_day_periodNo: { timetableId, day: b.toDay, periodNo: b.toPeriod } } });
    if (target) throw conflict('The target period is not empty');
    await this.prisma.timetableSlot.delete({ where: { id: slot.id } });
    try {
      return await this.setSlot(ctx, timetableId, { day: b.toDay, periodNo: b.toPeriod, subjectId: slot.subjectId, teacherId: slot.teacherId, classroomId: slot.classroomId });
    } catch (e) {
      await this.prisma.timetableSlot.create({ data: { timetableId, day: slot.day, periodNo: slot.periodNo, subjectId: slot.subjectId, teacherId: slot.teacherId, classroomId: slot.classroomId } });
      throw e;
    }
  }

  async removeSlot(ctx: AccessContext, timetableId: string, day: Weekday, periodNo: number) {
    const t = await this.prisma.timetable.findUnique({ where: { id: timetableId } });
    if (!t) throw notFound('Timetable');
    await this.access.assertSection(ctx, t.sectionId, { write: true });
    await this.prisma.timetableSlot.deleteMany({ where: { timetableId, day, periodNo } });
    return { removed: true };
  }

  async substitute(ctx: AccessContext, slotId: string, teacherId: string | null) {
    const s = await this.prisma.timetableSlot.findUnique({ where: { id: slotId }, include: { timetable: true } });
    if (!s) throw notFound('Slot');
    await this.access.assertSection(ctx, s.timetable.sectionId, { write: true });
    if (teacherId) {
      const busy = await this.prisma.timetableSlot.count({ where: { day: s.day, periodNo: s.periodNo, timetable: { sessionId: s.timetable.sessionId, status: 'PUBLISHED' }, OR: [{ teacherId }, { substituteTeacherId: teacherId }] } });
      if (busy) throw new DomainError('TIMETABLE_CLASH', 'The substitute teacher is busy in this period', 409);
    }
    return this.prisma.timetableSlot.update({ where: { id: slotId }, data: { substituteTeacherId: teacherId } });
  }

  async publish(ctx: AccessContext, id: string) {
    const t = await this.prisma.timetable.findUnique({ where: { id }, include: { slots: true } });
    if (!t) throw notFound('Timetable');
    await this.access.assertSection(ctx, t.sectionId, { write: true });
    // final cross-check against all published timetables in the session
    const others = await this.prisma.timetableSlot.findMany({ where: { timetable: { sessionId: t.sessionId, status: 'PUBLISHED', sectionId: { not: t.sectionId } } }, include: { timetable: true } });
    const all: TTAssignment[] = [...others, ...t.slots].map((s) => ({ sectionId: (s as { timetable?: { sectionId: string } }).timetable?.sectionId ?? t.sectionId, subjectId: s.subjectId, teacherId: s.teacherId ?? '', roomId: s.classroomId ?? '', day: s.day as Day, period: s.periodNo }));
    const clashes = findClashes(all);
    if (clashes.length) throw new DomainError('TIMETABLE_CLASH', 'Cannot publish: clashes with published timetables', 409, clashes);
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.timetable.updateMany({ where: { sessionId: t.sessionId, sectionId: t.sectionId, status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      return tx.timetable.update({ where: { id }, data: { status: 'PUBLISHED' } });
    });
    await this.audit.log(ctx, { action: 'TIMETABLE_PUBLISHED', module: 'timetable', recordId: id });
    return r;
  }

  /** Teacher or room view of published timetables. */
  async view(ctx: AccessContext, kind: 'teacher' | 'room' | 'section', id: string, sessionId: string) {
    if (kind === 'teacher' && ctx.scope === 'OWN_CLASSES' && ctx.teacherId !== id) throw new DomainError('FORBIDDEN', 'You can view only your own timetable', 403);
    if (kind === 'section') await this.access.assertSection(ctx, id);
    const where = kind === 'teacher' ? { OR: [{ teacherId: id }, { substituteTeacherId: id }] } : kind === 'room' ? { classroomId: id } : { timetable: { sectionId: id } };
    const slots = await this.prisma.timetableSlot.findMany({ where: { ...where, timetable: { sessionId, status: 'PUBLISHED', ...(kind === 'section' ? { sectionId: id } : {}) } }, include: { timetable: { include: { section: { include: { class: true } } } } }, orderBy: [{ day: 'asc' }, { periodNo: 'asc' }] });
    const n = await this.names([], [...new Set(slots.map((s) => s.subjectId))], [...new Set(slots.map((s) => s.teacherId).filter(Boolean) as string[])]);
    const rooms = await this.prisma.classroom.findMany({ where: { id: { in: slots.map((s) => s.classroomId).filter(Boolean) as string[] } } });
    return slots.map((s) => ({ id: s.id, day: s.day, periodNo: s.periodNo, subjectName: n.subject[s.subjectId], teacherName: s.teacherId ? n.teacher[s.teacherId] : null, section: `${s.timetable.section.class.name} ${s.timetable.section.name}`, room: rooms.find((r) => r.id === s.classroomId)?.code ?? null, isSubstitute: s.substituteTeacherId === id }));
  }

  async pdf(ctx: AccessContext, id: string) {
    const t = await this.get(ctx, id);
    const brand = await this.exporter.branding(ctx.institutionId);
    const days = [...new Set(t.periods.map((p) => p.day).filter(Boolean))].length ? ALL_DAYS : ALL_DAYS;
    const usedDays = days.filter((d) => t.slots.some((s) => s.day === d));
    const periodNos = [...new Set(t.periods.map((p) => p.periodNo))].sort((a, b) => a - b);
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      this.exporter.letterhead(doc, brand);
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#111').text(`Timetable — ${t.section.class.name} ${t.section.name}`, { align: 'center' }).moveDown(0.5);
      const x0 = 36;
      const w = doc.page.width - 72;
      const cw = (w - 50) / Math.max(1, periodNos.length);
      let y = doc.y;
      doc.rect(x0, y, w, 18).fill(brand.primary).fillColor('#fff').fontSize(7.5);
      doc.text('Day', x0 + 4, y + 5, { width: 46 });
      periodNos.forEach((p, i) => {
        const def = t.periods.find((d) => d.periodNo === p && d.day === null) ?? t.periods.find((d) => d.periodNo === p);
        doc.text(def?.isBreak ? 'Break' : `P${p} ${def ? def.startTime : ''}`, x0 + 50 + i * cw, y + 5, { width: cw - 2, align: 'center' });
      });
      y += 20;
      doc.fillColor('#111');
      for (const d of usedDays) {
        doc.rect(x0, y, w, 34).strokeColor('#ddd').stroke();
        doc.font('Helvetica-Bold').fontSize(8).text(d, x0 + 4, y + 12);
        periodNos.forEach((p, i) => {
          const s = t.slots.find((x) => x.day === d && x.periodNo === p);
          if (s) doc.font('Helvetica-Bold').fontSize(7).text(s.subjectName ?? '', x0 + 50 + i * cw, y + 4, { width: cw - 4, align: 'center' }).font('Helvetica').fontSize(6).text(`${s.teacherName ?? ''}${s.roomName ? ' · ' + s.roomName : ''}`, { width: cw - 4, align: 'center' });
        });
        y += 34;
      }
    }, { size: 'A4', layout: 'landscape', margin: 36 });
    return this.exporter.pdfFile(pdf, `timetable-${t.section.class.name}-${t.section.name}`);
  }

  async setAvailability(ctx: AccessContext, teacherId: string, b: Array<{ day: Weekday; periodNo: number; available: boolean }>) {
    const t = await this.prisma.teacher.findFirst({ where: { id: teacherId, employee: { institutionId: ctx.institutionId } }, include: { employee: true } });
    if (!t) throw notFound('Teacher');
    if (!(ctx.teacherId === teacherId)) this.access.assertCampus(ctx, t.employee.campusId);
    await this.prisma.$transaction([
      this.prisma.teacherAvailability.deleteMany({ where: { teacherId } }),
      this.prisma.teacherAvailability.createMany({ data: b.filter((x) => !x.available).map((x) => ({ teacherId, day: x.day, periodNo: x.periodNo, available: false })) }),
    ]);
    return this.prisma.teacherAvailability.findMany({ where: { teacherId } });
  }
}

@ApiTags('Timetable')
@Controller('timetables')
export class TimetableController {
  constructor(private svc: TimetableService) {}

  @Post('generate') @Permissions('timetable:create')
  @ApiOperation({ summary: 'Constraint-based automatic generation. Returns conflicts (and saves nothing) when no valid timetable exists.' })
  generate(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ campusId: uuid, sessionId: uuid, sectionIds: z.array(uuid).optional(), dryRun: z.boolean().default(false) }))) b: never) { return this.svc.generate(ctx, b); }

  @Get() @Permissions('timetable:read')
  list(@CurrentUser() ctx: AccessContext, @Query('sessionId', ParseUUIDPipe) sessionId: string, @Query('campusId') campusId?: string) { return this.svc.list(ctx, sessionId, campusId); }

  @Get('view/:kind/:id') @Permissions('timetable:read')
  view(@CurrentUser() ctx: AccessContext, @Param('kind', new ZodPipe(z.enum(['teacher', 'room', 'section']))) kind: 'teacher' | 'room' | 'section', @Param('id', ParseUUIDPipe) id: string, @Query('sessionId', ParseUUIDPipe) sessionId: string) {
    return this.svc.view(ctx, kind, id, sessionId);
  }

  @Put('teachers/:teacherId/availability') @Permissions('timetable:update')
  availability(@CurrentUser() ctx: AccessContext, @Param('teacherId', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ slots: z.array(z.object({ day: z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']), periodNo: z.number().int(), available: z.boolean() })) }))) b: { slots: Array<{ day: Weekday; periodNo: number; available: boolean }> }) {
    return this.svc.setAvailability(ctx, id, b.slots);
  }

  @Get(':id') @Permissions('timetable:read')
  get(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(ctx, id); }

  @Get(':id/pdf') @Permissions('timetable:print')
  pdf(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.pdf(ctx, id); }

  @Put(':id/slots') @Permissions('timetable:update')
  slot(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(slotSchema)) b: z.infer<typeof slotSchema>) { return this.svc.setSlot(ctx, id, b); }

  @Post(':id/slots/move') @Permissions('timetable:update')
  move(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ fromDay: z.nativeEnum(Weekday), fromPeriod: z.number().int(), toDay: z.nativeEnum(Weekday), toPeriod: z.number().int() }))) b: never) { return this.svc.moveSlot(ctx, id, b); }

  @Delete(':id/slots/:day/:period') @Permissions('timetable:update')
  remove(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Param('day', new ZodPipe(z.nativeEnum(Weekday))) day: Weekday, @Param('period', new ZodPipe(z.coerce.number().int())) period: number) { return this.svc.removeSlot(ctx, id, day, period); }

  @Put('slots/:slotId/substitute') @Permissions('timetable:assign')
  substitute(@CurrentUser() ctx: AccessContext, @Param('slotId', ParseUUIDPipe) slotId: string, @Body(new ZodPipe(z.object({ teacherId: uuid.nullable() }))) b: { teacherId: string | null }) { return this.svc.substitute(ctx, slotId, b.teacherId); }

  @Post(':id/publish') @Permissions('timetable:publish')
  publish(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.publish(ctx, id); }
}

@Module({ controllers: [TimetableController], providers: [TimetableService] })
export class TimetableModule {}
