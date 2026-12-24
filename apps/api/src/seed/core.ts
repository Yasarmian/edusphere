/* eslint-disable no-console */
import { Prisma, PrismaClient } from '@prisma/client';
import { ALL_PERMISSIONS, expandGrants, SYSTEM_ROLES } from '@edusphere/types';
import { DEFAULT_CHART, ACC } from '../modules/finance/ledger.service';

/**
 * Core data every installation needs (safe for production):
 * permissions, system roles, chart of accounts, fee types, grading scale,
 * leave types, salary components, notification & certificate templates,
 * and the minimal website pages/menus. Idempotent.
 */
export async function seedCore(prisma: PrismaClient, inst: { name: string; shortName: string; email?: string; phone?: string; address?: string }) {
  // permissions
  for (const code of ALL_PERMISSIONS) {
    const [module, action] = code.split(':');
    await prisma.permission.upsert({ where: { code }, create: { code, module, action }, update: {} });
  }
  const perms = await prisma.permission.findMany();
  const permId = new Map(perms.map((p) => [p.code, p.id]));

  let institution = await prisma.institution.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!institution) {
    institution = await prisma.institution.create({ data: { name: inst.name, shortName: inst.shortName, type: 'SCHOOL_AND_COLLEGE', email: inst.email, phone: inst.phone, address: inst.address } });
  }
  const institutionId = institution.id;

  for (const r of SYSTEM_ROLES) {
    const role = await prisma.role.upsert({
      where: { institutionId_code: { institutionId, code: r.code } },
      create: { institutionId, code: r.code, name: r.name, isSystem: true, dataScope: r.dataScope },
      update: { name: r.name, dataScope: r.dataScope },
    });
    const codes = expandGrants(r.grants);
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({ data: codes.map((c) => ({ roleId: role.id, permissionId: permId.get(c)! })), skipDuplicates: true });
  }

  for (const a of DEFAULT_CHART) {
    await prisma.chartOfAccount.upsert({ where: { institutionId_code: { institutionId, code: a.code } }, create: { ...a, institutionId, isSystem: true }, update: {} });
  }
  const acc = async (code: string) => (await prisma.chartOfAccount.findUniqueOrThrow({ where: { institutionId_code: { institutionId, code } } })).id;

  const feeTypes: Array<[string, string, string, string, boolean]> = [
    ['ADMISSION', 'Admission Fee', 'داخلہ فیس', ACC.ADMISSION, false], ['REGISTRATION', 'Registration Fee', 'رجسٹریشن فیس', ACC.ADMISSION, false],
    ['TUITION', 'Tuition Fee', 'ٹیوشن فیس', ACC.TUITION, false], ['EXAM', 'Examination Fee', 'امتحانی فیس', ACC.EXAM, false],
    ['LAB', 'Laboratory Fee', 'لیبارٹری فیس', ACC.LAB, false], ['LIBRARY', 'Library Fee', 'لائبریری فیس', ACC.LIBRARY, false],
    ['TRANSPORT', 'Transport Fee', 'ٹرانسپورٹ فیس', ACC.TRANSPORT, false], ['HOSTEL', 'Hostel Fee', 'ہاسٹل فیس', ACC.HOSTEL, false],
    ['MESS', 'Mess Charges', 'میس چارجز', ACC.HOSTEL, false], ['SECURITY', 'Security Deposit (refundable)', 'سیکیورٹی', ACC.SECURITY_DEPOSITS, true],
    ['ANNUAL', 'Annual Charges', 'سالانہ چارجز', ACC.ANNUAL, false], ['MISC', 'Miscellaneous Charges', 'متفرق', ACC.MISC, false], ['FINE', 'Fine', 'جرمانہ', ACC.FINE, false],
  ];
  for (const [code, name, nameUr, account, refundable] of feeTypes) {
    await prisma.feeType.upsert({ where: { institutionId_code: { institutionId, code } }, create: { institutionId, code, name, nameUr, ledgerAccountId: await acc(account), isRefundable: refundable }, update: {} });
  }

  if (!(await prisma.gradingScale.count({ where: { institutionId } }))) {
    await prisma.gradingScale.create({
      data: {
        institutionId, name: 'Standard (Percentage & GPA)', type: 'GPA', passPercentage: '33', isDefault: true, roundingDecimals: 2,
        rules: { create: [
          { minPercent: '90', maxPercent: '100', grade: 'A+', gradePoint: '4.00', isPass: true, remark: 'Outstanding' },
          { minPercent: '80', maxPercent: '89.99', grade: 'A', gradePoint: '3.70', isPass: true, remark: 'Excellent' },
          { minPercent: '70', maxPercent: '79.99', grade: 'B', gradePoint: '3.00', isPass: true, remark: 'Very good' },
          { minPercent: '60', maxPercent: '69.99', grade: 'C', gradePoint: '2.50', isPass: true, remark: 'Good' },
          { minPercent: '50', maxPercent: '59.99', grade: 'D', gradePoint: '2.00', isPass: true, remark: 'Satisfactory' },
          { minPercent: '33', maxPercent: '49.99', grade: 'E', gradePoint: '1.00', isPass: true, remark: 'Pass' },
          { minPercent: '0', maxPercent: '32.99', grade: 'F', gradePoint: '0.00', isPass: false, remark: 'Fail' },
        ] },
      },
    });
  }

  const leaveTypes: Array<[string, string, string, boolean, string]> = [['CL', 'Casual Leave', '10', true, 'EMPLOYEE'], ['SL', 'Sick Leave', '8', true, 'EMPLOYEE'], ['EL', 'Earned Leave', '20', true, 'EMPLOYEE'], ['LWP', 'Leave Without Pay', '0', false, 'EMPLOYEE'], ['STU', 'Student Leave', '0', true, 'STUDENT']];
  for (const [code, name, quota, isPaid, appliesTo] of leaveTypes) await prisma.leaveType.upsert({ where: { institutionId_code: { institutionId, code } }, create: { institutionId, code, name, annualQuota: quota, isPaid, appliesTo }, update: {} });

  const comps: Array<[string, string, 'ALLOWANCE' | 'DEDUCTION' | 'BONUS' | 'OVERTIME', 'FIXED' | 'PERCENT_OF_BASIC', string, boolean]> = [
    ['HRA', 'House Rent Allowance', 'ALLOWANCE', 'PERCENT_OF_BASIC', '45', true], ['MED', 'Medical Allowance', 'ALLOWANCE', 'PERCENT_OF_BASIC', '10', false],
    ['CONV', 'Conveyance Allowance', 'ALLOWANCE', 'FIXED', '5000', true], ['EOBI', 'EOBI Contribution', 'DEDUCTION', 'FIXED', '370', false],
    ['PF', 'Provident Fund', 'DEDUCTION', 'PERCENT_OF_BASIC', '5', false], ['BONUS', 'Performance Bonus', 'BONUS', 'FIXED', '0', true], ['OT', 'Overtime', 'OVERTIME', 'FIXED', '0', true],
  ];
  for (const [code, name, type, calcType, defaultValue, isTaxable] of comps) await prisma.salaryComponent.upsert({ where: { institutionId_code: { institutionId, code } }, create: { institutionId, code, name, type, calcType, defaultValue, isTaxable }, update: {} });

  const templates: Array<[string, string, Prisma.NotificationTemplateCreateManyInput['channel'], string | null, string]> = [
    ['STUDENT_ABSENT', 'en', 'SMS', null, 'Dear parent, {{student}} was absent on {{date}}. - School Administration'],
    ['STUDENT_ABSENT', 'ur', 'SMS', null, 'محترم والدین، {{student}} آج {{date}} کو غیر حاضر تھے۔'],
    ['STUDENT_ABSENT', 'en', 'IN_APP', 'Absence alert', '{{student}} was marked absent on {{date}}.'],
    ['FEE_GENERATED', 'en', 'SMS', null, 'Fee challan {{challan}} of {{amount}} for {{student}} is due on {{due}}.'],
    ['FEE_GENERATED', 'en', 'IN_APP', 'New fee challan', 'Challan {{challan}} ({{amount}}) is due on {{due}}.'],
    ['FEE_PAYMENT', 'en', 'SMS', null, 'Payment of {{amount}} received for {{student}}. Receipt {{receipt}}. Thank you.'],
    ['FEE_PAYMENT', 'en', 'IN_APP', 'Payment received', '{{amount}} received. Receipt {{receipt}}.'],
    ['FEE_OVERDUE', 'en', 'SMS', null, 'Fee challan {{challan}} for {{student}} is overdue. Please pay to avoid further fines.'],
    ['RESULT_PUBLISHED', 'en', 'SMS', null, '{{exam}} result for {{student}} is now available on the parent portal.'],
    ['RESULT_PUBLISHED', 'en', 'IN_APP', 'Result published', '{{exam}} result for {{student}} is available.'],
    ['LEAVE_DECISION', 'en', 'IN_APP', 'Leave {{status}}', 'Your leave from {{from}} to {{to}} was {{status}}.'],
    ['PASSWORD_RESET', 'en', 'EMAIL', 'Reset your password', '<p>Dear {{name}},</p><p>Reset your password within 30 minutes: <a href="{{link}}">{{link}}</a></p>'],
  ];
  for (const [code, locale, channel, subject, body] of templates) {
    await prisma.notificationTemplate.upsert({ where: { institutionId_code_channel_locale: { institutionId, code, channel, locale } }, create: { institutionId, code, locale, channel, subject, body }, update: {} });
  }

  const certs: Array<[string, string, string, string?]> = [
    ['BONAFIDE', 'Bonafide Certificate', '<h1>Bonafide Certificate</h1><p>This is to certify that {{student_name}}, {{son_daughter}} of {{father_name}}, Registration No. {{registration_no}}, is a bonafide student of {{institution}}, studying in {{class}} (Section {{section}}) during the academic session {{session}}.</p><p>{{his_her}} date of birth as per our record is {{dob}}.</p><p>This certificate is issued on request for {{purpose}}.</p><p>Date: {{date}}</p>'],
    ['CHARACTER', 'Character Certificate', '<h1>Character Certificate</h1><p>This is to certify that {{student_name}}, {{son_daughter}} of {{father_name}} (Registration No. {{registration_no}}), remained a student of this institution. To the best of our knowledge {{he_she}} bears a good moral character and was not involved in any activity against the rules of the institution.</p><p>We wish {{his_her}} success in life.</p><p>Date: {{date}}</p>'],
    ['SCHOOL_LEAVING', 'School Leaving Certificate', '<h1>School Leaving Certificate</h1><p>Certified that {{student_name}}, {{son_daughter}} of {{father_name}}, Registration No. {{registration_no}}, was admitted to this school on {{admission_date}} and left on {{leaving_date}} while studying in {{class}}.</p><p>Date of birth (as per admission register): {{dob}}. Conduct: {{conduct}}. All dues have been cleared.</p><p>Date: {{date}}</p>'],
    ['COLLEGE_LEAVING', 'College Leaving Certificate', '<h1>College Leaving Certificate</h1><p>Certified that {{student_name}}, {{son_daughter}} of {{father_name}}, Registration No. {{registration_no}}, studied {{program}} at {{institution}} from {{admission_date}} to {{leaving_date}}. Conduct: {{conduct}}.</p><p>Date: {{date}}</p>'],
    ['MIGRATION', 'Migration Certificate', '<h1>Migration Certificate</h1><p>The institution has no objection to the migration of {{student_name}}, {{son_daughter}} of {{father_name}} (Registration No. {{registration_no}}), currently in {{class}}, to another institution.</p><p>Date: {{date}}</p>'],
    ['TRANSFER', 'Transfer Certificate', '<h1>Transfer Certificate</h1><p>{{student_name}}, {{son_daughter}} of {{father_name}}, Registration No. {{registration_no}}, studying in {{class}}, is transferred from {{institution}} with effect from {{leaving_date}}.</p><p>Date: {{date}}</p>'],
    ['NO_DUES', 'No-Dues Certificate', '<h1>No-Dues Certificate</h1><p>Certified that no fee, library or other dues are outstanding against {{student_name}} (Registration No. {{registration_no}}) as of {{date}}.</p>'],
    ['FEE_CLEARANCE', 'Fee Clearance Certificate', '<h1>Fee Clearance Certificate</h1><p>This is to certify that {{student_name}}, {{son_daughter}} of {{father_name}} (Registration No. {{registration_no}}), has paid all fees due up to {{date}}.</p>'],
    ['REGISTRATION', 'Registration Certificate', '<h1>Registration Certificate</h1><p>{{student_name}}, {{son_daughter}} of {{father_name}}, has been registered at {{institution}} under Registration No. {{registration_no}} with effect from {{admission_date}} in {{class}} for the session {{session}}.</p>'],
    ['MERIT', 'Merit Certificate', '<h1>Certificate of Merit</h1><p>Awarded to {{student_name}} of {{class}} for securing {{position}} position in {{exam}} with {{percentage}} marks.</p><p>Date: {{date}}</p>', 'landscape'],
    ['EXPERIENCE', 'Experience Certificate', '<h1>Experience Certificate</h1><p>This is to certify that {{employee_name}} (Employee No. {{employee_no}}) has served {{institution}} as {{designation}} in the {{department}} department from {{joining_date}} to {{leaving_date}}.</p><p>During this period {{his_her}} performance and conduct were found satisfactory.</p><p>Date: {{date}}</p>'],
    ['SALARY', 'Salary Certificate', '<h1>Salary Certificate</h1><p>This is to certify that {{employee_name}} (Employee No. {{employee_no}}) is working as {{designation}} at {{institution}} since {{joining_date}}. {{his_her}} current basic salary is {{salary}} per month.</p><p>Date: {{date}}</p>'],
  ];
  for (const [type, name, body, orientation] of certs) {
    await prisma.documentTemplate.upsert({ where: { institutionId_type_name: { institutionId, type, name } }, create: { institutionId, type, name, body, orientation: orientation ?? 'portrait' }, update: {} });
  }

  await prisma.websiteSetting.upsert({
    where: { institutionId },
    create: {
      institutionId, siteName: institution.name, tagline: 'Knowledge · Character · Excellence', phone: inst.phone, email: inst.email, address: inst.address,
      statsConfig: { students: { mode: 'auto' }, teachers: { mode: 'auto' }, programs: { mode: 'auto' }, campuses: { mode: 'auto' }, years: { mode: 'manual', value: 25, label: 'Years of Excellence' } },
      admissionBanner: { enabled: true, title: 'Admissions Open', subtitle: 'Apply online for the new academic session', ctaLabel: 'Apply Online' },
    },
    update: {},
  });

  // system pages (published, editable through the CMS)
  const systemPages: Array<[string, string, string]> = [
    ['home', 'Home', 'ہوم'], ['about', 'About Us', 'ہمارے بارے میں'], ['history', 'Our History', 'تاریخ'], ['vision-mission', 'Vision & Mission', 'وژن اور مشن'],
    ['principal-message', "Principal's Message", 'پرنسپل کا پیغام'], ['director-message', "Director's Message", 'ڈائریکٹر کا پیغام'],
    ['admission-information', 'Admission Information', 'داخلہ معلومات'], ['library', 'Library', 'لائبریری'], ['laboratories', 'Laboratories', 'لیبارٹریز'],
    ['transport', 'Transport', 'ٹرانسپورٹ'], ['hostel', 'Hostel', 'ہاسٹل'], ['sports', 'Sports', 'کھیل'], ['alumni', 'Alumni', 'سابق طلباء'],
    ['privacy-policy', 'Privacy Policy', 'رازداری کی پالیسی'], ['terms', 'Terms & Conditions', 'شرائط و ضوابط'],
  ];
  for (const [slug, title, titleUr] of systemPages) {
    const exists = await prisma.page.findUnique({ where: { institutionId_slug: { institutionId, slug } } });
    if (!exists) await prisma.page.create({ data: { institutionId, slug, title, titleUr, isSystem: true, status: 'PUBLISHED', publishAt: new Date() } });
  }

  const menu = async (location: 'HEADER' | 'FOOTER' | 'TOPBAR', items: Array<{ label: string; labelUr?: string; url: string; children?: Array<{ label: string; labelUr?: string; url: string }> }>) => {
    const m = await prisma.menu.upsert({ where: { institutionId_location: { institutionId, location } }, create: { institutionId, location, name: location }, update: {} });
    if (await prisma.menuItem.count({ where: { menuId: m.id } })) return;
    for (const [i, it] of items.entries()) {
      const p = await prisma.menuItem.create({ data: { menuId: m.id, label: it.label, labelUr: it.labelUr, url: it.url, sortOrder: i } });
      for (const [j, c] of (it.children ?? []).entries()) await prisma.menuItem.create({ data: { menuId: m.id, parentId: p.id, label: c.label, labelUr: c.labelUr, url: c.url, sortOrder: j } });
    }
  };
  await menu('HEADER', [
    { label: 'Home', labelUr: 'ہوم', url: '/' },
    { label: 'About', labelUr: 'تعارف', url: '/about', children: [
      { label: 'About Us', labelUr: 'ہمارے بارے میں', url: '/about' }, { label: 'History', labelUr: 'تاریخ', url: '/history' }, { label: 'Vision & Mission', labelUr: 'وژن اور مشن', url: '/vision-mission' },
      { label: "Principal's Message", labelUr: 'پرنسپل کا پیغام', url: '/principal-message' }, { label: "Director's Message", labelUr: 'ڈائریکٹر کا پیغام', url: '/director-message' },
      { label: 'Management Team', labelUr: 'انتظامیہ', url: '/management' }, { label: 'Achievements', labelUr: 'کامیابیاں', url: '/achievements' } ] },
    { label: 'Academics', labelUr: 'تعلیم', url: '/programs', children: [
      { label: 'Programs', labelUr: 'پروگرامز', url: '/programs' }, { label: 'Classes Offered', labelUr: 'کلاسز', url: '/classes' }, { label: 'Departments', labelUr: 'شعبہ جات', url: '/departments' },
      { label: 'Faculty', labelUr: 'اساتذہ', url: '/faculty' }, { label: 'Academic Calendar', labelUr: 'تعلیمی کیلنڈر', url: '/academic-calendar' }, { label: 'Examination Schedule', labelUr: 'امتحانی شیڈول', url: '/examination-schedule' },
      { label: 'Result Portal', labelUr: 'نتائج', url: '/results' } ] },
    { label: 'Admissions', labelUr: 'داخلے', url: '/admissions', children: [
      { label: 'Admission Information', labelUr: 'داخلہ معلومات', url: '/admissions' }, { label: 'Apply Online', labelUr: 'آن لائن درخواست', url: '/admissions/apply' }, { label: 'Admission Status', labelUr: 'درخواست کی صورتحال', url: '/admissions/status' },
      { label: 'Fee Structure', labelUr: 'فیس اسٹرکچر', url: '/fee-structure' }, { label: 'Scholarships', labelUr: 'وظائف', url: '/scholarships' } ] },
    { label: 'Campus Life', labelUr: 'کیمپس لائف', url: '/facilities', children: [
      { label: 'Facilities', labelUr: 'سہولیات', url: '/facilities' }, { label: 'Library', labelUr: 'لائبریری', url: '/library' }, { label: 'Laboratories', labelUr: 'لیبارٹریز', url: '/laboratories' },
      { label: 'Transport', labelUr: 'ٹرانسپورٹ', url: '/transport' }, { label: 'Hostel', labelUr: 'ہاسٹل', url: '/hostel' }, { label: 'Sports', labelUr: 'کھیل', url: '/sports' },
      { label: 'Student Societies', labelUr: 'طلبہ سوسائٹیز', url: '/societies' }, { label: 'Photo Gallery', labelUr: 'تصاویر', url: '/gallery' }, { label: 'Video Gallery', labelUr: 'ویڈیوز', url: '/videos' } ] },
    { label: 'News & Events', labelUr: 'خبریں', url: '/news', children: [{ label: 'News', labelUr: 'خبریں', url: '/news' }, { label: 'Events', labelUr: 'تقریبات', url: '/events' }, { label: 'Announcements', labelUr: 'اعلانات', url: '/announcements' }] },
    { label: 'Contact', labelUr: 'رابطہ', url: '/contact' },
  ]);
  await menu('FOOTER', [
    { label: 'Careers', labelUr: 'ملازمتیں', url: '/careers' }, { label: 'Downloads', labelUr: 'ڈاؤن لوڈز', url: '/downloads' }, { label: 'FAQs', labelUr: 'سوالات', url: '/faqs' },
    { label: 'Alumni', labelUr: 'سابق طلباء', url: '/alumni' }, { label: 'Privacy Policy', labelUr: 'رازداری', url: '/privacy-policy' }, { label: 'Terms & Conditions', labelUr: 'شرائط', url: '/terms' },
  ]);
  await menu('TOPBAR', [{ label: 'Student Login', labelUr: 'طالب علم لاگ ان', url: '/login/student' }, { label: 'Parent Login', labelUr: 'والدین لاگ ان', url: '/login/parent' }, { label: 'Staff Login', labelUr: 'اسٹاف لاگ ان', url: '/login/staff' }]);

  return institution;
}
