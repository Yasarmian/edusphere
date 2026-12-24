import { z } from 'zod';
import { normalizeCnic, normalizePkPhone } from './format';

// ------------------------------------------------------------------ primitives
export const uuid = z.string().uuid();
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');
export const isoDateTime = z.string().datetime({ offset: true });
export const moneyStr = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,12}(\.\d{1,2})?$/.test(v), 'Enter an amount with up to 2 decimals');
export const marksStr = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,5}(\.\d{1,2})?$/.test(v), 'Enter marks with up to 2 decimals');
export const percentStr = z
  .union([z.string(), z.number()])
  .transform((v) => String(v))
  .refine((v) => /^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) <= 100, 'Enter a percentage 0-100');
export const cnic = z
  .string()
  .transform((v) => normalizeCnic(v))
  .refine((v): v is string => v !== null, 'CNIC / B-Form must contain 13 digits');
export const optionalCnic = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? normalizeCnic(v) : null))
  .refine((v) => v !== undefined, 'CNIC / B-Form must contain 13 digits');
export const pkPhone = z
  .string()
  .transform((v) => normalizePkPhone(v))
  .refine((v): v is string => v !== null, 'Enter a valid Pakistani mobile number, e.g. 03001234567');
export const email = z.string().trim().toLowerCase().email();
export const name = z.string().trim().min(2).max(100);
export const gender = z.enum(['MALE', 'FEMALE', 'OTHER']);
export const locale = z.enum(['en', 'ur']);
export const password = z
  .string()
  .min(10, 'At least 10 characters')
  .max(128)
  .regex(/[a-z]/, 'Needs a lowercase letter')
  .regex(/[A-Z]/, 'Needs an uppercase letter')
  .regex(/\d/, 'Needs a digit');

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  search: z.string().trim().max(100).optional(),
  sort: z.string().regex(/^[a-zA-Z_.]+$/).optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
  campusId: uuid.optional(),
  sessionId: uuid.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;

// ------------------------------------------------------------------ auth
export const loginSchema = z.object({
  email: z.string().trim().min(1, 'Enter your username, email or phone').max(200),
  password: z.string().min(1).max(200),
  otp: z.string().regex(/^\d{6}$/).optional(),
});
export const forgotPasswordSchema = z.object({ email });
export const resetPasswordSchema = z.object({ token: z.string().min(20), password });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: password });
export const verifyEmailSchema = z.object({ token: z.string().min(20) });
export const twoFactorCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

// ------------------------------------------------------------------ users / roles
export const userCreateSchema = z.object({
  email,
  fullName: name,
  phone: z.string().optional().nullable(),
  password: password.optional(),
  roles: z.array(z.object({ roleId: uuid, campusId: uuid.nullable().optional() })).min(1),
});
export const userUpdateSchema = z.object({
  fullName: name.optional(),
  phone: z.string().optional().nullable(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DISABLED']).optional(),
  roles: z.array(z.object({ roleId: uuid, campusId: uuid.nullable().optional() })).optional(),
});
export const roleSchema = z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/, 'UPPER_SNAKE_CASE'),
  name: z.string().min(2).max(80),
  description: z.string().max(300).optional().nullable(),
  dataScope: z.enum(['ALL', 'CAMPUS', 'OWN_CLASSES', 'SELF', 'CHILDREN']),
  permissions: z.array(z.string().regex(/^[a-z]+:[a-z]+$/)),
});

// ------------------------------------------------------------------ students / guardians
export const guardianInput = z.object({
  fullName: name,
  relation: z.string().min(2).max(40),
  phone: pkPhone,
  cnic: optionalCnic,
  email: email.optional().nullable().or(z.literal('').transform(() => null)),
  occupation: z.string().max(100).optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  isPrimary: z.boolean().default(true),
  createPortalAccount: z.boolean().default(false),
});

