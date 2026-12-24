import {
  Body, Controller, Delete, Get, Patch, Module, Param, ParseUUIDPipe, Post, Put, Query, Res, UploadedFile, UseInterceptors, Injectable, StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { paginationQuery } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions, Public } from '../../common/auth.decorators';
import { AuditService, SETTING_DEFAULTS, SettingsService } from '../../common/platform.services';
import { DocumentTypes, StorageService, IMAGE_TYPES, DOCUMENT_TYPES, imageSize } from './storage-reexport';
import { DomainError, forbidden, notFound, paged, ZodPipe } from '../../common/http';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const optStr = (n: number) => z.string().trim().max(n).nullable().optional();

export const websiteSettingsSchema = z.object({
  siteName: z.string().min(2).max(150),
  siteNameUr: optStr(150),
  tagline: optStr(200),
  taglineUr: optStr(200),
  logoUrl: optStr(1000),
  faviconUrl: optStr(1000),
  primaryColor: hex,
  secondaryColor: hex,
  accentColor: hex,
  fontHeading: z.enum(['Playfair Display', 'Merriweather', 'Poppins', 'Inter', 'Lora']),
  fontBody: z.enum(['Inter', 'Poppins', 'Open Sans', 'Lato', 'Source Sans 3']),
  phone: optStr(40),
  email: z.string().email().nullable().optional(),
  address: optStr(300),
  addressUr: optStr(300),
  whatsapp: optStr(20),
  mapEmbedUrl: z.string().url().refine((u) => u.startsWith('https://www.google.com/maps/embed'), 'Use a Google Maps embed URL').nullable().optional(),
  latitude: z.union([z.string(), z.number()]).transform(String).nullable().optional(),
  longitude: z.union([z.string(), z.number()]).transform(String).nullable().optional(),
  socialLinks: z.record(z.string().url()).nullable().optional(),
  footerText: optStr(1000),
  footerTextUr: optStr(1000),
  statsConfig: z.record(z.object({ mode: z.enum(['auto', 'manual', 'hidden']), value: z.number().optional(), label: z.string().optional(), labelUr: z.string().optional() })).nullable().optional(),
  admissionBanner: z.object({ enabled: z.boolean(), title: z.string().max(150), titleUr: z.string().max(150).optional(), subtitle: z.string().max(300).optional(), ctaLabel: z.string().max(40).optional() }).nullable().optional(),
  prospectusUrl: optStr(1000),
  defaultSeo: z.object({ title: z.string().max(70).optional(), description: z.string().max(170).optional(), ogImage: z.string().optional() }).nullable().optional(),
});

const institutionSchema = z.object({
  name: z.string().min(2).max(200),
  nameUr: optStr(200),
  shortName: z.string().min(2).max(20),
  type: z.enum(['SCHOOL', 'COLLEGE', 'SCHOOL_AND_COLLEGE']),
  email: z.string().email().nullable().optional(),
  phone: optStr(40),
  address: optStr(300),
  website: optStr(200),
});

const settingKeys = Object.keys(SETTING_DEFAULTS) as [string, ...string[]];
const pattern = z.string().min(5).max(60).regex(/\{SEQ:[3-8]\}/, 'Must contain a sequence token such as {SEQ:4}').regex(/^[A-Za-z0-9\-/{}:]+$/, 'Letters, digits, - / and tokens only');
const money = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/);
const DAYS = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
/** Value validation per setting key (PUT /settings/:key). */
const SETTING_SCHEMAS: Record<string, z.ZodTypeAny> = {
  'numbering.studentRegNo': pattern, 'numbering.collegeRegNo': pattern, 'numbering.employeeNo': pattern, 'numbering.applicationNo': pattern, 'numbering.challanNo': pattern,
  'numbering.receiptNo': pattern, 'numbering.journalNo': pattern, 'numbering.certificateNo': pattern, 'numbering.ticketNo': pattern,
  'attendance.minimumPercent': z.number().min(0).max(100),
  'attendance.weeklyOffDays': z.array(DAYS).max(3),
  'attendance.excludedStatuses': z.array(z.enum(['HOLIDAY', 'EXCUSED', 'LEAVE'])),
  'fees.lateFine': z.object({ graceDays: z.number().int().min(0).max(90), perDay: money, maxFine: money }),
  'fees.challanBankNote': z.string().max(300),
  'library.finePerDay': money, 'library.maxFine': money,
  'exams.maxSupplementarySubjects': z.number().int().min(0).max(10),
  'security.maxFailedLogins': z.number().int().min(3).max(20),
  'security.lockMinutes': z.number().int().min(1).max(1440),
  'security.sessionIdleDays': z.number().int().min(1).max(90),
  'retention.auditLogDays': z.number().int().min(365).max(3650),
  'retention.loginAttemptsDays': z.number().int().min(30).max(3650),
};

@Injectable()
export class InstitutionService {
  constructor(private prisma: PrismaService, private audit: AuditService, private settings: SettingsService, private storage: StorageService) {}

