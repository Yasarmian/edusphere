import {
  Body, Controller, Delete, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Prisma, PublishStatus } from '@prisma/client';
import { z } from 'zod';
import { contactSchema, newsletterSchema, pageSchema, publishSchema } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext } from '../../common/access.service';
import { ClientInfo, ClientMeta, CurrentUser, Permissions, Public } from '../../common/auth.decorators';
import { AuditService } from '../../common/platform.services';
import { CryptoService } from '../../common/crypto.service';
import { conflict, DomainError, notFound, paged, todayPk, ZodPipe } from '../../common/http';
import { cleanHtml } from '../crud/crud.factory';
import { env } from '../../config/env';

/** Content is visible when published, or scheduled and its time has come. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/** Published, or scheduled and due. `field` is the model's go-live column (announcements use startsAt; null = no date column). */
export function livePublished(now = new Date(), field: 'publishAt' | 'startsAt' | null = 'publishAt'): any {
  if (!field) return { status: PublishStatus.PUBLISHED };
  return {
    OR: [
      { status: PublishStatus.PUBLISHED, OR: [{ [field]: null }, { [field]: { lte: now } }] },
      { status: PublishStatus.SCHEDULED, [field]: { lte: now } },
    ],
  };
}

const HTML_KEYS = new Set(['html', 'body', 'message', 'text', 'description', 'answer', 'a']);
const URL_KEYS = new Set(['url', 'link', 'image', 'href']);
/** Only http(s), root-relative and mailto/tel links are kept (blocks javascript: and data: URLs). */
function safeUrl(u: string): string {
  const t = u.trim();
  return /^(https?:\/\/|\/(?!\/)|mailto:|tel:|#)/i.test(t) ? t.slice(0, 1000) : '';
}
function sanitizeSectionContent(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sanitizeSectionContent);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if (URL_KEYS.has(k) && typeof val === 'string') out[k] = safeUrl(val);
      else out[k] = HTML_KEYS.has(k) && typeof val === 'string' ? cleanHtml(val) : sanitizeSectionContent(val);
    }
    return out;
  }
  return v;
}

@Injectable()
export class PublicSiteService {
  private instId: string | null = null;
  constructor(private prisma: PrismaService, private crypto: CryptoService) {}

