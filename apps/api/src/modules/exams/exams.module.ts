import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ExamStatus } from '@prisma/client';
import { z } from 'zod';
import { examinationSchema, examScheduleSchema, gradingScaleSchema, isoDate, marksEntrySchema, marksStr, uuid } from '@edusphere/validation';
import { AccessContext } from '../../common/access.service';
import { CurrentUser, Permissions, Public } from '../../common/auth.decorators';
import { ZodPipe } from '../../common/http';
import { ExamsService } from './exams.service';
import { PublicSiteService, WebsiteModule } from '../website/website.module';

@ApiTags('Examinations & Results')
@Controller()
export class ExamsController {
  constructor(private svc: ExamsService, private site: PublicSiteService) {}

  @Get('grading-scales') @Permissions('exams:read')
  scales(@CurrentUser() ctx: AccessContext) { return this.svc.scales(ctx); }

  @Post('grading-scales') @Permissions('exams:create')
  createScale(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(gradingScaleSchema)) b: z.infer<typeof gradingScaleSchema>) { return this.svc.saveScale(ctx, b); }

  @Put('grading-scales/:id') @Permissions('exams:update')
  updateScale(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(gradingScaleSchema)) b: z.infer<typeof gradingScaleSchema>) { return this.svc.saveScale(ctx, b, id); }

  @Get('examinations') @Permissions('exams:read')
  list(@CurrentUser() ctx: AccessContext, @Query('sessionId') sessionId?: string, @Query('campusId') campusId?: string, @Query('status') status?: ExamStatus) { return this.svc.list(ctx, { sessionId, campusId, status }); }

  @Post('examinations') @Permissions('exams:create')
  create(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(examinationSchema)) b: z.infer<typeof examinationSchema>) { return this.svc.create(ctx, b); }

  @Get('examinations/:id') @Permissions('exams:read')
  get(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(ctx, id); }

  @Post('examinations/:id/status') @Permissions('exams:update')
  status(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ status: z.nativeEnum(ExamStatus) }))) b: { status: ExamStatus }) { return this.svc.setStatus(ctx, id, b.status); }

  @Post('examinations/:id/schedules') @Permissions('exams:update')
  addSchedule(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(examScheduleSchema)) b: z.infer<typeof examScheduleSchema>) { return this.svc.addSchedule(ctx, id, b); }

  @Delete('exam-schedules/:id') @Permissions('exams:update')
  removeSchedule(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.removeSchedule(ctx, id); }

  @Get('examinations/:id/date-sheet.pdf') @Permissions('exams:read')
  dateSheet(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.dateSheetPdf(ctx, id); }

  @Get('examinations/:id/roll-slips.pdf') @Permissions('exams:read')
  slips(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Query('sectionId', ParseUUIDPipe) sectionId: string) { return this.svc.rollNumberSlips(ctx, id, sectionId); }

  @Post('exam-schedules/:id/seating') @Permissions('exams:assign')
  seating(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ roomIds: z.array(uuid).min(1) }))) b: { roomIds: string[] }) { return this.svc.generateSeating(ctx, id, b.roomIds); }

  @Post('exam-schedules/:id/invigilators') @Permissions('exams:assign')
  invigilator(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ classroomId: uuid, employeeId: uuid }))) b: { classroomId: string; employeeId: string }) { return this.svc.assignInvigilator(ctx, id, b); }

  @Get('marks/sheet') @Permissions('results:read')
  sheet(@CurrentUser() ctx: AccessContext, @Query('examScheduleId', ParseUUIDPipe) sid: string, @Query('sectionId', ParseUUIDPipe) sec: string, @Query('component') component = 'THEORY') { return this.svc.marksSheet(ctx, sid, sec, component); }

  @Post('marks') @Permissions('results:create')
  @ApiOperation({ summary: 'Enter/update marks (assigned teachers only, while exam is in MARKS_ENTRY). Changes are versioned.' })
  marks(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(marksEntrySchema)) b: z.infer<typeof marksEntrySchema>) { return this.svc.enterMarks(ctx, b); }

  @Post('marks/import') @Permissions('results:import')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  importMarks(@CurrentUser() ctx: AccessContext, @UploadedFile() file: Express.Multer.File, @Query(new ZodPipe(z.object({ examScheduleId: uuid, sectionId: uuid, component: z.enum(['THEORY', 'PRACTICAL']).default('THEORY') }))) q: never) {
    return this.svc.importMarks(ctx, file, q);
  }

  @Post('marks/verify') @Permissions('results:approve')
  verify(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ examScheduleId: uuid, sectionId: uuid }))) b: { examScheduleId: string; sectionId: string }) { return this.svc.verifyMarks(ctx, b.examScheduleId, b.sectionId); }

  @Put('marks/:id/correction') @Permissions('results:approve')
  correct(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ obtained: marksStr.nullable(), isAbsent: z.boolean().default(false), reason: z.string().min(5).max(300) }))) b: never) { return this.svc.correctMark(ctx, id, b); }

  @Get('marks/history') @Permissions('results:approve')
  history(@CurrentUser() ctx: AccessContext, @Query('studentId', ParseUUIDPipe) s: string, @Query('examinationId', ParseUUIDPipe) e: string) { return this.svc.markHistory(ctx, s, e); }

  @Post('examinations/:id/results/compute') @Permissions('results:update')
  compute(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.computeResults(ctx, id); }

  @Post('examinations/:id/results/publish') @Permissions('results:publish')
  publish(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ note: z.string().max(300).optional() }))) b: { note?: string }) { return this.svc.publish(ctx, id, b.note); }

  @Post('examinations/:id/results/unpublish') @Permissions('results:publish')
  unpublish(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ reason: z.string().min(5).max(300) }))) b: { reason: string }) { return this.svc.unpublish(ctx, id, b.reason); }

  @Get('examinations/:id/results') @Permissions('results:read')
  results(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Query('sectionId') sectionId?: string) { return this.svc.examResults(ctx, id, sectionId); }

  @Get('examinations/:id/summary') @Permissions('results:read')
  summary(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.summary(ctx, id); }

  @Get('students/:id/results') @Permissions('results:read')
  studentResults(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.studentResults(ctx, id); }

  @Get('students/:id/transcript.pdf') @Permissions('results:read')
  transcript(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.transcript(ctx, id); }

  @Get('results/:id/card.pdf') @Permissions('results:read')
  card(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.resultCard(ctx, id); }

  @Post('result-items/:id/recheck') @Permissions('results:read')
  recheck(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ reason: z.string().min(5).max(500) }))) b: { reason: string }) { return this.svc.applyRecheck(ctx, id, b.reason); }

  @Get('rechecks') @Permissions('results:approve')
  rechecks(@CurrentUser() ctx: AccessContext) { return this.svc.rechecks(ctx); }

  @Post('rechecks/:id/decision') @Permissions('results:approve')
  decide(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ approve: z.boolean(), outcome: z.string().min(3).max(500) }))) b: { approve: boolean; outcome: string }) { return this.svc.decideRecheck(ctx, id, b); }

  @Public() @Get('public/results/verify/:code')
  verifyResult(@Param('code') code: string) { return this.svc.verifyResult(code.slice(0, 40)); }

  @Public() @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post('public/results/lookup') @HttpCode(200)
  async lookup(@Body(new ZodPipe(z.object({ registrationNo: z.string().trim().min(3).max(40), dateOfBirth: isoDate, examinationId: uuid.optional() }))) b: { registrationNo: string; dateOfBirth: string; examinationId?: string }) {
    return this.svc.publicLookup(await this.site.institutionId(), b.registrationNo, b.dateOfBirth, b.examinationId);
  }
}

@Module({ imports: [WebsiteModule], controllers: [ExamsController], providers: [ExamsService], exports: [ExamsService] })
export class ExamsModule {}