  institution(ctx: AccessContext) {
    return this.prisma.institution.findUnique({ where: { id: ctx.institutionId } });
  }

  async updateInstitution(ctx: AccessContext, b: z.infer<typeof institutionSchema>) {
    const old = await this.institution(ctx);
    const r = await this.prisma.institution.update({ where: { id: ctx.institutionId }, data: b });
    await this.audit.log(ctx, { action: 'SETTINGS_CHANGE', module: 'settings', recordId: r.id, oldValues: old, newValues: b });
    return r;
  }

  website(ctx: AccessContext) {
    return this.prisma.websiteSetting.findUnique({ where: { institutionId: ctx.institutionId } });
  }

  async updateWebsite(ctx: AccessContext, b: z.infer<typeof websiteSettingsSchema>) {
    const old = await this.website(ctx);
    const data = { ...b, socialLinks: b.socialLinks ?? Prisma.JsonNull, statsConfig: b.statsConfig ?? Prisma.JsonNull, admissionBanner: b.admissionBanner ?? Prisma.JsonNull, defaultSeo: b.defaultSeo ?? Prisma.JsonNull };
    const r = await this.prisma.websiteSetting.upsert({ where: { institutionId: ctx.institutionId }, create: { institutionId: ctx.institutionId, ...data }, update: data });
    await this.audit.log(ctx, { action: 'WEBSITE_SETTINGS_CHANGE', module: 'website', recordId: r.id, oldValues: old, newValues: b });
    return r;
  }

  async updateSetting(ctx: AccessContext, key: string, raw: unknown) {
    const schema = SETTING_SCHEMAS[key];
    if (!schema) throw new DomainError('UNKNOWN_SETTING', 'Unknown setting');
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new DomainError('VALIDATION_ERROR', `${key}: ${parsed.error.issues[0]?.message ?? 'invalid value'}`, 422);
    const value = parsed.data;
    const old = await this.settings.get(ctx.institutionId, key as never);
    const r = await this.settings.set(ctx.institutionId, key, value, ctx.userId);
    await this.audit.log(ctx, { action: 'SETTINGS_CHANGE', module: 'settings', recordId: key, oldValues: { value: old }, newValues: { value } });
    return r;
  }

  async upload(ctx: AccessContext, file: Express.Multer.File, folder: string, visibility: 'PUBLIC' | 'PRIVATE', alt?: string) {
    if (!file) throw new DomainError('NO_FILE', 'No file uploaded');
    const allowed = visibility === 'PUBLIC' ? [...IMAGE_TYPES, 'application/pdf'] : DOCUMENT_TYPES;
    const t = this.storage.validate(file.buffer, file.originalname, allowed);
    const size = IMAGE_TYPES.includes(t.mime) ? imageSize(file.buffer, t.mime) : null;
    const put = await this.storage.put(file.buffer, { folder, ext: t.ext, mime: t.mime, visibility });
    const rec = await this.prisma.mediaFile.create({
      data: {
        institutionId: ctx.institutionId, storageKey: put.key, originalName: file.originalname.slice(0, 200), mimeType: t.mime, sizeBytes: file.size,
        width: size?.width, height: size?.height, alt, visibility, checksum: put.checksum, folder, uploadedById: ctx.userId,
      },
    });
    await this.audit.log(ctx, { action: 'UPLOAD', module: visibility === 'PUBLIC' ? 'website' : 'students', recordId: rec.id, newValues: { name: rec.originalName, folder } });
    return { ...rec, url: visibility === 'PUBLIC' ? this.storage.publicUrl(put.key) : null };
  }

