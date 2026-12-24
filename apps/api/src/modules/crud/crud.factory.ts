import {
  Body, Controller, Delete, Get, Injectable, Param, ParseUUIDPipe, Patch, Post, Query, Type,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';

/** Newest first when the model has createdAt, otherwise by id, so lists never sort on a missing column. */
const fallbackSortCache = new Map<string, Record<string, 'asc' | 'desc'>>();
function fallbackSort(model: string): Record<string, 'asc' | 'desc'> {
  let s = fallbackSortCache.get(model);
  if (!s) {
    const m = Prisma.dmmf.datamodel.models.find((x) => x.name.toLowerCase() === model.toLowerCase());
    s = m?.fields.some((f) => f.name === 'createdAt') ? { createdAt: 'desc' } : { id: 'asc' };
    fallbackSortCache.set(model, s);
  }
  return s;
}
import sanitizeHtml from 'sanitize-html';
import { z, ZodTypeAny } from 'zod';
import { paginationQuery, publishSchema, slugify } from '@edusphere/validation';
import type { ModuleKey } from '@edusphere/types';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService } from '../../common/platform.services';
import { ExportColumn, ExportFormat, ExportService } from '../../common/export.service';
import { DomainError, notFound, paged, ZodPipe } from '../../common/http';

export interface Scope {
  institutionId: string;
  campusIds: string[];
  /**
   * Set for teachers (OWN_CLASSES), students (SELF) and parents (CHILDREN): the only sections, classes,
   * subjects and students they may see. Generic lists are then limited to these records, so a list never
   * offers something the access checks would refuse.
   */
  own?: OwnScope;
}
export interface OwnScope { sectionIds: string[]; classIds: string[]; subjectIds: string[]; studentIds: string[]; /** teachers: the exact section+subject pairs they teach */ pairs?: Array<{ sectionId: string; subjectId: string | null }> }
export type ScopeWhere = (s: Scope) => Record<string, unknown>;

export const byInstitution: ScopeWhere = (s) => ({ institutionId: s.institutionId });
export const byCampus: ScopeWhere = (s) => ({ campusId: { in: s.campusIds } });
export const byOptionalCampus: ScopeWhere = (s) => ({ institutionId: s.institutionId, OR: [{ campusId: null }, { campusId: { in: s.campusIds } }] });
export const via = (relation: string, inner: ScopeWhere): ScopeWhere => (s) => ({ [relation]: inner(s) });

export interface CrudDef {
  /** route, e.g. "website/news" */
  path: string;
  tag: string;
  /** Prisma delegate name, e.g. "news" */
  model: string;
  module: ModuleKey;
  label: string;
  scope: ScopeWhere;
  /** how ownership is stamped on create */
  stamp: 'institution' | 'campus' | 'parent' | 'optionalCampus';
  parent?: { field: string; model: string; scope: ScopeWhere };
  create: z.ZodObject<z.ZodRawShape>;
  update?: ZodTypeAny;
  search?: string[];
  filters?: string[];
  sortable?: string[];
  defaultSort?: Record<string, 'asc' | 'desc'>;
  include?: Record<string, unknown>;
  softDelete?: boolean;
  revisions?: boolean;
  publishable?: boolean;
  /** go-live timestamp column used by publishing; null when the model has none (default publishAt) */
  publishField?: 'publishAt' | 'startsAt' | null;
  html?: string[];
  /** Row filter for teachers/students/parents (see Scope.own). Without it (and without `shared`) these roles see nothing. */
  personal?: (o: OwnScope) => Record<string, unknown>;
  /** Query parameters that are not columns, e.g. subjects?sectionId= (the value is a validated UUID). */
  paramFilters?: Record<string, (value: string, own?: OwnScope) => Record<string, unknown>>;
  /** Institution-wide reference data that every signed-in user may read (terms, holidays, period timings…). */
  shared?: boolean;
  slugFrom?: string;
  exportColumns?: ExportColumn[];
  readOnly?: boolean;
  /** permission overrides */
  readPerm?: string;
}

const RICH_TEXT: sanitizeHtml.IOptions = {
  allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'h1', 'h2', 'h3', 'h4', 'figure', 'figcaption', 'iframe', 'span', 'u', 's'],
  allowedAttributes: {
    a: ['href', 'name', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height', 'loading'],
    iframe: ['src', 'width', 'height', 'allowfullscreen', 'frameborder'],
    '*': ['class', 'dir', 'lang', 'style'],
  },
  allowedStyles: { '*': { 'text-align': [/^(left|right|center|justify)$/] } },
  allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'www.google.com'],
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }) },
};

export function cleanHtml(html: string): string {
  return sanitizeHtml(html, RICH_TEXT);
}

