import { z } from 'zod';
import { isoDate, isoDateTime, moneyStr, marksStr, uuid } from '@edusphere/validation';
import { byCampus, byInstitution, byOptionalCampus, CrudDef, via } from './crud.factory';

// zod helpers turning API strings into DB types
const d = isoDate.transform((s) => new Date(`${s}T00:00:00.000Z`));
const dOpt = isoDate.nullable().optional().transform((s) => (s ? new Date(`${s}T00:00:00.000Z`) : s === null ? null : undefined));
const ts = isoDateTime.transform((s) => new Date(s));
const tsOpt = isoDateTime.nullable().optional().transform((s) => (s ? new Date(s) : s === null ? null : undefined));
const str = (max = 200) => z.string().trim().min(1).max(max);
const optStr = (max = 500) => z.string().trim().max(max).nullable().optional();
const url = z.string().trim().max(1000).refine((v) => /^(https?:\/\/|\/)/.test(v), 'Must be an absolute URL or a site path');
const optUrl = url.nullable().optional().or(z.literal('').transform(() => null));
const bool = z.boolean();
const int = z.coerce.number().int();
const status = z.enum(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED']);
const time = z.string().regex(/^\d{2}:\d{2}$/, 'HH:MM');
const pct = z.union([z.string(), z.number()]).transform(String);
const sort = { sortOrder: 'asc' as const };

const W = 'Website CMS';

export const CRUD_DEFINITIONS: CrudDef[] = [
  // ---------------------------------------------------------------- WEBSITE
  {
    path: 'website/sliders', tag: W, model: 'slider', module: 'website', label: 'Hero sliders', scope: byInstitution, stamp: 'institution',
    create: z.object({ title: str(150), titleUr: optStr(150), subtitle: optStr(300), subtitleUr: optStr(300), imageUrl: url, ctaLabel: optStr(40), ctaUrl: optUrl, sortOrder: int.default(0), enabled: bool.default(true) }),
    search: ['title'], defaultSort: sort, sortable: ['sortOrder', 'title', 'createdAt'],
  },
  {
    path: 'website/news', tag: W, model: 'news', module: 'website', label: 'News', scope: byInstitution, stamp: 'institution',
    create: z.object({ title: str(200), titleUr: optStr(200), slug: z.string().regex(/^[a-z0-9-]+$/).optional(), excerpt: optStr(400), body: z.string().max(100_000), bodyUr: optStr(100_000), coverUrl: optUrl, isFeatured: bool.default(false), status: status.default('DRAFT'), publishAt: tsOpt }),
    search: ['title', 'excerpt'], filters: ['status', 'isFeatured'], sortable: ['createdAt', 'publishAt', 'title'], html: ['body', 'bodyUr'], slugFrom: 'title', revisions: true, publishable: true,
    exportColumns: [{ key: 'title', header: 'Title', width: 30 }, { key: 'status', header: 'Status' }, { key: 'publishAt', header: 'Published' }],
  },
  {
    path: 'website/events', tag: W, model: 'event', module: 'website', label: 'Events', scope: byOptionalCampus, stamp: 'optionalCampus',
    create: z.object({ campusId: uuid.nullable().optional(), title: str(200), titleUr: optStr(200), slug: z.string().regex(/^[a-z0-9-]+$/).optional(), description: optStr(50_000), startsAt: ts, endsAt: tsOpt, venue: optStr(200), coverUrl: optUrl, status: status.default('DRAFT'), publishAt: tsOpt }),
    search: ['title', 'venue'], filters: ['status'], defaultSort: { startsAt: 'desc' }, sortable: ['startsAt', 'title'], html: ['description'], slugFrom: 'title', revisions: true, publishable: true,
  },
  {
    path: 'website/announcements', tag: W, model: 'announcement', module: 'website', label: 'Announcements', scope: byOptionalCampus, stamp: 'optionalCampus',
    create: z.object({ campusId: uuid.nullable().optional(), title: str(200), titleUr: optStr(200), body: optStr(10_000), link: optUrl, audience: z.enum(['PUBLIC', 'STUDENTS', 'PARENTS', 'STAFF', 'ALL']).default('PUBLIC'), isTicker: bool.default(false), isEmergency: bool.default(false), priority: int.default(0), status: status.default('DRAFT'), startsAt: tsOpt, endsAt: tsOpt }),
    search: ['title'], filters: ['status', 'audience', 'isTicker'], sortable: ['createdAt', 'priority'], html: ['body'], revisions: true, publishable: true, publishField: 'startsAt',
  },
  {
    path: 'website/galleries', tag: W, model: 'gallery', module: 'website', label: 'Galleries', scope: byInstitution, stamp: 'institution',
    create: z.object({ title: str(150), titleUr: optStr(150), slug: z.string().regex(/^[a-z0-9-]+$/).optional(), type: z.enum(['PHOTO', 'VIDEO']).default('PHOTO'), coverUrl: optUrl, status: status.default('PUBLISHED'), eventDate: dOpt }),
    search: ['title'], filters: ['type', 'status'], slugFrom: 'title', include: { _count: { select: { images: true } } }, publishable: true, publishField: null,
  },
  {
    path: 'website/gallery-images', tag: W, model: 'galleryImage', module: 'website', label: 'Gallery items', scope: via('gallery', byInstitution), stamp: 'parent',
    parent: { field: 'galleryId', model: 'gallery', scope: byInstitution },
    create: z.object({ galleryId: uuid, imageUrl: optUrl, videoUrl: optUrl, caption: optStr(300), sortOrder: int.default(0) }),
    filters: ['galleryId'], defaultSort: sort,
  },
  {
    path: 'website/testimonials', tag: W, model: 'testimonial', module: 'website', label: 'Testimonials', scope: byInstitution, stamp: 'institution',
    create: z.object({ name: str(100), role: optStr(100), quote: str(1000), quoteUr: optStr(1000), photoUrl: optUrl, sortOrder: int.default(0), enabled: bool.default(true) }),
    search: ['name'], defaultSort: sort,
  },
  {
    path: 'website/achievements', tag: W, model: 'achievement', module: 'website', label: 'Achievements', scope: byInstitution, stamp: 'institution',
    create: z.object({ title: str(200), titleUr: optStr(200), description: optStr(5000), achievedOn: dOpt, imageUrl: optUrl, status: status.default('PUBLISHED'), sortOrder: int.default(0) }),
    search: ['title'], defaultSort: sort, publishable: true, publishField: null,
  },
  {
    path: 'website/faqs', tag: W, model: 'faq', module: 'website', label: 'FAQs', scope: byInstitution, stamp: 'institution',
    create: z.object({ category: str(60).default('General'), question: str(300), questionUr: optStr(300), answer: str(5000), answerUr: optStr(5000), sortOrder: int.default(0), enabled: bool.default(true) }),
    search: ['question', 'category'], filters: ['category'], defaultSort: sort, html: ['answer', 'answerUr'],
  },
  {
    path: 'website/facilities', tag: W, model: 'facility', module: 'website', label: 'Facilities', scope: byInstitution, stamp: 'institution',
    create: z.object({ name: str(120), nameUr: optStr(120), slug: z.string().regex(/^[a-z0-9-]+$/).optional(), category: z.enum(['GENERAL', 'LIBRARY', 'LABORATORY', 'TRANSPORT', 'HOSTEL', 'SPORTS']).default('GENERAL'), description: optStr(10_000), descriptionUr: optStr(10_000), icon: optStr(40), imageUrl: optUrl, sortOrder: int.default(0), enabled: bool.default(true) }),
    search: ['name'], filters: ['category'], defaultSort: sort, html: ['description', 'descriptionUr'], slugFrom: 'name',
  },
  {
    path: 'website/downloads', tag: W, model: 'download', module: 'website', label: 'Downloads', scope: byInstitution, stamp: 'institution',
    create: z.object({ title: str(200), titleUr: optStr(200), category: str(60).default('General'), fileUrl: url, isProspectus: bool.default(false), enabled: bool.default(true) }),
    search: ['title'], filters: ['category', 'isProspectus'],
  },
  {
    path: 'website/careers', tag: W, model: 'careerPost', module: 'website', label: 'Career advertisements', scope: byInstitution, stamp: 'institution',
    create: z.object({ title: str(200), department: optStr(100), description: z.string().max(20_000), closingDate: dOpt, status: status.default('DRAFT') }),
    search: ['title'], filters: ['status'], html: ['description'], publishable: true, publishField: null,
  },
  {
    path: 'website/societies', tag: W, model: 'studentSociety', module: 'website', label: 'Student societies', scope: byInstitution, stamp: 'institution',
    defaultSort: { name: 'asc' },
    create: z.object({ name: str(120), description: optStr(5000), imageUrl: optUrl, enabled: bool.default(true) }), search: ['name'],
  },
  {
    path: 'website/seo', tag: W, model: 'seoSetting', module: 'website', label: 'SEO settings', scope: byInstitution, stamp: 'institution',
    defaultSort: { path: 'asc' },
    create: z.object({ path: z.string().regex(/^\/[a-z0-9\-/]*$/), title: optStr(70), description: optStr(170), keywords: optStr(300), ogImage: optUrl, noIndex: bool.default(false) }), search: ['path'],
  },
  {
    path: 'website/translations', tag: W, model: 'translation', module: 'website', label: 'Translations', scope: byInstitution, stamp: 'institution',
    defaultSort: { key: 'asc' },
    create: z.object({ namespace: str(40), key: str(120), locale: z.enum(['en', 'ur']), value: str(2000) }), search: ['key', 'value'], filters: ['namespace', 'locale'],
  },
  {
    path: 'website/contact-inquiries', tag: W, model: 'contactInquiry', module: 'website', label: 'Contact form submissions', scope: byInstitution, stamp: 'institution', readOnly: true,
    create: z.object({ status: z.enum(['NEW', 'IN_PROGRESS', 'CLOSED']) }), search: ['name', 'email', 'subject'], filters: ['status'],
    exportColumns: [{ key: 'createdAt', header: 'Received' }, { key: 'name', header: 'Name' }, { key: 'email', header: 'Email' }, { key: 'phone', header: 'Phone' }, { key: 'subject', header: 'Subject', width: 30 }, { key: 'status', header: 'Status' }],
  },
  {
    path: 'website/newsletter-subscribers', tag: W, model: 'newsletterSubscriber', module: 'website', label: 'Newsletter subscribers', scope: byInstitution, stamp: 'institution', readOnly: true,
    create: z.object({ email: z.string().email() }), search: ['email'], exportColumns: [{ key: 'email', header: 'Email', width: 30 }, { key: 'createdAt', header: 'Subscribed' }],
  },

  // ---------------------------------------------------------------- INSTITUTION / ACADEMICS
  {
    path: 'campuses', shared: true, tag: 'Institution', model: 'campus', module: 'campuses', label: 'Campuses', scope: (s) => ({ institutionId: s.institutionId, id: { in: s.campusIds } }), stamp: 'institution',
    create: z.object({ code: z.string().regex(/^[A-Z0-9-]{2,10}$/), name: str(120), nameUr: optStr(120), address: optStr(300), city: optStr(60), phone: optStr(30), email: z.string().email().nullable().optional(), latitude: pct.nullable().optional(), longitude: pct.nullable().optional(), isActive: bool.default(true) }),
    search: ['name', 'code', 'city'], defaultSort: { name: 'asc' },
  },
  {
    path: 'departments', shared: true, tag: 'Institution', model: 'department', module: 'academics', label: 'Departments', scope: byOptionalCampus, stamp: 'optionalCampus', softDelete: true,
    create: z.object({ campusId: uuid.nullable().optional(), code: z.string().regex(/^[A-Z0-9-]{2,12}$/), name: str(120), nameUr: optStr(120), description: optStr(5000), headEmployeeId: uuid.nullable().optional(), isAcademic: bool.default(true), showOnWebsite: bool.default(true) }),
    search: ['name', 'code'], defaultSort: { name: 'asc' }, html: ['description'],
  },
  {
    path: 'academic-sessions', shared: true, tag: 'Academics', model: 'academicSession', module: 'academics', label: 'Academic sessions', scope: byInstitution, stamp: 'institution',
    create: z.object({ name: str(40), startDate: d, endDate: d, isAdmissionOpen: bool.default(false) }), defaultSort: { startDate: 'desc' },
  },
  {
    path: 'terms', shared: true, tag: 'Academics', model: 'term', module: 'academics', label: 'Terms & semesters', scope: via('session', byInstitution), stamp: 'parent',
    parent: { field: 'sessionId', model: 'academicSession', scope: byInstitution },
    create: z.object({ sessionId: uuid, name: str(60), type: z.enum(['TERM', 'SEMESTER']), sequence: int.pipe(z.number().min(1).max(12)), startDate: d, endDate: d }),
    filters: ['sessionId'], defaultSort: { sequence: 'asc' },
  },
  {
    path: 'shifts', shared: true, tag: 'Academics', model: 'shift', module: 'academics', label: 'Shifts', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, name: str(40), startTime: time, endTime: time }), filters: ['campusId'],
  },
  {
    path: 'period-definitions', shared: true, tag: 'Timetable', model: 'periodDefinition', module: 'timetable', label: 'Period timings', scope: via('shift', byCampus), stamp: 'parent',
    parent: { field: 'shiftId', model: 'shift', scope: byCampus },
    create: z.object({ shiftId: uuid, day: z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']).nullable().optional(), periodNo: int.pipe(z.number().min(1).max(16)), startTime: time, endTime: time, isBreak: bool.default(false) }),
    filters: ['shiftId', 'day'], defaultSort: { periodNo: 'asc' },
  },
  {
    path: 'holidays', shared: true, tag: 'Academics', model: 'holiday', module: 'academics', label: 'Holidays', scope: via('session', byInstitution), stamp: 'parent',
    parent: { field: 'sessionId', model: 'academicSession', scope: byInstitution },
    create: z.object({ sessionId: uuid, campusId: uuid.nullable().optional(), name: str(120), startDate: d, endDate: d }), filters: ['sessionId'], defaultSort: { startDate: 'asc' },
  },
  {
    path: 'calendar-events', shared: true, tag: 'Academics', model: 'calendarEvent', module: 'academics', label: 'Academic calendar', scope: byOptionalCampus, stamp: 'optionalCampus',
    create: z.object({ campusId: uuid.nullable().optional(), sessionId: uuid.nullable().optional(), title: str(150), titleUr: optStr(150), category: z.enum(['ACADEMIC', 'EXAM', 'HOLIDAY', 'EVENT', 'ADMISSION', 'MEETING']).default('ACADEMIC'), startDate: d, endDate: d, isPublic: bool.default(true) }),
    filters: ['sessionId', 'category'], defaultSort: { startDate: 'asc' }, search: ['title'],
  },
  {
    path: 'programs', shared: true, tag: 'Academics', model: 'program', module: 'academics', label: 'Programs', scope: byInstitution, stamp: 'institution',
    create: z.object({ departmentId: uuid.nullable().optional(), code: z.string().regex(/^[A-Z0-9-]{2,15}$/), name: str(120), nameUr: optStr(120), level: z.enum(['PRE_PRIMARY', 'PRIMARY', 'MIDDLE', 'SECONDARY', 'INTERMEDIATE', 'ADP', 'BS', 'OTHER']), examSystem: z.enum(['ANNUAL', 'SEMESTER']), durationYears: pct, totalSemesters: int.nullable().optional(), regNoFormat: optStr(60), description: optStr(10_000), showOnWebsite: bool.default(true), isActive: bool.default(true) }),
    search: ['name', 'code'], filters: ['level', 'examSystem'], defaultSort: { name: 'asc' }, html: ['description'],
  },
  {
    path: 'classes', personal: (o) => ({ id: { in: o.classIds } }), tag: 'Academics', model: 'class', module: 'academics', label: 'Classes', scope: byInstitution, stamp: 'institution',
    create: z.object({ programId: uuid.nullable().optional(), code: z.string().regex(/^[A-Z0-9-]{1,20}$/), name: str(80), nameUr: optStr(80), sequence: int }),
    search: ['name', 'code'], filters: ['programId'], defaultSort: { sequence: 'asc' }, include: { program: { select: { id: true, name: true, code: true } } },
  },
  {
    path: 'sections', personal: (o) => ({ id: { in: o.sectionIds } }), tag: 'Academics', model: 'section', module: 'academics', label: 'Sections', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, classId: uuid, shiftId: uuid.nullable().optional(), name: str(20), gender: z.enum(['COED', 'BOYS', 'GIRLS']).default('COED'), capacity: int.pipe(z.number().min(1).max(500)), roomId: uuid.nullable().optional(), isActive: bool.default(true) }),
    filters: ['classId', 'campusId', 'isActive'], defaultSort: { name: 'asc' },
    include: { class: { select: { id: true, name: true, sequence: true } }, campus: { select: { id: true, name: true } }, shift: { select: { name: true } }, _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } },
  },
  {
    path: 'subjects', personal: (o) => ({ id: { in: o.subjectIds } }),
    // subjects?sectionId= : what is taught in that section (a teacher: only what they teach there)
    paramFilters: { sectionId: (id, o) => (o?.pairs ? { id: { in: o.pairs.filter((p) => p.sectionId === id && p.subjectId).map((p) => p.subjectId as string) } } : { curriculum: { some: { class: { sections: { some: { id } } } } } }) }, tag: 'Academics', model: 'subject', module: 'academics', label: 'Subjects', scope: byInstitution, stamp: 'institution',
    create: z.object({ departmentId: uuid.nullable().optional(), code: z.string().regex(/^[A-Z0-9-]{2,15}$/), name: str(100), nameUr: optStr(100), hasPractical: bool.default(false), isActive: bool.default(true) }),
    search: ['name', 'code'], defaultSort: { name: 'asc' },
  },
  {
    path: 'curriculum', personal: (o) => ({ classId: { in: o.classIds }, subjectId: { in: o.subjectIds } }), tag: 'Academics', model: 'curriculum', module: 'academics', label: 'Curriculum / courses', scope: via('class', byInstitution), stamp: 'parent',
    parent: { field: 'classId', model: 'class', scope: byInstitution },
    create: z.object({ classId: uuid, subjectId: uuid, courseCode: optStr(20), creditHours: pct.default('0'), weeklyPeriods: int.pipe(z.number().min(0).max(20)), requiresLab: bool.default(false), isElective: bool.default(false), electiveGroup: optStr(40), totalMarks: marksStr.default('100'), passMarks: marksStr.default('33'), syllabus: z.array(z.object({ week: z.number().optional(), topic: z.string() })).optional() }),
    filters: ['classId'], include: { subject: { select: { id: true, name: true, code: true } } },
  },
  {
    path: 'classrooms', shared: true, tag: 'Academics', model: 'classroom', module: 'academics', label: 'Classrooms & labs', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, code: z.string().regex(/^[A-Z0-9-]{1,15}$/), name: str(80), capacity: int.pipe(z.number().min(1).max(1000)), isLab: bool.default(false), labType: optStr(40) }),
    search: ['name', 'code'], filters: ['campusId', 'isLab'], defaultSort: { code: 'asc' },
  },

  // ---------------------------------------------------------------- HR masters
  {
    path: 'designations', tag: 'HR', model: 'designation', module: 'employees', label: 'Designations', scope: byInstitution, stamp: 'institution',
    create: z.object({ name: str(80), grade: optStr(20) }), search: ['name'], defaultSort: { name: 'asc' },
  },
  {
    path: 'leave-types', shared: true, tag: 'HR', model: 'leaveType', module: 'leave', label: 'Leave types', scope: byInstitution, stamp: 'institution',
    defaultSort: { name: 'asc' },
    create: z.object({ code: z.string().regex(/^[A-Z]{2,10}$/), name: str(60), annualQuota: pct, isPaid: bool.default(true), appliesTo: z.enum(['EMPLOYEE', 'STUDENT']).default('EMPLOYEE') }),
  },
  {
    path: 'salary-components', tag: 'Payroll', model: 'salaryComponent', module: 'payroll', label: 'Salary components', scope: byInstitution, stamp: 'institution',
    defaultSort: { code: 'asc' },
    create: z.object({ code: z.string().regex(/^[A-Z0-9_]{2,15}$/), name: str(80), type: z.enum(['ALLOWANCE', 'DEDUCTION', 'BONUS', 'OVERTIME']), calcType: z.enum(['FIXED', 'PERCENT_OF_BASIC']), defaultValue: moneyStr.default('0'), isTaxable: bool.default(true), isActive: bool.default(true) }),
  },
  {
    path: 'tax-slabs', tag: 'Payroll', model: 'taxSlab', module: 'payroll', label: 'Income tax slabs', scope: byInstitution, stamp: 'institution',
    create: z.object({ fiscalYear: z.string().regex(/^\d{4}-\d{2}$/), minIncome: moneyStr, maxIncome: moneyStr.nullable().optional(), fixedAmount: moneyStr.default('0'), rate: z.union([z.string(), z.number()]).transform(String).refine((v) => Number(v) >= 0 && Number(v) < 1, 'Rate as a fraction, e.g. 0.05') }),
    filters: ['fiscalYear'], defaultSort: { minIncome: 'asc' },
  },

  // ---------------------------------------------------------------- FINANCE masters
  {
    path: 'finance/fee-types', shared: true, tag: 'Finance', model: 'feeType', module: 'fees', label: 'Fee types', scope: byInstitution, stamp: 'institution',
    create: z.object({ code: z.string().regex(/^[A-Z_]{2,20}$/), name: str(80), nameUr: optStr(80), isRefundable: bool.default(false), ledgerAccountId: uuid }), search: ['name', 'code'],
  },
  {
    path: 'finance/discounts', shared: true, tag: 'Finance', model: 'discount', module: 'fees', label: 'Discounts & concessions', scope: byInstitution, stamp: 'institution',
    create: z.object({ name: str(80), category: z.enum(['SIBLING', 'STAFF_CHILD', 'MERIT', 'NEED_BASED', 'WAIVER', 'OTHER']), type: z.enum(['PERCENT', 'FIXED']), value: moneyStr, feeTypeCodes: z.array(z.string()).default(['TUITION']), isActive: bool.default(true) }),
  },
  {
    path: 'finance/scholarships', shared: true, tag: 'Finance', model: 'scholarship', module: 'fees', label: 'Scholarships', scope: byInstitution, stamp: 'institution',
    create: z.object({ name: str(100), description: optStr(3000), type: z.enum(['PERCENT', 'FIXED']), value: moneyStr, feeTypeCodes: z.array(z.string()).default(['TUITION']), criteria: optStr(1000), showOnWebsite: bool.default(true), isActive: bool.default(true) }),
    html: ['description'],
  },
  {
    path: 'finance/student-discounts', personal: (o) => ({ studentId: { in: o.studentIds } }), tag: 'Finance', model: 'studentDiscount', module: 'fees', label: 'Student concessions', scope: (s) => ({ OR: [{ discount: { institutionId: s.institutionId } }, { scholarship: { institutionId: s.institutionId } }] }), stamp: 'parent',
    parent: { field: 'studentId', model: 'student', scope: byInstitution },
    create: z.object({ studentId: uuid, discountId: uuid.nullable().optional(), scholarshipId: uuid.nullable().optional(), validFrom: d, validTo: dOpt }),
    filters: ['studentId'], include: { discount: true, scholarship: true },
  },
  {
    path: 'finance/bank-accounts', tag: 'Finance', model: 'bankAccount', module: 'accounting', label: 'Bank accounts', scope: byInstitution, stamp: 'institution',
    create: z.object({ campusId: uuid.nullable().optional(), title: str(100), bankName: str(100), branch: optStr(100), accountNo: str(40), iban: optStr(34), ledgerAccountId: uuid, showOnChallan: bool.default(true), isActive: bool.default(true) }),
  },
  {
    path: 'finance/accounts', tag: 'Finance', model: 'chartOfAccount', module: 'accounting', label: 'Chart of accounts', scope: byInstitution, stamp: 'institution',
    create: z.object({ code: z.string().regex(/^\d{3,8}$/), name: str(100), type: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']), parentId: uuid.nullable().optional(), isActive: bool.default(true) }),
    search: ['name', 'code'], filters: ['type'], defaultSort: { code: 'asc' },
  },

  // ---------------------------------------------------------------- LIBRARY masters
  { path: 'library/authors', shared: true, tag: 'Library', model: 'author', module: 'library', label: 'Authors', scope: byInstitution, stamp: 'institution', create: z.object({ name: str(120) }), search: ['name'], defaultSort: { name: 'asc' } },
  { path: 'library/publishers', shared: true, tag: 'Library', model: 'publisher', module: 'library', label: 'Publishers', scope: byInstitution, stamp: 'institution', create: z.object({ name: str(120) }), search: ['name'], defaultSort: { name: 'asc' } },
  { path: 'library/categories', shared: true, tag: 'Library', model: 'bookCategory', module: 'library', label: 'Book categories', scope: byInstitution, stamp: 'institution', create: z.object({ name: str(80) }), search: ['name'], defaultSort: { name: 'asc' } },

  // ---------------------------------------------------------------- TRANSPORT
  {
    path: 'transport/vehicles', tag: 'Transport', model: 'vehicle', module: 'transport', label: 'Vehicles', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, registrationNo: str(20), type: z.enum(['BUS', 'COASTER', 'VAN', 'CAR']).default('BUS'), make: optStr(40), model: optStr(40), capacity: int.pipe(z.number().min(1).max(120)), insuranceExpiry: dOpt, fitnessExpiry: dOpt, routePermitExpiry: dOpt, gpsDeviceId: optStr(60), isActive: bool.default(true) }),
    search: ['registrationNo'], filters: ['campusId', 'isActive'],
    exportColumns: [{ key: 'registrationNo', header: 'Registration' }, { key: 'type', header: 'Type' }, { key: 'capacity', header: 'Capacity' }, { key: 'insuranceExpiry', header: 'Insurance expiry' }, { key: 'fitnessExpiry', header: 'Fitness expiry' }],
  },
  {
    path: 'transport/drivers', tag: 'Transport', model: 'driver', module: 'transport', label: 'Drivers', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, employeeId: uuid.nullable().optional(), fullName: str(100), phone: str(20), licenseNo: str(30), licenseExpiry: d, isActive: bool.default(true) }), search: ['fullName', 'licenseNo'],
  },
  {
    path: 'transport/routes', tag: 'Transport', model: 'route', module: 'transport', label: 'Routes', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, name: str(80), vehicleId: uuid.nullable().optional(), driverId: uuid.nullable().optional(), monthlyFee: moneyStr, isActive: bool.default(true) }),
    search: ['name'], include: { vehicle: true, driver: true, _count: { select: { allocations: { where: { status: 'ACTIVE' } }, stops: true } } },
  },
  {
    path: 'transport/stops', tag: 'Transport', model: 'routeStop', module: 'transport', label: 'Route stops', scope: via('route', byCampus), stamp: 'parent',
    parent: { field: 'routeId', model: 'route', scope: byCampus },
    create: z.object({ routeId: uuid, name: str(100), sortOrder: int, pickupTime: time.nullable().optional(), dropTime: time.nullable().optional(), feeOverride: moneyStr.nullable().optional() }), filters: ['routeId'], defaultSort: sort,
  },
  {
    path: 'transport/maintenance', tag: 'Transport', model: 'vehicleMaintenance', module: 'transport', label: 'Vehicle maintenance', scope: via('vehicle', byCampus), stamp: 'parent',
    parent: { field: 'vehicleId', model: 'vehicle', scope: byCampus },
    create: z.object({ vehicleId: uuid, date: d, type: str(60), description: optStr(1000), cost: moneyStr, odometer: int.nullable().optional() }), filters: ['vehicleId'], defaultSort: { date: 'desc' },
  },

  // ---------------------------------------------------------------- HOSTEL
  {
    path: 'hostel/hostels', tag: 'Hostel', model: 'hostel', module: 'hostel', label: 'Hostels', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, name: str(80), gender: z.enum(['COED', 'BOYS', 'GIRLS']), wardenId: uuid.nullable().optional(), monthlyFee: moneyStr.default('0'), messFee: moneyStr.default('0') }),
    include: { _count: { select: { rooms: true } } },
  },
  {
    path: 'hostel/rooms', tag: 'Hostel', model: 'hostelRoom', module: 'hostel', label: 'Hostel rooms', scope: via('hostel', byCampus), stamp: 'parent',
    parent: { field: 'hostelId', model: 'hostel', scope: byCampus },
    defaultSort: { roomNo: 'asc' },
    create: z.object({ hostelId: uuid, block: str(20), floor: int, roomNo: str(20), capacity: int.pipe(z.number().min(1).max(20)), roomType: z.enum(['SINGLE', 'SHARED', 'DORMITORY']).default('SHARED') }),
    filters: ['hostelId'], include: { beds: { include: { allocations: { where: { status: 'ACTIVE' }, select: { studentId: true } } } } },
  },
  {
    path: 'hostel/beds', tag: 'Hostel', model: 'hostelBed', module: 'hostel', label: 'Beds', scope: via('room', via('hostel', byCampus)), stamp: 'parent',
    parent: { field: 'roomId', model: 'hostelRoom', scope: via('hostel', byCampus) },
    defaultSort: { bedNo: 'asc' },
    create: z.object({ roomId: uuid, bedNo: str(10), isActive: bool.default(true) }), filters: ['roomId'],
  },

  // ---------------------------------------------------------------- INVENTORY
  {
    path: 'inventory/suppliers', tag: 'Inventory', model: 'supplier', module: 'inventory', label: 'Suppliers', scope: byInstitution, stamp: 'institution',
    create: z.object({ name: str(120), contactPerson: optStr(100), phone: optStr(30), email: z.string().email().nullable().optional(), address: optStr(300), ntn: optStr(20) }), search: ['name'],
  },
  {
    path: 'inventory/items', tag: 'Inventory', model: 'inventoryItem', module: 'inventory', label: 'Inventory items', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, sku: z.string().regex(/^[A-Z0-9-]{2,20}$/), name: str(120), category: z.enum(['STATIONERY', 'FURNITURE', 'COMPUTER', 'LAB_EQUIPMENT', 'SPORTS', 'CLEANING', 'ELECTRICAL', 'OTHER']), unit: str(10).default('pcs'), isAsset: bool.default(false), reorderLevel: pct.default('0') }),
    update: z.object({ name: str(120).optional(), category: z.string().optional(), unit: str(10).optional(), reorderLevel: pct.optional() }),
    search: ['name', 'sku'], filters: ['campusId', 'category', 'isAsset'],
    exportColumns: [{ key: 'sku', header: 'SKU' }, { key: 'name', header: 'Item', width: 30 }, { key: 'category', header: 'Category' }, { key: 'quantityOnHand', header: 'On hand', align: 'right' }, { key: 'reorderLevel', header: 'Reorder level', align: 'right' }],
  },
  {
    path: 'inventory/assets', tag: 'Inventory', model: 'asset', module: 'inventory', label: 'Assets', scope: via('item', byCampus), stamp: 'parent',
    parent: { field: 'itemId', model: 'inventoryItem', scope: byCampus },
    create: z.object({ itemId: uuid, tagNo: str(30), serialNo: optStr(60), location: optStr(100), assignedTo: optStr(100), status: z.enum(['IN_USE', 'IN_STORE', 'UNDER_REPAIR', 'DAMAGED', 'DISPOSED']).default('IN_USE'), purchaseDate: dOpt, cost: moneyStr.nullable().optional(), disposedAt: dOpt, notes: optStr(1000) }),
    search: ['tagNo', 'serialNo', 'assignedTo'], filters: ['status', 'itemId'], include: { item: { select: { name: true, sku: true } } },
  },
  {
    path: 'inventory/purchase-requests', tag: 'Inventory', model: 'purchaseRequest', module: 'inventory', label: 'Purchase requests', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, title: str(150), items: z.array(z.object({ itemId: uuid.optional(), name: z.string(), quantity: z.number().positive(), estimatedCost: z.string().optional() })).min(1), justification: optStr(2000) }),
    filters: ['status'],
  },

  // ---------------------------------------------------------------- FRONT DESK
  {
    path: 'frontdesk/inquiries', tag: 'Front Desk', model: 'inquiry', module: 'frontdesk', label: 'Inquiries', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, type: z.enum(['ADMISSION', 'GENERAL', 'FEE', 'COMPLAINT']).default('ADMISSION'), name: str(100), phone: str(20), email: z.string().email().nullable().optional(), details: optStr(2000), source: z.enum(['WALK_IN', 'PHONE', 'WEBSITE', 'SOCIAL', 'REFERRAL']).default('WALK_IN'), status: z.enum(['OPEN', 'FOLLOW_UP', 'CONVERTED', 'CLOSED']).default('OPEN'), followUpAt: tsOpt }),
    search: ['name', 'phone'], filters: ['status', 'type', 'campusId'], sortable: ['createdAt', 'followUpAt'],
  },
  {
    path: 'frontdesk/calls', tag: 'Front Desk', model: 'callLog', module: 'frontdesk', label: 'Call log', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, direction: z.enum(['INCOMING', 'OUTGOING']), name: str(100), phone: str(20), purpose: optStr(200), notes: optStr(2000), callAt: ts.optional() }),
    search: ['name', 'phone'], filters: ['direction'], defaultSort: { callAt: 'desc' },
  },
  {
    path: 'frontdesk/postal', tag: 'Front Desk', model: 'postalRecord', module: 'frontdesk', label: 'Postal dispatch & receipt', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, direction: z.enum(['DISPATCH', 'RECEIVE']), referenceNo: optStr(40), party: str(150), courier: optStr(60), date: d, notes: optStr(1000) }),
    search: ['party', 'referenceNo'], filters: ['direction'], defaultSort: { date: 'desc' },
  },
  {
    path: 'frontdesk/appointments', tag: 'Front Desk', model: 'appointment', module: 'frontdesk', label: 'Appointments', scope: byCampus, stamp: 'campus',
    create: z.object({ campusId: uuid, visitorName: str(100), phone: optStr(20), withPerson: str(100), scheduledAt: ts, purpose: optStr(500), status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']).default('PENDING') }),
    search: ['visitorName', 'withPerson'], filters: ['status'], defaultSort: { scheduledAt: 'asc' },
  },

  // ---------------------------------------------------------------- TEMPLATES
  {
    path: 'communication/templates', shared: true, tag: 'Communication', model: 'notificationTemplate', module: 'communication', label: 'Message templates', scope: byInstitution, stamp: 'institution',
    defaultSort: { code: 'asc' },
    create: z.object({ code: z.string().regex(/^[A-Z_]{3,40}$/), channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP', 'PUSH']), locale: z.enum(['en', 'ur']).default('en'), subject: optStr(200), body: str(10_000), isActive: bool.default(true) }),
    search: ['code'], filters: ['channel', 'locale'],
  },
  {
    path: 'certificates/templates', shared: true, tag: 'Certificates', model: 'documentTemplate', module: 'certificates', label: 'Document templates', scope: byInstitution, stamp: 'institution',
    defaultSort: { name: 'asc' },
    create: z.object({ type: z.string().regex(/^[A-Z_]{3,40}$/), name: str(100), body: str(50_000), pageSize: z.enum(['A4', 'A5', 'LETTER']).default('A4'), orientation: z.enum(['portrait', 'landscape']).default('portrait'), isActive: bool.default(true) }),
    search: ['name', 'type'], filters: ['type'],
  },
];
