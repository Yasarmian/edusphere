// Shared constants and types used by the API, seeders and frontends.

export const PERMISSION_ACTIONS = [
  'create',
  'read',
  'update',
  'delete',
  'approve',
  'reject',
  'publish',
  'export',
  'import',
  'print',
  'assign',
] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const MODULES = {
  users: 'Users',
  roles: 'Roles & Permissions',
  settings: 'Institution Settings',
  campuses: 'Campuses',
  academics: 'Academics (sessions, classes, subjects)',
  students: 'Students',
  guardians: 'Guardians',
  admissions: 'Admissions',
  attendance: 'Attendance',
  timetable: 'Timetable',
  exams: 'Examinations',
  results: 'Results',
  fees: 'Fees & Invoices',
  payments: 'Payments',
  accounting: 'Accounting',
  expenses: 'Expenses & Income',
  employees: 'Employees',
  teachers: 'Teachers',
  payroll: 'Payroll',
  leave: 'Leave',
  library: 'Library',
  transport: 'Transport',
  hostel: 'Hostel',
  inventory: 'Inventory & Assets',
  lms: 'Learning Management',
  communication: 'Communication',
  complaints: 'Complaints',
  frontdesk: 'Front Desk',
  certificates: 'Certificates',
  website: 'Website CMS',
  reports: 'Reports',
  audit: 'Audit Logs',
  backup: 'Backup & Restore',
} as const;
export type ModuleKey = keyof typeof MODULES;

export type PermissionCode = `${ModuleKey}:${PermissionAction}`;

export const ALL_PERMISSIONS: PermissionCode[] = (Object.keys(MODULES) as ModuleKey[]).flatMap((m) =>
  PERMISSION_ACTIONS.map((a) => `${m}:${a}` as PermissionCode),
);

/** Data scope of a role. Enforced in the API's AccessService. */
export type DataScope = 'ALL' | 'CAMPUS' | 'OWN_CLASSES' | 'SELF' | 'CHILDREN';

export interface SystemRoleDef {
  code: string;
  name: string;
  dataScope: DataScope;
  /** module => actions ('*' = every action) */
  grants: Partial<Record<ModuleKey, PermissionAction[] | '*'>>;
}

const R: PermissionAction[] = ['read'];
const CRU: PermissionAction[] = ['create', 'read', 'update'];
const CRUD: PermissionAction[] = ['create', 'read', 'update', 'delete'];
const CRUDX: PermissionAction[] = ['create', 'read', 'update', 'delete', 'export', 'print', 'import'];