export const studentCreateSchema = z.object({
  campusId: uuid,
  sessionId: uuid,
  classId: uuid,
  sectionId: uuid,
  programId: uuid.optional().nullable(),
  firstName: name,
  lastName: name,
  fatherName: name,
  motherName: z.string().max(100).optional().nullable(),
  gender,
  dateOfBirth: isoDate,
  bForm: optionalCnic,
  nationality: z.string().max(50).default('Pakistani'),
  religion: z.string().max(50).optional().nullable(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional().nullable(),
  email: email.optional().nullable().or(z.literal('').transform(() => null)),
  phone: z.string().max(20).optional().nullable(),
  permanentAddress: z.string().max(300).optional().nullable(),
  presentAddress: z.string().max(300).optional().nullable(),
  city: z.string().max(60).optional().nullable(),
  emergencyName: z.string().max(100).optional().nullable(),
  emergencyPhone: z.string().max(20).optional().nullable(),
  previousInstitution: z.string().max(150).optional().nullable(),
  admissionDate: isoDate,
  needsTransport: z.boolean().default(false),
  needsHostel: z.boolean().default(false),
  customFields: z.record(z.unknown()).optional(),
  guardians: z.array(guardianInput).max(4).default([]),
  createPortalAccount: z.boolean().default(false),
});
export type StudentCreateInput = z.infer<typeof studentCreateSchema>;

export const studentUpdateSchema = studentCreateSchema
  .omit({ campusId: true, sessionId: true, classId: true, sectionId: true, programId: true, guardians: true, createPortalAccount: true, admissionDate: true })
  .partial()
  .extend({ status: z.enum(['ACTIVE', 'SUSPENDED']).optional() });

export const studentSelfUpdateSchema = z.object({
  phone: z.string().max(20).optional().nullable(),
  email: email.optional().nullable(),
  presentAddress: z.string().max(300).optional().nullable(),
  emergencyName: z.string().max(100).optional().nullable(),
  emergencyPhone: z.string().max(20).optional().nullable(),
});

export const promotionSchema = z.object({
  fromSessionId: uuid,
  toSessionId: uuid,
  items: z
    .array(
      z.object({
        studentId: uuid,
        action: z.enum(['PROMOTE', 'DEMOTE', 'RETAIN', 'GRADUATE']),
        toClassId: uuid.optional(),
        toSectionId: uuid.optional(),
      }),
    )
    .min(1)
    .max(1000),
});

export const transferSchema = z.object({
  type: z.enum(['SECTION', 'CLASS', 'CAMPUS', 'PROGRAM']),
  toCampusId: uuid.optional(),
  toClassId: uuid.optional(),
  toSectionId: uuid,
  toProgramId: uuid.optional().nullable(),
  effectiveDate: isoDate,
  reason: z.string().max(300).optional(),
});

export const statusChangeSchema = z.object({
  status: z.enum(['WITHDRAWN', 'SUSPENDED', 'ACTIVE', 'GRADUATED', 'ALUMNI']),
  reason: z.string().min(3).max(500),
  effectiveDate: isoDate,
});

// ------------------------------------------------------------------ admissions
export const admissionApplySchema = z.object({
  cycleId: uuid,
  firstName: name,
  lastName: name,
  fatherName: name,
  motherName: z.string().max(100).optional().nullable(),
  gender,
  dateOfBirth: isoDate,
  bForm: optionalCnic,
  nationality: z.string().max(50).default('Pakistani'),
  religion: z.string().max(50).optional().nullable(),
  bloodGroup: z.string().max(3).optional().nullable(),
  email: email.optional().nullable().or(z.literal('').transform(() => null)),
  phone: pkPhone,
  address: z.string().max(300).optional().nullable(),
  guardianName: name,
  guardianRelation: z.string().min(2).max(40),
  guardianPhone: pkPhone,
  guardianCnic: optionalCnic,
  guardianEmail: email.optional().nullable().or(z.literal('').transform(() => null)),
  guardianOccupation: z.string().max(100).optional().nullable(),
  previousInstitution: z.string().max(150).optional().nullable(),
  previousPercentage: percentStr.optional().nullable(),
  needsTransport: z.boolean().default(false),
  needsHostel: z.boolean().default(false),
  customFields: z.record(z.unknown()).optional(),
  /** honeypot - must stay empty */
  website: z.string().max(0).optional(),
});
export type AdmissionApplyInput = z.infer<typeof admissionApplySchema>;

export const admissionStatusQuerySchema = z.object({
  applicationNo: z.string().trim().min(5).max(40),
  pin: z.string().trim().regex(/^\d{6}$/),
});

export const admissionDecisionSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'TEST_SCHEDULED', 'INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED']),
  note: z.string().max(500).optional(),
});

export const admissionScoresSchema = z.object({
  testMarks: marksStr.optional().nullable(),
  interviewScore: marksStr.optional().nullable(),
});

export const admissionEnrollSchema = z.object({
  sectionId: uuid,
  admissionDate: isoDate,
  createPortalAccounts: z.boolean().default(true),
});