  async media(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { folder?: string }) {
    const where: Prisma.MediaFileWhereInput = {
      institutionId: ctx.institutionId, visibility: 'PUBLIC',
      ...(q.folder ? { folder: q.folder } : {}),
      ...(q.search ? { OR: [{ originalName: { contains: q.search, mode: 'insensitive' } }, { alt: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.mediaFile.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.mediaFile.count({ where }),
    ]);
    return paged(items.map((m) => ({ ...m, url: this.storage.publicUrl(m.storageKey) })), total, q.page, q.pageSize);
  }

  async updateMedia(ctx: AccessContext, id: string, alt: string | null) {
    const f = await this.prisma.mediaFile.findFirst({ where: { id, institutionId: ctx.institutionId, visibility: 'PUBLIC' } });
    if (!f) throw notFound('File');
    return this.prisma.mediaFile.update({ where: { id }, data: { alt } });
  }

  /** Deletes a public website file. Files linked to records (photos, documents, avatars) are refused by the foreign keys. */
  async deleteMedia(ctx: AccessContext, id: string) {
    const f = await this.prisma.mediaFile.findFirst({ where: { id, institutionId: ctx.institutionId, visibility: 'PUBLIC' } });
    if (!f) throw notFound('File');
    try { await this.prisma.mediaFile.delete({ where: { id } }); }
    catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003') throw new DomainError('FILE_IN_USE', 'This file is linked to a record and cannot be deleted'); throw e; }
    await this.storage.remove(f.storageKey);
    await this.audit.log(ctx, { action: 'DELETE', module: 'website', recordId: id, oldValues: { name: f.originalName, key: f.storageKey } });
    return { deleted: true };
  }

  /** Signed, short-lived URL for a private document (permission checked by caller). */
  async privateUrl(ctx: AccessContext, fileId: string) {
    const f = await this.prisma.mediaFile.findFirst({ where: { id: fileId, institutionId: ctx.institutionId } });
    if (!f) throw notFound('File');
    if (f.visibility === 'PRIVATE') {
      // Owner check: students/parents can only open their own documents
      if (['SELF', 'CHILDREN'].includes(ctx.scope)) {
        const ids = ctx.scope === 'SELF' ? [ctx.studentId] : ctx.childStudentIds;
        const linked = await this.prisma.studentDocument.count({ where: { fileId, studentId: { in: ids.filter(Boolean) as string[] } } });
        const own = f.uploadedById === ctx.userId;
        if (!linked && !own) throw forbidden();
      } else if (!ctx.permissions.has('students:read') && !ctx.permissions.has('employees:read') && f.uploadedById !== ctx.userId) {
        throw forbidden();
      }
    }
    return { url: await this.storage.signedUrl(f.storageKey, 300), expiresIn: 300 };
  }
}

const uploadQuery = z.object({ folder: z.string().regex(/^[a-z0-9-]{2,30}$/).default('general'), visibility: z.enum(['PUBLIC', 'PRIVATE']).default('PUBLIC'), alt: z.string().max(200).optional() });

@ApiTags('Settings & Media')
@Controller()
export class SettingsController {
  constructor(private svc: InstitutionService, private settings: SettingsService, private storage: StorageService) {}

  @Get('settings/institution') @Permissions('settings:read')
  institution(@CurrentUser() ctx: AccessContext) { return this.svc.institution(ctx); }

  @Put('settings/institution') @Permissions('settings:update')
  updateInstitution(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(institutionSchema)) b: z.infer<typeof institutionSchema>) { return this.svc.updateInstitution(ctx, b); }

  @Get('settings') @Permissions('settings:read')
  all(@CurrentUser() ctx: AccessContext) { return this.settings.all(ctx.institutionId); }

  @Put('settings/:key') @Permissions('settings:update')
  set(@CurrentUser() ctx: AccessContext, @Param('key', new ZodPipe(z.enum(settingKeys))) key: string, @Body() body: { value: unknown }) {
    return this.svc.updateSetting(ctx, key, body?.value);
  }

  @Get('website/settings') @Permissions('website:read')
  website(@CurrentUser() ctx: AccessContext) { return this.svc.website(ctx); }

  @Put('website/settings') @Permissions('website:update')
  updateWebsite(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(websiteSettingsSchema)) b: z.infer<typeof websiteSettingsSchema>) { return this.svc.updateWebsite(ctx, b); }

  @Post('media/upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1 } }))
  upload(@CurrentUser() ctx: AccessContext, @UploadedFile() file: Express.Multer.File, @Query(new ZodPipe(uploadQuery)) q: z.infer<typeof uploadQuery>) {
    if (q.visibility === 'PUBLIC' && !ctx.permissions.has('website:create')) throw forbidden('Missing permission website:create');
    if (q.visibility === 'PRIVATE' && !['students:update', 'students:create', 'employees:update', 'admissions:update', 'lms:create', 'complaints:create', 'frontdesk:create']
      .some((p) => ctx.permissions.has(p))) throw forbidden();
    return this.svc.upload(ctx, file, q.folder, q.visibility, q.alt);
  }

  @Get('media') @Permissions('website:read')
  media(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ folder: z.string().optional() }))) q: z.infer<typeof paginationQuery> & { folder?: string }) {
    return this.svc.media(ctx, q);
  }

  @Patch('media/:id') @Permissions('website:update')
  updateMedia(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ alt: z.string().trim().max(200).nullable() }))) b: { alt: string | null }) { return this.svc.updateMedia(ctx, id, b.alt); }

  @Delete('media/:id') @Permissions('website:delete')
  deleteMedia(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.deleteMedia(ctx, id); }

  @Get('files/:id/url')
  fileUrl(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.privateUrl(ctx, id); }

  /** Serves private files from local storage when the signature is valid. */
  @Public()
  @Get('files/private')
  async privateFile(@Query('key') key: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res({ passthrough: true }) res: Response) {
    if (!key || !sig || !this.storage.verifySigned(key, Number(exp), sig)) throw forbidden('Link expired or invalid');
    const buf = await this.storage.read(key);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const ext = key.split('.').pop() ?? '';
    const types: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
    return new StreamableFile(buf, { type: types[ext] ?? 'application/octet-stream', disposition: types[ext] ? 'inline' : 'attachment' });
  }
}

export type { DocumentTypes };

@Module({ controllers: [SettingsController], providers: [InstitutionService], exports: [InstitutionService] })
export class SettingsModule {}