export const SYSTEM_ROLES: SystemRoleDef[] = [
  {
    code: 'SUPER_ADMIN',
    name: 'Super Administrator',
    dataScope: 'ALL',
    grants: Object.fromEntries(Object.keys(MODULES).map((m) => [m, '*'])) as SystemRoleDef['grants'],
  },
  {
    code: 'CAMPUS_ADMIN',
    name: 'Campus Administrator',
    dataScope: 'CAMPUS',
    grants: Object.fromEntries(
      Object.keys(MODULES)
        .filter((m) => !['roles', 'backup', 'settings'].includes(m))
        .map((m) => [m, '*']),
    ) as SystemRoleDef['grants'],
  },
  {
    code: 'PRINCIPAL',
    name: 'Principal',
    dataScope: 'CAMPUS',
    grants: {
      students: [...CRUDX, 'approve'], guardians: CRUD, admissions: '*', attendance: '*', timetable: '*',
      exams: '*', results: '*', employees: ['read', 'export'], teachers: ['read', 'update', 'assign'],
      leave: ['read', 'approve', 'reject'], fees: ['read', 'export', 'approve'], payments: ['read', 'export'],
      accounting: R, expenses: ['read', 'approve'], reports: ['read', 'export', 'print'], academics: '*',
      communication: '*', complaints: '*', certificates: '*', website: ['read', 'publish', 'update'], lms: R,
      library: R, transport: R, hostel: R, frontdesk: R, audit: R, campuses: R, users: R,
    },
  },
  {
    code: 'VICE_PRINCIPAL',
    name: 'Vice Principal',
    dataScope: 'CAMPUS',
    grants: {
      students: CRU, attendance: '*', timetable: '*', exams: CRU, results: ['read', 'approve'], academics: CRU,
      leave: ['read', 'approve', 'reject'], reports: ['read', 'export', 'print'], complaints: CRUD,
      communication: CRU, teachers: R, employees: R, campuses: R, lms: R,
    },
  },
  {
    code: 'ACADEMIC_COORDINATOR',
    name: 'Academic Coordinator',
    dataScope: 'CAMPUS',
    grants: {
      academics: CRUD, timetable: '*', exams: CRUD, results: R, attendance: R, students: R, teachers: ['read', 'assign'],
      lms: R, reports: ['read', 'export'], campuses: R,
    },
  },
  {
    code: 'HOD',
    name: 'Head of Department',
    dataScope: 'CAMPUS',
    grants: {
      academics: R, timetable: R, exams: CRU, results: ['read', 'approve'], attendance: R, students: R,
      teachers: R, lms: R, reports: ['read', 'export'], leave: ['read', 'approve', 'reject'], campuses: R,
    },
  },
  {
    code: 'TEACHER',
    name: 'Teacher',
    dataScope: 'OWN_CLASSES',
    grants: {
      students: R, attendance: CRU, exams: R, results: ['create', 'read', 'update'], timetable: R, lms: CRUD,
      leave: ['create', 'read'], communication: ['create', 'read'], academics: R, complaints: ['create', 'read'],
      payroll: R, campuses: R,
    },
  },
  {
    code: 'STUDENT',
    name: 'Student',
    dataScope: 'SELF',
    grants: {
      students: R, attendance: R, results: R, fees: R, payments: R, timetable: R, lms: ['read', 'create'],
      leave: ['create', 'read'], library: R, complaints: ['create', 'read'], certificates: ['create', 'read'],
      academics: R, exams: R,
    },
  },
  {
    code: 'PARENT',
    name: 'Parent / Guardian',
    dataScope: 'CHILDREN',
    grants: {
      students: R, attendance: R, results: R, fees: R, payments: R, timetable: R, lms: R,
      leave: ['create', 'read'], complaints: ['create', 'read'], communication: ['create', 'read'], exams: R,
    },
  },
  {
    code: 'ACCOUNTANT',
    name: 'Accountant',
    dataScope: 'CAMPUS',
    grants: {
      fees: '*', payments: '*', accounting: '*', expenses: '*', payroll: ['read', 'update', 'export', 'print'],
      students: R, reports: ['read', 'export', 'print'], campuses: R, academics: R,
    },
  },
  {
    code: 'ADMISSION_OFFICER',
    name: 'Admission Officer',
    dataScope: 'CAMPUS',
    grants: { admissions: '*', students: CRU, guardians: CRU, frontdesk: CRU, academics: R, campuses: R, fees: R },
  },
  {
    code: 'EXAM_CONTROLLER',
    name: 'Examination Controller',
    dataScope: 'CAMPUS',
    grants: { exams: '*', results: '*', students: R, academics: R, reports: ['read', 'export', 'print'], campuses: R, certificates: CRU },
  },
  {
    code: 'LIBRARIAN',
    name: 'Librarian',
    dataScope: 'CAMPUS',
    grants: { library: '*', students: R, employees: R, campuses: R, reports: ['read', 'export'] },
  },
  {
    code: 'HR_MANAGER',
    name: 'HR Manager',
    dataScope: 'CAMPUS',
    grants: { employees: '*', teachers: '*', payroll: '*', leave: '*', reports: ['read', 'export'], campuses: R, academics: R },
  },
  {
    code: 'TRANSPORT_MANAGER',
    name: 'Transport Manager',
    dataScope: 'CAMPUS',
    grants: { transport: '*', students: R, employees: R, campuses: R },
  },
  {
    code: 'HOSTEL_MANAGER',
    name: 'Hostel Manager',
    dataScope: 'CAMPUS',
    grants: { hostel: '*', students: R, campuses: R },
  },
  {
    code: 'RECEPTIONIST',
    name: 'Receptionist',
    dataScope: 'CAMPUS',
    grants: { frontdesk: '*', admissions: ['create', 'read'], complaints: ['create', 'read'], campuses: R },
  },
  {
    code: 'WEBSITE_MANAGER',
    name: 'Website Content Manager',
    dataScope: 'ALL',
    grants: { website: '*' },
  },
  {
    code: 'STORE_MANAGER',
    name: 'Store Manager',
    dataScope: 'CAMPUS',
    grants: { inventory: '*', campuses: R },
  },
];

export function expandGrants(grants: SystemRoleDef['grants']): PermissionCode[] {
  const out: PermissionCode[] = [];
  for (const [mod, actions] of Object.entries(grants)) {
    const list = actions === '*' ? PERMISSION_ACTIONS : (actions as PermissionAction[]);
    for (const a of list) out.push(`${mod}:${a}` as PermissionCode);
  }
  return out;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  meta?: { page: number; pageSize: number; total: number; totalPages: number };
  error?: { code: string; message: string; details?: unknown };
}

export interface AuthUser {
  id: string;
  institutionId: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  campusIds: string[] | 'ALL';
  dataScope: DataScope;
  studentId?: string | null;
  guardianId?: string | null;
  employeeId?: string | null;
  teacherId?: string | null;
  twoFactorEnabled: boolean;
  locale: string;
}

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'LEAVE', 'HALF_DAY', 'HOLIDAY'] as const;
export const ADMISSION_STATUSES = [
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'TEST_SCHEDULED', 'INTERVIEW_SCHEDULED',
  'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED', 'ENROLLED',
] as const;
