import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  guardianInput, isoDate, paginationQuery, promotionSchema, statusChangeSchema, studentCreateSchema, studentSelfUpdateSchema, studentUpdateSchema, transferSchema, uuid,
} from '@edusphere/validation';
import { AccessContext } from '../../common/access.service';
import { CurrentUser, Permissions, Public } from '../../common/auth.decorators';
import { ZodPipe } from '../../common/http';
import { StudentsService } from './students.service';

const listQ = paginationQuery.extend({
  classId: uuid.optional(), sectionId: uuid.optional(), programId: uuid.optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'WITHDRAWN', 'GRADUATED', 'ALUMNI']).optional(), gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  format: z.enum(['csv', 'xlsx', 'pdf']).optional(),
});

@ApiTags('Students')
@Controller('students')
export class StudentsController {
  constructor(private svc: StudentsService) {}

  @Get() @Permissions('students:read')
  list(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(listQ)) q: z.infer<typeof listQ>) { return this.svc.list(ctx, q); }

  @Get('export') @Permissions('students:export')
  export(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(listQ)) q: z.infer<typeof listQ>) { return this.svc.exportList(ctx, q, q.format ?? 'csv'); }

  @Post('import') @Permissions('students:import')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  import(@CurrentUser() ctx: AccessContext, @UploadedFile() file: Express.Multer.File, @Query(new ZodPipe(z.object({ campusId: uuid, sessionId: uuid, dryRun: z.enum(['true', 'false']).default('true').transform((v) => v === 'true') }))) q: { campusId: string; sessionId: string; dryRun: boolean }) {
    return this.svc.import(ctx, file, q);
  }

  @Post() @Permissions('students:create')
  create(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(studentCreateSchema)) b: z.infer<typeof studentCreateSchema>) { return this.svc.create(ctx, b); }

  @Post('promotions') @Permissions('students:update')
  promote(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(promotionSchema)) b: z.infer<typeof promotionSchema>) { return this.svc.promote(ctx, b); }

  @Patch('me') @Permissions('students:read')
  self(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(studentSelfUpdateSchema)) b: z.infer<typeof studentSelfUpdateSchema>) { return this.svc.selfUpdate(ctx, b); }

  @Public()
  @Get('verify/:token')
  verify(@Param('token', ParseUUIDPipe) token: string) { return this.svc.verifyQr(token); }

  @Get(':id') @Permissions('students:read')
  get(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.profile(ctx, id); }

  @Patch(':id') @Permissions('students:update')
  update(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(studentUpdateSchema)) b: z.infer<typeof studentUpdateSchema>) { return this.svc.update(ctx, id, b); }

  @Post(':id/status') @Permissions('students:update')
  status(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(statusChangeSchema)) b: z.infer<typeof statusChangeSchema>) { return this.svc.changeStatus(ctx, id, b); }

  @Post(':id/transfer') @Permissions('students:update')
  transfer(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(transferSchema)) b: z.infer<typeof transferSchema>) { return this.svc.transfer(ctx, id, b); }

  @Post(':id/guardians') @Permissions('guardians:create')
  addGuardian(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(guardianInput)) b: z.infer<typeof guardianInput>) { return this.svc.addGuardian(ctx, id, b); }

  @Delete(':id/guardians/:guardianId') @Permissions('guardians:delete')
  removeGuardian(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Param('guardianId', ParseUUIDPipe) gid: string) { return this.svc.removeGuardian(ctx, id, gid); }

  @Post(':id/documents') @Permissions('students:update')
  document(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ type: z.string().min(2).max(40), title: z.string().min(2).max(150), fileId: uuid }))) b: { type: string; title: string; fileId: string }) {
    return this.svc.addDocument(ctx, id, b);
  }

  @Post(':id/medical') @Permissions('students:update')
  medical(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ recordDate: isoDate, condition: z.string().min(2).max(150), notes: z.string().max(5000).optional(), allergies: z.string().max(300).optional() }))) b: never) {
    return this.svc.addMedical(ctx, id, b);
  }

  @Post(':id/disciplinary') @Permissions('students:update')
  disciplinary(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ incidentDate: isoDate, category: z.string().min(2).max(60), description: z.string().min(5).max(3000), actionTaken: z.string().max(1000).optional(), notifyParent: z.boolean().default(true) }))) b: never) {
    return this.svc.addDisciplinary(ctx, id, b);
  }

  @Get(':id/id-card.pdf') @Permissions('students:print')
  idCard(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.idCard(ctx, id); }

  @Patch(':id/photo') @Permissions('students:update')
  async photo(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ fileId: uuid }))) b: { fileId: string }) {
    return this.svc.update(ctx, id, { photoFileId: b.fileId } as never);
  }
}

@Module({ controllers: [StudentsController], providers: [StudentsService], exports: [StudentsService] })
export class StudentsModule {}