  /** Single-institution deployments resolve the first institution; set INSTITUTION_ID to pin one. */
  async institutionId(): Promise<string> {
    if (this.instId) return this.instId;
    const pinned = process.env.INSTITUTION_ID;
    const inst = pinned ? await this.prisma.institution.findUnique({ where: { id: pinned } }) : await this.prisma.institution.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!inst) throw notFound('Institution');
    this.instId = inst.id;
    return inst.id;
  }

  async site() {
    const institutionId = await this.institutionId();
    const now = new Date();
    const [inst, settings, menus, ticker, campuses] = await Promise.all([
      this.prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true, nameUr: true, shortName: true, type: true, phone: true, email: true, address: true } }),
      this.prisma.websiteSetting.findUnique({ where: { institutionId } }),
      this.prisma.menu.findMany({ where: { institutionId }, include: { items: { where: { enabled: true }, orderBy: { sortOrder: 'asc' } } } }),
      this.prisma.announcement.findMany({
        where: { institutionId, isTicker: true, audience: { in: ['PUBLIC', 'ALL'] }, ...livePublished(now, 'startsAt'), AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }] },
        orderBy: [{ isEmergency: 'desc' }, { priority: 'desc' }, { createdAt: 'desc' }], take: 10,
        select: { id: true, title: true, titleUr: true, link: true, isEmergency: true },
      }),
      this.prisma.campus.findMany({ where: { institutionId, isActive: true }, select: { id: true, name: true, nameUr: true, address: true, city: true, phone: true, email: true, latitude: true, longitude: true } }),
    ]);
    const tree = (items: Array<{ id: string; parentId: string | null; label: string; labelUr: string | null; url: string; openInNew: boolean }>) => {
      const top = items.filter((i) => !i.parentId);
      return top.map((t) => ({ ...t, children: items.filter((c) => c.parentId === t.id) }));
    };
    return {
      institution: inst,
      settings,
      menus: Object.fromEntries(menus.map((m) => [m.location, tree(m.items)])),
      ticker,
      campuses,
    };
  }

  async stats(institutionId: string, config: Record<string, { mode: string; value?: number; label?: string }> | null) {
    const sessionId = (await this.prisma.academicSession.findFirst({ where: { institutionId, isCurrent: true } }))?.id;
    const [students, teachers, programs, campuses, alumni] = await Promise.all([
      this.prisma.student.count({ where: { institutionId, status: 'ACTIVE', deletedAt: null } }),
      this.prisma.employee.count({ where: { institutionId, type: 'TEACHING', status: 'ACTIVE', deletedAt: null } }),
      this.prisma.program.count({ where: { institutionId, isActive: true } }),
      this.prisma.campus.count({ where: { institutionId, isActive: true } }),
      this.prisma.student.count({ where: { institutionId, status: { in: ['ALUMNI', 'GRADUATED'] } } }),
    ]);
    void sessionId;
    const auto: Record<string, { value: number; label: string }> = {
      students: { value: students, label: 'Students' },
      teachers: { value: teachers, label: 'Qualified Teachers' },
      programs: { value: programs, label: 'Programs' },
      campuses: { value: campuses, label: 'Campuses' },
      alumni: { value: alumni, label: 'Alumni' },
    };
    const out: Array<{ key: string; value: number; label: string }> = [];
    const cfg = config ?? {};
    const keys = new Set([...Object.keys(auto), ...Object.keys(cfg)]);
    for (const k of keys) {
      const c = cfg[k] ?? { mode: 'auto' };
      if (c.mode === 'hidden') continue;
      if (c.mode === 'manual' && typeof c.value === 'number') out.push({ key: k, value: c.value, label: c.label ?? auto[k]?.label ?? k });
      else if (auto[k]) out.push({ key: k, value: auto[k].value, label: c.label ?? auto[k].label });
    }
    return out;
  }

  async home() {
    const institutionId = await this.institutionId();
    const now = new Date();
    const pub = livePublished(now);
    const [settings, sliders, page, programs, faculty, news, events, achievements, testimonials, galleries, facilities, prospectus] = await Promise.all([
      this.prisma.websiteSetting.findUnique({ where: { institutionId } }),
      this.prisma.slider.findMany({ where: { institutionId, enabled: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.page.findFirst({ where: { institutionId, slug: 'home', ...pub }, include: { sections: { where: { enabled: true }, orderBy: { sortOrder: 'asc' } } } }),
      this.prisma.program.findMany({ where: { institutionId, isActive: true, showOnWebsite: true }, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true, nameUr: true, level: true, durationYears: true, description: true } }),
      this.prisma.employee.findMany({
        where: { institutionId, showOnWebsite: true, status: 'ACTIVE', deletedAt: null }, orderBy: [{ websiteOrder: 'asc' }, { firstName: 'asc' }], take: 8,
        select: { id: true, firstName: true, lastName: true, websiteBio: true, photoFileId: true, designation: { select: { name: true } }, department: { select: { name: true } }, isManagement: true },
      }),
      this.prisma.news.findMany({ where: { institutionId, ...pub }, orderBy: [{ isFeatured: 'desc' }, { publishAt: 'desc' }], take: 3, select: { slug: true, title: true, titleUr: true, excerpt: true, coverUrl: true, publishAt: true } }),
      this.prisma.event.findMany({ where: { institutionId, ...pub, startsAt: { gte: todayPk() } }, orderBy: { startsAt: 'asc' }, take: 3, select: { slug: true, title: true, titleUr: true, startsAt: true, venue: true, coverUrl: true } }),
      this.prisma.achievement.findMany({ where: { institutionId, status: 'PUBLISHED' }, orderBy: [{ sortOrder: 'asc' }, { achievedOn: 'desc' }], take: 4 }),
      this.prisma.testimonial.findMany({ where: { institutionId, enabled: true }, orderBy: { sortOrder: 'asc' }, take: 6 }),
      this.prisma.galleryImage.findMany({ where: { gallery: { institutionId, status: 'PUBLISHED', type: 'PHOTO' }, imageUrl: { not: null } }, orderBy: { gallery: { createdAt: 'desc' } }, take: 8, select: { id: true, imageUrl: true, caption: true } }),
      this.prisma.facility.findMany({ where: { institutionId, enabled: true }, orderBy: { sortOrder: 'asc' }, take: 8 }),
      this.prisma.download.findFirst({ where: { institutionId, isProspectus: true, enabled: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    const photoUrls = await this.photoUrls(faculty.map((f) => f.photoFileId));
    return {
      sliders,
      sections: page?.sections ?? [],
      stats: await this.stats(institutionId, settings?.statsConfig as never),
      programs,
      faculty: faculty.map((f) => ({ ...f, photoUrl: f.photoFileId ? photoUrls[f.photoFileId] ?? null : null })),
      news, events, achievements, testimonials, gallery: galleries, facilities,
      prospectusUrl: prospectus?.fileUrl ?? settings?.prospectusUrl ?? null,
      admissionBanner: settings?.admissionBanner ?? null,
      admissionOpen: (await this.prisma.admissionCycle.count({ where: { institutionId, isOpen: true, deadline: { gte: todayPk() }, openDate: { lte: todayPk() } } })) > 0,
    };
  }

  private async photoUrls(ids: Array<string | null>) {
    const files = await this.prisma.mediaFile.findMany({ where: { id: { in: ids.filter(Boolean) as string[] }, visibility: 'PUBLIC' } });
    return Object.fromEntries(files.map((f) => [f.id, `${env().API_PUBLIC_URL}/files/${f.storageKey}`]));
  }

  previewToken(pageId: string, ttl = 3600) {
    const exp = Math.floor(Date.now() / 1000) + ttl;
    return `${exp}.${this.crypto.sign(`preview:${pageId}:${exp}`)}`;
  }

  async page(slug: string, preview?: string) {
    const institutionId = await this.institutionId();
    const page = await this.prisma.page.findFirst({ where: { institutionId, slug }, include: { sections: { where: { enabled: true }, orderBy: { sortOrder: 'asc' } } } });
    if (!page) throw notFound('Page');
    const now = new Date();
    const live = (page.status === 'PUBLISHED' && (!page.publishAt || page.publishAt <= now)) || (page.status === 'SCHEDULED' && page.publishAt && page.publishAt <= now);
    if (!live) {
      const [exp, sig] = (preview ?? '').split('.');
      if (!preview || Number(exp) < now.getTime() / 1000 || !this.crypto.verify(`preview:${page.id}:${exp}`, sig ?? '')) throw notFound('Page');
    }
    return { ...page, isPreview: !live };
  }

  async list<T>(model: string, where: Record<string, unknown>, orderBy: Record<string, unknown> | Record<string, unknown>[], page = 1, pageSize = 12, select?: Record<string, unknown>) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = (this.prisma as any)[model];
    const [items, total] = await Promise.all([d.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize, select }), d.count({ where })]);
    return paged(items as T[], total, page, pageSize);
  }

  async faculty(management = false) {
    const institutionId = await this.institutionId();
    const rows = await this.prisma.employee.findMany({
      where: { institutionId, showOnWebsite: true, status: 'ACTIVE', deletedAt: null, ...(management ? { isManagement: true } : {}) },
      orderBy: [{ websiteOrder: 'asc' }, { firstName: 'asc' }],
      select: {
        id: true, firstName: true, lastName: true, websiteBio: true, photoFileId: true, isManagement: true,
        designation: { select: { name: true } }, department: { select: { id: true, name: true } },
        qualifications: { select: { degree: true, institution: true } }, teacher: { select: { specialization: true } },
      },
    });
    const urls = await this.photoUrls(rows.map((r) => r.photoFileId));
    return rows.map((r) => ({ ...r, photoUrl: r.photoFileId ? urls[r.photoFileId] ?? null : null }));
  }

  async feeStructures() {
    const institutionId = await this.institutionId();
    const session = await this.prisma.academicSession.findFirst({ where: { institutionId, isCurrent: true } });
    const rows = await this.prisma.feeStructure.findMany({
      where: { isActive: true, showOnWebsite: true, sessionId: session?.id ?? undefined },
      include: { items: { include: { feeType: { select: { name: true, nameUr: true, code: true } } } } },
      orderBy: { name: 'asc' },
    });
    const campusIds = new Set((await this.prisma.campus.findMany({ where: { institutionId }, select: { id: true } })).map((c) => c.id));
    return rows.filter((r) => campusIds.has(r.campusId));
  }

  async examSchedule() {
    const institutionId = await this.institutionId();
    return this.prisma.examination.findMany({
      where: { institutionId, status: { in: ['SCHEDULED', 'ONGOING', 'MARKS_ENTRY', 'VERIFIED', 'APPROVED', 'PUBLISHED'] }, endDate: { gte: new Date(Date.now() - 30 * 86_400_000) } },
      orderBy: { startDate: 'asc' },
      select: { id: true, name: true, startDate: true, endDate: true, schedules: { orderBy: { examDate: 'asc' }, select: { examDate: true, startTime: true, endTime: true, classId: true, subjectId: true } } },
    }).then(async (exams) => {
      const classIds = [...new Set(exams.flatMap((e) => e.schedules.map((s) => s.classId)))];
      const subjectIds = [...new Set(exams.flatMap((e) => e.schedules.map((s) => s.subjectId)))];
      const [classes, subjects] = await Promise.all([
        this.prisma.class.findMany({ where: { id: { in: classIds } }, select: { id: true, name: true } }),
        this.prisma.subject.findMany({ where: { id: { in: subjectIds } }, select: { id: true, name: true } }),
      ]);
      const cn = Object.fromEntries(classes.map((c) => [c.id, c.name]));
      const sn = Object.fromEntries(subjects.map((c) => [c.id, c.name]));
      return exams.map((e) => ({ ...e, schedules: e.schedules.map((s) => ({ ...s, className: cn[s.classId], subjectName: sn[s.subjectId] })) }));
    });
  }

  async sitemap() {
    const institutionId = await this.institutionId();
    const pub = livePublished();
    const [pages, news, events, galleries] = await Promise.all([
      this.prisma.page.findMany({ where: { institutionId, ...pub }, select: { slug: true, updatedAt: true } }),
      this.prisma.news.findMany({ where: { institutionId, ...pub }, select: { slug: true, updatedAt: true } }),
      this.prisma.event.findMany({ where: { institutionId, ...pub }, select: { slug: true, updatedAt: true } }),
      this.prisma.gallery.findMany({ where: { institutionId, status: 'PUBLISHED' }, select: { slug: true, createdAt: true } }),
    ]);
    return [
      ...pages.map((p) => ({ path: p.slug === 'home' ? '/' : `/${p.slug}`, lastModified: p.updatedAt })),
      ...news.map((p) => ({ path: `/news/${p.slug}`, lastModified: p.updatedAt })),
      ...events.map((p) => ({ path: `/events/${p.slug}`, lastModified: p.updatedAt })),
      ...galleries.map((p) => ({ path: `/gallery/${p.slug}`, lastModified: p.createdAt })),
    ];
  }

  async contact(b: z.infer<typeof contactSchema>, meta: ClientMeta) {
    const institutionId = await this.institutionId();
    await this.prisma.contactInquiry.create({ data: { institutionId, name: b.name, email: b.email, phone: b.phone, subject: b.subject, message: b.message, ipAddress: meta.ip } });
    return { received: true };
  }

  async subscribe(email: string) {
    const institutionId = await this.institutionId();
    await this.prisma.newsletterSubscriber.upsert({ where: { institutionId_email: { institutionId, email } }, create: { institutionId, email }, update: { unsubscribedAt: null } });
    return { subscribed: true };
  }
}

const pq = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(12), category: z.string().max(40).optional() });

@ApiTags('Public Website')
@Public()
@Controller('public')
export class PublicSiteController {
  constructor(private svc: PublicSiteService, private prisma: PrismaService) {}

  @Get('site') @ApiOperation({ summary: 'Branding, menus, ticker and campuses' })
  site() { return this.svc.site(); }

  @Get('home') @ApiOperation({ summary: 'Everything the home page needs, from the database' })
  home() { return this.svc.home(); }

  @Get('pages/:slug')
  page(@Param('slug') slug: string, @Query('preview') preview?: string) {
    if (!/^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(slug.replace(/~/g, '/'))) throw notFound('Page');
    return this.svc.page(slug.replace(/~/g, '/'), preview);
  }

  @Get('news')
  async news(@Query(new ZodPipe(pq)) q: z.infer<typeof pq>) {
    return this.svc.list('news', { institutionId: await this.svc.institutionId(), ...livePublished() }, [{ publishAt: 'desc' }], q.page, q.pageSize,
      { slug: true, title: true, titleUr: true, excerpt: true, coverUrl: true, publishAt: true });
  }

  @Get('news/:slug')
  async newsItem(@Param('slug') slug: string) {
    const n = await this.prisma.news.findFirst({ where: { institutionId: await this.svc.institutionId(), slug, ...livePublished() } });
    if (!n) throw notFound('Article');
    return n;
  }

  @Get('events')
  async events(@Query(new ZodPipe(pq.extend({ when: z.enum(['upcoming', 'past']).default('upcoming') }))) q: z.infer<typeof pq> & { when: 'upcoming' | 'past' }) {
    const now = todayPk();
    return this.svc.list('event', { institutionId: await this.svc.institutionId(), ...livePublished(), startsAt: q.when === 'upcoming' ? { gte: now } : { lt: now } },
      { startsAt: q.when === 'upcoming' ? 'asc' : 'desc' }, q.page, q.pageSize);
  }

  @Get('events/:slug')
  async event(@Param('slug') slug: string) {
    const e = await this.prisma.event.findFirst({ where: { institutionId: await this.svc.institutionId(), slug, ...livePublished() } });
    if (!e) throw notFound('Event');
    return e;
  }

  @Get('announcements')
  async announcements(@Query(new ZodPipe(pq)) q: z.infer<typeof pq>) {
    const now = new Date();
    return this.svc.list('announcement', { institutionId: await this.svc.institutionId(), audience: { in: ['PUBLIC', 'ALL'] }, ...livePublished(now, 'startsAt'), AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }] },
      [{ isEmergency: 'desc' }, { priority: 'desc' }, { createdAt: 'desc' }], q.page, q.pageSize);
  }

  @Get('galleries')
  async galleries(@Query(new ZodPipe(pq.extend({ type: z.enum(['PHOTO', 'VIDEO']).optional() }))) q: z.infer<typeof pq> & { type?: 'PHOTO' | 'VIDEO' }) {
    return this.svc.list('gallery', { institutionId: await this.svc.institutionId(), status: 'PUBLISHED', ...(q.type ? { type: q.type } : {}) }, { createdAt: 'desc' }, q.page, q.pageSize,
      { id: true, slug: true, title: true, titleUr: true, type: true, coverUrl: true, eventDate: true, _count: { select: { images: true } } });
  }

  @Get('galleries/:slug')
  async gallery(@Param('slug') slug: string) {
    const g = await this.prisma.gallery.findFirst({ where: { institutionId: await this.svc.institutionId(), slug, status: 'PUBLISHED' }, include: { images: { orderBy: { sortOrder: 'asc' } } } });
    if (!g) throw notFound('Gallery');
    return g;
  }

  @Get('faculty') faculty() { return this.svc.faculty(false); }
  @Get('management') management() { return this.svc.faculty(true); }

  @Get('departments')
  async departments() {
    return this.prisma.department.findMany({ where: { institutionId: await this.svc.institutionId(), showOnWebsite: true, deletedAt: null }, orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true, nameUr: true, description: true, programs: { where: { showOnWebsite: true, isActive: true }, select: { code: true, name: true } } } });
  }

  @Get('programs')
  async programs() {
    return this.prisma.program.findMany({ where: { institutionId: await this.svc.institutionId(), showOnWebsite: true, isActive: true }, orderBy: [{ level: 'asc' }, { name: 'asc' }],
      select: { id: true, code: true, name: true, nameUr: true, level: true, examSystem: true, durationYears: true, description: true, department: { select: { name: true } },
        classes: { orderBy: { sequence: 'asc' }, select: { name: true, curriculum: { select: { subject: { select: { name: true } }, isElective: true } } } } } });
  }

  @Get('classes')
  async classes() {
    return this.prisma.class.findMany({ where: { institutionId: await this.svc.institutionId() }, orderBy: { sequence: 'asc' }, select: { id: true, name: true, nameUr: true, program: { select: { name: true, level: true } } } });
  }

  @Get('fee-structure') fees() { return this.svc.feeStructures(); }

  @Get('scholarships')
  async scholarships() {
    return this.prisma.scholarship.findMany({ where: { institutionId: await this.svc.institutionId(), showOnWebsite: true, isActive: true }, select: { name: true, description: true, type: true, value: true, criteria: true } });
  }

  @Get('calendar')
  async calendar() {
    const institutionId = await this.svc.institutionId();
    const session = await this.prisma.academicSession.findFirst({ where: { institutionId, isCurrent: true } });
    const [events, holidays] = await Promise.all([
      this.prisma.calendarEvent.findMany({ where: { institutionId, isPublic: true, ...(session ? { OR: [{ sessionId: session.id }, { sessionId: null }] } : {}) }, orderBy: { startDate: 'asc' } }),
      session ? this.prisma.holiday.findMany({ where: { sessionId: session.id }, orderBy: { startDate: 'asc' } }) : [],
    ]);
    return { session, events, holidays };
  }

  @Get('exam-schedule') examSchedule() { return this.svc.examSchedule(); }

  @Get('faqs')
  async faqs() {
    return this.prisma.faq.findMany({ where: { institutionId: await this.svc.institutionId(), enabled: true }, orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }] });
  }

  @Get('facilities')
  async facilities(@Query('category') category?: string) {
    return this.prisma.facility.findMany({ where: { institutionId: await this.svc.institutionId(), enabled: true, ...(category ? { category: category.toUpperCase() } : {}) }, orderBy: { sortOrder: 'asc' } });
  }

  @Get('facilities/:slug')
  async facility(@Param('slug') slug: string) {
    const f = await this.prisma.facility.findFirst({ where: { institutionId: await this.svc.institutionId(), slug, enabled: true } });
    if (!f) throw notFound('Facility');
    return f;
  }

  @Get('downloads')
  async downloads() {
    return this.prisma.download.findMany({ where: { institutionId: await this.svc.institutionId(), enabled: true }, orderBy: [{ category: 'asc' }, { createdAt: 'desc' }] });
  }

  @Get('careers')
  async careers() {
    return this.prisma.careerPost.findMany({ where: { institutionId: await this.svc.institutionId(), ...livePublished(new Date(), null), OR: [{ closingDate: null }, { closingDate: { gte: todayPk() } }] }, orderBy: { createdAt: 'desc' } });
  }

  @Get('achievements')
  async achievements() {
    return this.prisma.achievement.findMany({ where: { institutionId: await this.svc.institutionId(), status: 'PUBLISHED' }, orderBy: [{ sortOrder: 'asc' }, { achievedOn: 'desc' }] });
  }

  @Get('testimonials')
  async testimonials() {
    return this.prisma.testimonial.findMany({ where: { institutionId: await this.svc.institutionId(), enabled: true }, orderBy: { sortOrder: 'asc' } });
  }

  @Get('societies')
  async societies() {
    return this.prisma.studentSociety.findMany({ where: { institutionId: await this.svc.institutionId(), enabled: true }, orderBy: { name: 'asc' } });
  }

  @Get('seo')
  async seo(@Query('path') path: string) {
    return this.prisma.seoSetting.findFirst({ where: { institutionId: await this.svc.institutionId(), path: path ?? '/' } });
  }

  @Get('translations')
  async translations(@Query('locale') locale = 'en') {
    const rows = await this.prisma.translation.findMany({ where: { institutionId: await this.svc.institutionId(), locale } });
    return Object.fromEntries(rows.map((r) => [`${r.namespace}.${r.key}`, r.value]));
  }

  @Get('sitemap') sitemap() { return this.svc.sitemap(); }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('contact') @HttpCode(200)
  contact(@Body(new ZodPipe(contactSchema)) b: z.infer<typeof contactSchema>, @ClientInfo() meta: ClientMeta) { return this.svc.contact(b, meta); }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('newsletter') @HttpCode(200)
  newsletter(@Body(new ZodPipe(newsletterSchema)) b: z.infer<typeof newsletterSchema>) { return this.svc.subscribe(b.email); }
}