@Injectable()
export class CrudService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private audit: AuditService,
    private exporter: ExportService,
  ) {}

  private delegate(def: CrudDef) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = (this.prisma as any)[def.model];
    if (!d) throw new Error(`Unknown model ${def.model}`);
    return d;
  }

  async scope(ctx: AccessContext): Promise<Scope> {
    const campuses = await this.prisma.campus.findMany({
      where: { institutionId: ctx.institutionId, ...(ctx.campusIds === 'ALL' ? {} : { id: { in: ctx.campusIds } }) },
      select: { id: true },
    });
    return { institutionId: ctx.institutionId, campusIds: campuses.map((c) => c.id), own: await this.ownScope(ctx) };
  }

  /** Same rules as AccessService.assertSection / teacherTeaches, so lists and access checks agree. */
  private async ownScope(ctx: AccessContext): Promise<OwnScope | undefined> {
    if (ctx.scope === 'OWN_CLASSES') {
      const sid = await this.access.currentSessionId(ctx.institutionId);
      const rows = ctx.teacherId ? await this.prisma.teacherAssignment.findMany({
        where: { teacherId: ctx.teacherId, ...(sid ? { sessionId: sid } : {}) },
        select: { sectionId: true, subjectId: true, section: { select: { classId: true } } },
      }) : [];
      const sectionIds = [...new Set(rows.map((r) => r.sectionId))];
      const studentIds = (await this.prisma.enrollment.findMany({ where: { sectionId: { in: sectionIds }, status: 'ACTIVE' }, select: { studentId: true } })).map((e) => e.studentId);
      return { sectionIds, classIds: [...new Set(rows.map((r) => r.section.classId))], subjectIds: [...new Set(rows.map((r) => r.subjectId).filter(Boolean) as string[])], studentIds, pairs: rows.map((r) => ({ sectionId: r.sectionId, subjectId: r.subjectId })) };
    }
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') {
      const studentIds = (ctx.scope === 'SELF' ? [ctx.studentId] : ctx.childStudentIds).filter(Boolean) as string[];
      const enr = await this.prisma.enrollment.findMany({ where: { studentId: { in: studentIds }, status: 'ACTIVE' }, select: { sectionId: true, classId: true } });
      const classIds = [...new Set(enr.map((e) => e.classId))];
      const subjectIds = (await this.prisma.curriculum.findMany({ where: { classId: { in: classIds } }, select: { subjectId: true } })).map((c) => c.subjectId);
      return { sectionIds: [...new Set(enr.map((e) => e.sectionId))], classIds, subjectIds: [...new Set(subjectIds)], studentIds };
    }
    return undefined;
  }

  /** Extra row filter for teachers, students and parents. */
  private ownWhere(def: CrudDef, s: Scope): Record<string, unknown> | null {
    if (!s.own || def.shared) return null;
    return def.personal ? def.personal(s.own) : { id: { in: [] } };
  }

  private prepare(def: CrudDef, data: Record<string, unknown>) {
    for (const f of def.html ?? []) if (typeof data[f] === 'string') data[f] = cleanHtml(data[f] as string);
    if (def.slugFrom && !data.slug && typeof data[def.slugFrom] === 'string') data.slug = slugify(data[def.slugFrom] as string);
    return data;
  }

  private async checkOwnership(def: CrudDef, s: Scope, data: Record<string, unknown>, ctx: AccessContext) {
    if (def.stamp === 'institution') data.institutionId = s.institutionId;
    if (def.stamp === 'campus' || (def.stamp === 'optionalCampus' && data.campusId)) {
      if (data.campusId !== undefined && !s.campusIds.includes(data.campusId as string)) throw new DomainError('FORBIDDEN_CAMPUS', 'You are not authorised for this campus', 403);
    }
    if (def.stamp === 'optionalCampus') {
      data.institutionId = s.institutionId;
      if (!data.campusId && ctx.campusIds !== 'ALL' && data.campusId !== undefined) throw new DomainError('FORBIDDEN_CAMPUS', 'Campus-limited users must choose a campus', 403);
    }
    if (def.parent && data[def.parent.field] !== undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const n = await (this.prisma as any)[def.parent.model].count({ where: { id: data[def.parent.field], ...def.parent.scope(s) } });
      if (!n) throw new DomainError('INVALID_PARENT', `The selected ${def.parent.model} was not found or is not accessible`, 422);
    }
  }

  async list(def: CrudDef, ctx: AccessContext, q: z.infer<typeof paginationQuery> & Record<string, unknown>) {
    const s = await this.scope(ctx);
    const where: Record<string, unknown> = { AND: [def.scope(s)] };
    const and = where.AND as Record<string, unknown>[];
    const own = this.ownWhere(def, s);
    if (own) and.push(own);
    if (def.softDelete) and.push({ deletedAt: null });
    if (q.search && def.search?.length) and.push({ OR: def.search.map((f) => ({ [f]: { contains: q.search, mode: 'insensitive' } })) });
    for (const f of def.filters ?? []) {
      const v = q[f];
      if (v === undefined || v === '') continue;
      and.push({ [f]: v === 'true' ? true : v === 'false' ? false : v });
    }
    if (q.campusId && def.stamp !== 'institution' && def.stamp !== 'parent') and.push({ campusId: q.campusId });
    for (const [k, fn] of Object.entries(def.paramFilters ?? {})) {
      const v = q[k];
      if (typeof v !== 'string' || !v) continue;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) throw new DomainError('VALIDATION_ERROR', `${k} must be a UUID`, 400);
      and.push(fn(v, s.own));
    }
    const sortField = q.sort && (def.sortable ?? []).includes(q.sort) ? q.sort : null;
    const orderBy = sortField ? { [sortField]: q.order } : def.defaultSort ?? fallbackSort(def.model);
    const d = this.delegate(def);
    const [items, total] = await Promise.all([
      d.findMany({ where, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: def.include }),
      d.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async findScoped(def: CrudDef, ctx: AccessContext, id: string) {
    const s = await this.scope(ctx);
    const own = this.ownWhere(def, s);
    const rec = await this.delegate(def).findFirst({ where: { AND: [{ id }, def.scope(s), ...(own ? [own] : []), ...(def.softDelete ? [{ deletedAt: null }] : [])] }, include: def.include });
    if (!rec) throw notFound(def.label);
    return { rec, s };
  }

  async get(def: CrudDef, ctx: AccessContext, id: string) {
    return (await this.findScoped(def, ctx, id)).rec;
  }

  async create(def: CrudDef, ctx: AccessContext, body: Record<string, unknown>) {
    const s = await this.scope(ctx);
    const data = this.prepare(def, { ...body });
    await this.checkOwnership(def, s, data, ctx);
    const rec = await this.delegate(def).create({ data });
    await this.audit.log(ctx, { action: 'CREATE', module: def.module, recordId: rec.id, newValues: rec, campusId: (rec.campusId as string) ?? null });
    return rec;
  }

  async update(def: CrudDef, ctx: AccessContext, id: string, body: Record<string, unknown>) {
    const { rec: old, s } = await this.findScoped(def, ctx, id);
    const data = this.prepare(def, { ...body });
    delete data.institutionId;
    await this.checkOwnership(def, s, { ...data, ...(def.stamp === 'institution' ? {} : {}) }, ctx);
    if (def.stamp === 'institution' || def.stamp === 'optionalCampus') delete data.institutionId;
    if (def.revisions) {
      await this.prisma.contentRevision.create({ data: { entityType: def.model, entityId: id, snapshot: JSON.parse(JSON.stringify(old)), createdById: ctx.userId } });
    }
    const rec = await this.delegate(def).update({ where: { id }, data });
    await this.audit.log(ctx, { action: 'UPDATE', module: def.module, recordId: id, oldValues: old, newValues: data });
    return rec;
  }

  async remove(def: CrudDef, ctx: AccessContext, id: string) {
    const { rec } = await this.findScoped(def, ctx, id);
    if (def.softDelete) await this.delegate(def).update({ where: { id }, data: { deletedAt: new Date() } });
    else await this.delegate(def).delete({ where: { id } });
    await this.audit.log(ctx, { action: 'DELETE', module: def.module, recordId: id, oldValues: rec });
    return { deleted: true };
  }

  async publish(def: CrudDef, ctx: AccessContext, id: string, body: z.infer<typeof publishSchema>) {
    const { rec } = await this.findScoped(def, ctx, id);
    if (body.status === 'SCHEDULED' && !body.publishAt) throw new DomainError('PUBLISH_AT_REQUIRED', 'Choose a date/time for scheduled publishing');
    const field = def.publishField === undefined ? 'publishAt' : def.publishField;
    if (body.status === 'SCHEDULED' && !field) throw new DomainError('NOT_SCHEDULABLE', 'This content type can be published or unpublished but not scheduled');
    const when = body.status === 'PUBLISHED' ? new Date() : body.publishAt ? new Date(body.publishAt) : null;
    const data: Record<string, unknown> = { status: body.status };
    // announcements keep their own start date when published immediately
    if (field === 'publishAt') data.publishAt = when;
    if (field === 'startsAt' && (body.status === 'SCHEDULED' || !rec.startsAt)) data.startsAt = when;
    if (def.revisions) await this.prisma.contentRevision.create({ data: { entityType: def.model, entityId: id, snapshot: JSON.parse(JSON.stringify(rec)), createdById: ctx.userId } });
    const out = await this.delegate(def).update({ where: { id }, data });
    await this.audit.log(ctx, { action: `PUBLISH_${body.status}`, module: 'website', recordId: id, oldValues: { status: rec.status }, newValues: data });
    return out;
  }

  async revisions(def: CrudDef, ctx: AccessContext, id: string) {
    await this.findScoped(def, ctx, id);
    return this.prisma.contentRevision.findMany({ where: { entityType: def.model, entityId: id }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  async restore(def: CrudDef, ctx: AccessContext, id: string, revisionId: string) {
    const { rec } = await this.findScoped(def, ctx, id);
    const rev = await this.prisma.contentRevision.findFirst({ where: { id: revisionId, entityType: def.model, entityId: id } });
    if (!rev) throw notFound('Revision');
    const snap = rev.snapshot as Record<string, unknown>;
    const allowed = Object.keys(def.create.shape);
    const data: Record<string, unknown> = {};
    for (const k of allowed) if (k in snap) data[k] = snap[k];
    for (const k of Object.keys(data)) if (typeof data[k] === 'string' && /At$|Date$|On$/.test(k) && data[k]) data[k] = new Date(data[k] as string);
    await this.prisma.contentRevision.create({ data: { entityType: def.model, entityId: id, snapshot: JSON.parse(JSON.stringify(rec)), createdById: ctx.userId } });
    const out = await this.delegate(def).update({ where: { id }, data });
    await this.audit.log(ctx, { action: 'RESTORE_REVISION', module: def.module, recordId: id, newValues: { revisionId } });
    return out;
  }

  async export(def: CrudDef, ctx: AccessContext, format: ExportFormat, q: z.infer<typeof paginationQuery> & Record<string, unknown>) {
    const res = await this.list(def, ctx, { ...q, page: 1, pageSize: 5000 } as never);
    const cols = def.exportColumns ?? Object.keys(def.create.shape).slice(0, 8).map((k) => ({ key: k, header: k }));
    await this.audit.log(ctx, { action: 'EXPORT', module: def.module, newValues: { format, count: res.items.length, entity: def.model } });
    return this.exporter.export(format, def.label, cols, res.items as Array<Record<string, unknown>>, ctx.institutionId);
  }
}

const listQuery = paginationQuery.passthrough();
const exportQuery = paginationQuery.passthrough().extend({ format: z.enum(['csv', 'xlsx', 'pdf']).default('csv') });

/** Builds a fully-featured, permission-protected REST controller for a CrudDef. */
export function crudController(def: CrudDef): Type<unknown> {
  const m = def.module;
  const read = def.readPerm ?? `${m}:read`;
  const createSchema = def.create;
  const updateSchema = def.update ?? def.create.partial();

  @ApiTags(def.tag)
  @Controller(def.path)
  class GeneratedCrudController {
    constructor(public crud: CrudService) {}

    @Get()
    @Permissions(read)
    @ApiOperation({ summary: `List ${def.label} (search, filter, sort, paginate)` })
    list(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
      return this.crud.list(def, ctx, q as never);
    }

    @Get('export')
    @Permissions(`${m}:export`)
    @ApiOperation({ summary: `Export ${def.label} as CSV, Excel or PDF` })
    exportAll(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(exportQuery)) q: z.infer<typeof exportQuery>) {
      return this.crud.export(def, ctx, q.format, q as never);
    }

    @Get(':id')
    @Permissions(read)
    get(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) {
      return this.crud.get(def, ctx, id);
    }

    @Post()
    @Permissions(`${m}:create`)
    create(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(createSchema)) body: Record<string, unknown>) {
      if (def.readOnly) throw new DomainError('READ_ONLY', 'Records are created by the system');
      return this.crud.create(def, ctx, body);
    }

    @Patch(':id')
    @Permissions(`${m}:update`)
    update(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateSchema)) body: Record<string, unknown>) {
      return this.crud.update(def, ctx, id, body);
    }

    @Delete(':id')
    @Permissions(`${m}:delete`)
    remove(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) {
      return this.crud.remove(def, ctx, id);
    }

    @Post(':id/publish')
    @Permissions(`${m}:publish`)
    publish(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(publishSchema)) body: z.infer<typeof publishSchema>) {
      if (!def.publishable) throw new DomainError('NOT_PUBLISHABLE', 'This content type has no publishing workflow');
      return this.crud.publish(def, ctx, id, body);
    }

    @Get(':id/revisions')
    @Permissions(read)
    revisions(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) {
      return this.crud.revisions(def, ctx, id);
    }

    @Post(':id/revisions/:revisionId/restore')
    @Permissions(`${m}:update`)
    restore(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Param('revisionId', ParseUUIDPipe) rid: string) {
      return this.crud.restore(def, ctx, id, rid);
    }
  }
  Object.defineProperty(GeneratedCrudController, 'name', { value: `${def.model[0].toUpperCase()}${def.model.slice(1)}CrudController` });
  return GeneratedCrudController;
}

export function toPrismaDecimal(v: string | number) {
  return new Prisma.Decimal(v);
}