export const admissionCycleSchema = z.object({
  campusId: uuid,
  sessionId: uuid,
  classId: uuid,
  programId: uuid.optional().nullable(),
  title: z.string().min(3).max(150),
  openDate: isoDate,
  deadline: isoDate,
  applicationFee: moneyStr.default('0'),
  seats: z.coerce.number().int().min(1).max(5000),
  eligibility: z
    .object({
      minAgeYears: z.number().min(0).max(40).optional(),
      maxAgeYears: z.number().min(0).max(60).optional(),
      minPreviousPercent: z.number().min(0).max(100).optional(),
      ageOnDate: isoDate.optional(),
    })
    .optional()
    .nullable(),
  meritWeights: z
    .object({ previous: z.number().min(0), test: z.number().min(0), interview: z.number().min(0) })
    .optional()
    .nullable(),
  requiresTest: z.boolean().default(false),
  requiresInterview: z.boolean().default(false),
  isOpen: z.boolean().default(true),
});

// ------------------------------------------------------------------ attendance
export const attendanceStatus = z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'LEAVE', 'HALF_DAY', 'HOLIDAY']);
export const markAttendanceSchema = z.object({
  sectionId: uuid,
  date: isoDate,
  scope: z.enum(['DAILY', 'SUBJECT', 'PERIOD']).default('DAILY'),
  subjectId: uuid.optional().nullable(),
  periodNo: z.number().int().min(1).max(16).optional().nullable(),
  records: z
    .array(z.object({ studentId: uuid, status: attendanceStatus, remarks: z.string().max(200).optional() }))
    .min(1)
    .max(300),
  notifyParents: z.boolean().default(true),
});
export const employeeAttendanceSchema = z.object({
  date: isoDate,
  records: z
    .array(
      z.object({
        employeeId: uuid,
        status: attendanceStatus,
        checkIn: isoDateTime.optional().nullable(),
        checkOut: isoDateTime.optional().nullable(),
      }),
    )
    .min(1)
    .max(1000),
  source: z.enum(['MANUAL', 'BIOMETRIC', 'QR']).default('MANUAL'),
});
export const attendanceCorrectionSchema = z.object({
  studentAttendanceId: uuid,
  requestedStatus: attendanceStatus,
  reason: z.string().min(5).max(500),
});

// ------------------------------------------------------------------ exams
export const gradingScaleSchema = z
  .object({
    name: z.string().min(2).max(80),
    type: z.enum(['PERCENTAGE', 'GPA', 'PASS_FAIL']),
    passPercentage: percentStr,
    roundingMode: z.enum(['HALF_UP', 'HALF_EVEN', 'FLOOR', 'CEIL']).default('HALF_UP'),
    roundingDecimals: z.number().int().min(0).max(3).default(2),
    isDefault: z.boolean().default(false),
    rules: z
      .array(
        z.object({
          minPercent: percentStr,
          maxPercent: percentStr,
          grade: z.string().min(1).max(5),
          gradePoint: z.union([z.string(), z.number()]).transform(String).refine((v) => /^\d(\.\d{1,2})?$/.test(v), 'Grade point 0.00 - 9.99'),
          isPass: z.boolean(),
          remark: z.string().max(60).optional().nullable(),
        }),
      )
      .min(1)
      .max(20),
  });

export const examinationSchema = z.object({
  campusId: uuid,
  sessionId: uuid,
  termId: uuid.optional().nullable(),
  gradingScaleId: uuid,
  name: z.string().min(3).max(120),
  category: z.enum(['MONTHLY_TEST', 'QUIZ', 'ASSIGNMENT', 'MIDTERM', 'FINAL', 'ANNUAL', 'PRACTICAL', 'INTERNAL', 'EXTERNAL', 'PROJECT']),
  startDate: isoDate,
  endDate: isoDate,
  isSupplementary: z.boolean().default(false),
  parentExamId: uuid.optional().nullable(),
  showPosition: z.boolean().default(true),
});

export const examScheduleSchema = z.object({
  classId: uuid,
  subjectId: uuid,
  examDate: isoDate,
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  classroomId: uuid.optional().nullable(),
  totalMarks: marksStr,
  passMarks: marksStr,
  practicalMarks: marksStr.default('0'),
  creditHours: z.union([z.string(), z.number()]).transform(String).default('0'),
});

export const marksEntrySchema = z.object({
  examScheduleId: uuid,
  sectionId: uuid,
  component: z.enum(['THEORY', 'PRACTICAL']).default('THEORY'),
  entries: z
    .array(
      z.object({
        studentId: uuid,
        obtained: marksStr.nullable(),
        isAbsent: z.boolean().default(false),
        reason: z.string().max(200).optional(),
      }),
    )
    .min(1)
    .max(300),
  submit: z.boolean().default(false),
});