// ======================================================================= CMS (authenticated)

const menuSchema = z.object({
  items: z.array(z.object({
    label: z.string().min(1).max(60), labelUr: z.string().max(60).nullable().optional(), url: z.string().max(300).regex(/^(\/|https?:\/\/)/), openInNew: z.boolean().default(false), enabled: z.boolean().default(true),
    children: z.array(z.object({ label: z.string().min(1).max(60), labelUr: z.string().max(60).nullable().optional(), url: z.string().max(300).regex(/^(\/|https?:\/\/)/), openInNew: z.boolean().default(false), enabled: z.boolean().default(true) })).max(30).default([]),
  })).max(30),
});

@Injectable()
export class CmsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private site: PublicSiteService) {}

  pages(ctx: AccessContext, search?: string) {
    return this.prisma.page.findMany({
      where: { institutionId: ctx.institutionId, ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}) },
      orderBy: [{ isSystem: 'desc' }, { title: 'asc' }],
      select: { id: true, slug: true, title: true, status: true, publishAt: true, isSystem: true, version: true, updatedAt: true, _count: { select: { sections: true } } },
    });
  }

  async page(ctx: AccessContext, id: string) {
    const p = await this.prisma.page.findFirst({ where: { id, institutionId: ctx.institutionId }, include: { sections: { orderBy: { sortOrder: 'asc' } } } });
    if (!p) throw notFound('Page');
    return p;
  }

  private snapshot(p: Awaited<ReturnType<CmsService['page']>>) {
    return JSON.parse(JSON.stringify({ slug: p.slug, title: p.title, titleUr: p.titleUr, seoTitle: p.seoTitle, seoDescription: p.seoDescription, ogImage: p.ogImage, sections: p.sections.map((s) => ({ type: s.type, enabled: s.enabled, content: s.content, contentUr: s.contentUr })) }));
  }

  async save(ctx: AccessContext, b: z.infer<typeof pageSchema>, id?: string, note?: string) {
    const sections = b.sections.map((s, i) => ({ type: s.type, enabled: s.enabled, sortOrder: i, content: sanitizeSectionContent(s.content) as Prisma.InputJsonValue, contentUr: s.contentUr ? (sanitizeSectionContent(s.contentUr) as Prisma.InputJsonValue) : Prisma.JsonNull }));
    const result = await this.prisma.$transaction(async (tx) => {
      if (!id) {
        const dup = await tx.page.count({ where: { institutionId: ctx.institutionId, slug: b.slug } });
        if (dup) throw conflict('A page with this URL already exists');
        return tx.page.create({
          data: { institutionId: ctx.institutionId, slug: b.slug, title: b.title, titleUr: b.titleUr, seoTitle: b.seoTitle, seoDescription: b.seoDescription, ogImage: b.ogImage, createdById: ctx.userId, updatedById: ctx.userId, sections: { create: sections } },
        });
      }
      const old = await tx.page.findFirst({ where: { id, institutionId: ctx.institutionId }, include: { sections: { orderBy: { sortOrder: 'asc' } } } });
      if (!old) throw notFound('Page');
      if (old.isSystem && old.slug !== b.slug) throw new DomainError('SYSTEM_PAGE', 'The URL of a system page cannot be changed');
      await tx.pageRevision.create({ data: { pageId: id, version: old.version, snapshot: this.snapshot(old), note: note ?? null, createdById: ctx.userId } });
      await tx.pageSection.deleteMany({ where: { pageId: id } });
      return tx.page.update({
        where: { id },
        data: { slug: b.slug, title: b.title, titleUr: b.titleUr, seoTitle: b.seoTitle, seoDescription: b.seoDescription, ogImage: b.ogImage, version: { increment: 1 }, updatedById: ctx.userId, sections: { create: sections } },
      });
    });
    await this.audit.log(ctx, { action: id ? 'UPDATE' : 'CREATE', module: 'website', recordId: result.id, newValues: { slug: b.slug, title: b.title, sections: b.sections.length } });
    return this.page(ctx, result.id);
  }

  async publish(ctx: AccessContext, id: string, b: z.infer<typeof publishSchema>) {
    const p = await this.page(ctx, id);
    if (b.status === 'SCHEDULED' && (!b.publishAt || new Date(b.publishAt) <= new Date())) throw new DomainError('PUBLISH_AT_INVALID', 'Scheduled time must be in the future');
    const r = await this.prisma.page.update({ where: { id }, data: { status: b.status, publishAt: b.status === 'PUBLISHED' ? new Date() : b.publishAt ? new Date(b.publishAt) : null } });
    await this.audit.log(ctx, { action: `PUBLISH_${b.status}`, module: 'website', recordId: id, oldValues: { status: p.status }, newValues: { status: b.status, publishAt: b.publishAt } });
    return r;
  }

  async remove(ctx: AccessContext, id: string) {
    const p = await this.page(ctx, id);
    if (p.isSystem) throw new DomainError('SYSTEM_PAGE', 'System pages cannot be deleted; unpublish them instead');
    await this.prisma.page.delete({ where: { id } });
    await this.audit.log(ctx, { action: 'DELETE', module: 'website', recordId: id, oldValues: { slug: p.slug } });
    return { deleted: true };
  }

  async revisions(ctx: AccessContext, id: string) {
    await this.page(ctx, id);
    return this.prisma.pageRevision.findMany({ where: { pageId: id }, orderBy: { version: 'desc' }, select: { id: true, version: true, note: true, createdAt: true, createdById: true } });
  }

  async restore(ctx: AccessContext, id: string, revisionId: string) {
    const rev = await this.prisma.pageRevision.findFirst({ where: { id: revisionId, pageId: id } });
    if (!rev) throw notFound('Revision');
    const snap = rev.snapshot as unknown as z.infer<typeof pageSchema>;
    return this.save(ctx, snap, id, `Restored version ${rev.version}`);
  }

  async preview(ctx: AccessContext, id: string) {
    const p = await this.page(ctx, id);
    const token = this.site.previewToken(p.id);
    return { url: `${env().NEXT_PUBLIC_WEBSITE_URL}/${p.slug === 'home' ? '' : p.slug}?preview=${encodeURIComponent(token)}`, token, expiresIn: 3600 };
  }

  async menu(ctx: AccessContext, location: 'HEADER' | 'FOOTER' | 'TOPBAR') {
    const m = await this.prisma.menu.findUnique({ where: { institutionId_location: { institutionId: ctx.institutionId, location } }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
    if (!m) return { location, items: [] };
    const top = m.items.filter((i) => !i.parentId);
    return { location, items: top.map((t) => ({ ...t, children: m.items.filter((c) => c.parentId === t.id) })) };
  }

  async saveMenu(ctx: AccessContext, location: 'HEADER' | 'FOOTER' | 'TOPBAR', b: z.infer<typeof menuSchema>) {
    await this.prisma.$transaction(async (tx) => {
      const menu = await tx.menu.upsert({ where: { institutionId_location: { institutionId: ctx.institutionId, location } }, create: { institutionId: ctx.institutionId, location, name: location }, update: {} });
      await tx.menuItem.deleteMany({ where: { menuId: menu.id } });
      for (const [i, item] of b.items.entries()) {
        const parent = await tx.menuItem.create({ data: { menuId: menu.id, label: item.label, labelUr: item.labelUr, url: item.url, openInNew: item.openInNew, enabled: item.enabled, sortOrder: i } });
        if (item.children.length) {
          await tx.menuItem.createMany({ data: item.children.map((c, j) => ({ menuId: menu.id, parentId: parent.id, label: c.label, labelUr: c.labelUr, url: c.url, openInNew: c.openInNew, enabled: c.enabled, sortOrder: j })) });
        }
      }
    });
    await this.audit.log(ctx, { action: 'MENU_UPDATE', module: 'website', recordId: location, newValues: b });
    return this.menu(ctx, location);
  }
}

const loc = z.enum(['HEADER', 'FOOTER', 'TOPBAR']);

@ApiTags('Website CMS')
@Controller('website')
export class CmsController {
  constructor(private cms: CmsService) {}

  @Get('pages') @Permissions('website:read')
  pages(@CurrentUser() ctx: AccessContext, @Query('search') search?: string) { return this.cms.pages(ctx, search); }

  @Get('pages/:id') @Permissions('website:read')
  page(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.cms.page(ctx, id); }

  @Post('pages') @Permissions('website:create')
  create(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(pageSchema)) b: z.infer<typeof pageSchema>) { return this.cms.save(ctx, b); }

  @Put('pages/:id') @Permissions('website:update')
  update(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(pageSchema)) b: z.infer<typeof pageSchema>) { return this.cms.save(ctx, b, id); }

  @Post('pages/:id/publish') @Permissions('website:publish')
  publish(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(publishSchema)) b: z.infer<typeof publishSchema>) { return this.cms.publish(ctx, id, b); }

  @Delete('pages/:id') @Permissions('website:delete')
  remove(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.cms.remove(ctx, id); }

  @Get('pages/:id/revisions') @Permissions('website:read')
  revisions(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.cms.revisions(ctx, id); }

  @Post('pages/:id/revisions/:rid/restore') @Permissions('website:update')
  restore(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Param('rid', ParseUUIDPipe) rid: string) { return this.cms.restore(ctx, id, rid); }

  @Post('pages/:id/preview') @Permissions('website:read')
  preview(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.cms.preview(ctx, id); }

  @Get('menus/:location') @Permissions('website:read')
  menu(@CurrentUser() ctx: AccessContext, @Param('location', new ZodPipe(loc)) location: z.infer<typeof loc>) { return this.cms.menu(ctx, location); }

  @Put('menus/:location') @Permissions('website:update')
  saveMenu(@CurrentUser() ctx: AccessContext, @Param('location', new ZodPipe(loc)) location: z.infer<typeof loc>, @Body(new ZodPipe(menuSchema)) b: z.infer<typeof menuSchema>) {
    return this.cms.saveMenu(ctx, location, b);
  }
}

@Module({ controllers: [PublicSiteController, CmsController], providers: [PublicSiteService, CmsService], exports: [PublicSiteService] })
export class WebsiteModule {}