// ------------------------------------------------------------------ finance
export const feeStructureSchema = z.object({
  campusId: uuid,
  sessionId: uuid,
  classId: uuid.optional().nullable(),
  programId: uuid.optional().nullable(),
  name: z.string().min(3).max(120),
  showOnWebsite: z.boolean().default(true),
  items: z
    .array(z.object({ feeTypeId: uuid, amount: moneyStr, frequency: z.enum(['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'SEMESTER', 'ANNUAL']) }))
    .min(1),
});

export const generateInvoicesSchema = z.object({
  campusId: uuid,
  sessionId: uuid,
  classId: uuid.optional(),
  sectionId: uuid.optional(),
  studentIds: z.array(uuid).max(2000).optional(),
  period: z.string().regex(/^(\d{4}-(0[1-9]|1[0-2])|\d{4}-Q[1-4]|\d{4}-S[1-2]|\d{4}-Y|ADM-\d{4})$/, 'Use YYYY-MM, YYYY-Q1..4, YYYY-S1..2, YYYY-Y'),
  frequencies: z.array(z.enum(['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'SEMESTER', 'ANNUAL'])).min(1),
  issueDate: isoDate,
  dueDate: isoDate,
  includePreviousBalance: z.boolean().default(true),
  description: z.string().max(200).optional(),
});

export const paymentSchema = z.object({
  studentId: uuid,
  amount: moneyStr.refine((v) => Number(v) > 0, 'Amount must be positive'),
  method: z.enum(['CASH', 'BANK_TRANSFER', 'BANK_CHALLAN', 'CHEQUE', 'EASYPAISA', 'JAZZCASH', 'ONLINE_GATEWAY']),
  reference: z.string().max(100).optional().nullable(),
  bankAccountId: uuid.optional().nullable(),
  receivedAt: isoDateTime.optional(),
  invoiceIds: z.array(uuid).optional(),
  idempotencyKey: z.string().min(8).max(100),
});

export const paymentReversalSchema = z.object({ reason: z.string().min(5).max(300) });

export const refundSchema = z.object({
  studentId: uuid,
  paymentId: uuid.optional().nullable(),
  type: z.enum(['FEE_REFUND', 'SECURITY_DEPOSIT']).default('FEE_REFUND'),
  amount: moneyStr,
  reason: z.string().min(5).max(300),
});

export const expenseSchema = z.object({
  campusId: uuid,
  expenseDate: isoDate,
  expenseAccountId: uuid,
  amount: moneyStr,
  payee: z.string().min(2).max(120),
  description: z.string().max(300).optional().nullable(),
  method: z.enum(['CASH', 'BANK_TRANSFER', 'CHEQUE']),
  bankAccountId: uuid.optional().nullable(),
  reference: z.string().max(100).optional().nullable(),
});

export const journalSchema = z.object({
  campusId: uuid.optional().nullable(),
  entryDate: isoDate,
  description: z.string().min(3).max(300),
  lines: z
    .array(z.object({ accountId: uuid, debit: moneyStr.default('0'), credit: moneyStr.default('0'), memo: z.string().max(200).optional() }))
    .min(2),
});

// ------------------------------------------------------------------ website
export const pageSectionSchema = z.object({
  id: uuid.optional(),
  type: z.enum([
    'hero', 'richText', 'imageText', 'stats', 'cards', 'programs', 'faculty', 'news', 'events', 'gallery',
    'testimonials', 'cta', 'faq', 'contact', 'map', 'downloads', 'facilities', 'achievements', 'message', 'video',
  ]),
  enabled: z.boolean().default(true),
  content: z.record(z.unknown()),
  contentUr: z.record(z.unknown()).optional().nullable(),
});
export const pageSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/, 'lowercase-with-dashes'),
  title: z.string().min(2).max(150),
  titleUr: z.string().max(150).optional().nullable(),
  seoTitle: z.string().max(70).optional().nullable(),
  seoDescription: z.string().max(170).optional().nullable(),
  ogImage: z.string().max(500).optional().nullable(),
  sections: z.array(pageSectionSchema).max(40),
});
export const publishSchema = z.object({
  status: z.enum(['DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED']),
  publishAt: isoDateTime.optional().nullable(),
});
export const contactSchema = z.object({
  name,
  email: email.optional().nullable(),
  phone: z.string().max(20).optional().nullable(),
  subject: z.string().min(3).max(150),
  message: z.string().min(10).max(3000),
  website: z.string().max(0).optional(),
});
export const newsletterSchema = z.object({ email });

// ------------------------------------------------------------------ library / hostel / transport
export const bookIssueSchema = z.object({ copyBarcode: z.string().min(1).max(60), memberCardNo: z.string().min(1).max(40), dueDate: isoDate.optional() });
export const bookReturnSchema = z.object({ copyBarcode: z.string().min(1).max(60), condition: z.enum(['OK', 'DAMAGED', 'LOST']).default('OK') });
export const hostelAllocateSchema = z.object({ bedId: uuid, studentId: uuid, startDate: isoDate });
export const transportAllocateSchema = z.object({
  routeId: uuid,
  stopId: uuid.optional().nullable(),
  studentId: uuid.optional().nullable(),
  employeeId: uuid.optional().nullable(),
  startDate: isoDate,
}).refine((v) => !!v.studentId !== !!v.employeeId, 'Provide either a student or an employee');

// ------------------------------------------------------------------ hr / payroll
export const employeeCreateSchema = z.object({
  campusId: uuid,
  departmentId: uuid.optional().nullable(),
  designationId: uuid.optional().nullable(),
  type: z.enum(['TEACHING', 'NON_TEACHING']),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'VISITING', 'PART_TIME', 'PROBATION']).default('PERMANENT'),
  firstName: name,
  lastName: name,
  fatherName: z.string().max(100).optional().nullable(),
  gender,
  dateOfBirth: isoDate.optional().nullable(),
  cnic: optionalCnic,
  phone: z.string().max(20).optional().nullable(),
  email: email.optional().nullable().or(z.literal('').transform(() => null)),
  address: z.string().max(300).optional().nullable(),
  joiningDate: isoDate,
  basicSalary: moneyStr.optional(),
  specialization: z.string().max(100).optional().nullable(),
  maxWeeklyPeriods: z.number().int().min(1).max(60).optional(),
  createPortalAccount: z.boolean().default(false),
  showOnWebsite: z.boolean().default(false),
  websiteBio: z.string().max(1000).optional().nullable(),
});
export const leaveApplySchema = z.object({
  leaveTypeId: uuid.optional().nullable(),
  studentId: uuid.optional().nullable(),
  fromDate: isoDate,
  toDate: isoDate,
  reason: z.string().min(5).max(500),
});
export const leaveDecisionSchema = z.object({ status: z.enum(['APPROVED', 'REJECTED']), note: z.string().max(300).optional() });
export const payrollRunSchema = z.object({ campusId: uuid, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });

// ------------------------------------------------------------------ lms
export const assignmentSchema = z.object({
  courseId: uuid,
  title: z.string().min(3).max(150),
  instructions: z.string().min(3).max(10000),
  dueAt: isoDateTime,
  maxMarks: marksStr,
  allowLate: z.boolean().default(false),
  latePenaltyPercent: percentStr.default('0'),
  lateCutoffAt: isoDateTime.optional().nullable(),
});
export const submissionSchema = z.object({ text: z.string().max(20000).optional().nullable(), fileId: uuid.optional().nullable() });
export const gradeSubmissionSchema = z.object({ rawMarks: marksStr, feedback: z.string().max(2000).optional() });
export const quizAnswerSchema = z.object({
  answers: z.array(z.object({ questionId: uuid, selectedOptionId: uuid.optional().nullable(), text: z.string().max(5000).optional().nullable() })).max(200),
});

// ------------------------------------------------------------------ misc
export const complaintSchema = z.object({
  campusId: uuid,
  category: z.string().min(2).max(60),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  subject: z.string().min(3).max(150),
  description: z.string().min(10).max(5000),
  isAnonymous: z.boolean().default(false),
});
export const messageSendSchema = z.object({
  channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP']),
  title: z.string().min(3).max(150),
  subject: z.string().max(150).optional(),
  body: z.string().min(1).max(5000),
  audience: z.object({
    type: z.enum(['USERS', 'CLASS', 'SECTION', 'CAMPUS', 'ALL_PARENTS', 'ALL_STAFF']),
    ids: z.array(uuid).optional(),
    campusId: uuid.optional(),
  }),
  scheduledAt: isoDateTime.optional().nullable(),
});
export const certificateIssueSchema = z.object({
  templateId: uuid,
  studentId: uuid.optional().nullable(),
  employeeId: uuid.optional().nullable(),
  extra: z.record(z.string()).optional(),
});
