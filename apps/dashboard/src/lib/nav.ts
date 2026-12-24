import {
  BarChart3, Bell, BookOpen, Briefcase, Building2, Bus, CalendarCheck, CalendarClock, ClipboardList, CreditCard, DatabaseBackup, FileBadge, FileText, Globe,
  GraduationCap, Home, Hotel, Inbox, LayoutDashboard, Library, MessageSquare, MessagesSquare, Package, Receipt, School, ScrollText, Settings, Shield,
  UserCog, UserPlus, Users, Wallet, type LucideIcon,
} from 'lucide-react';

export interface NavItem { label: string; href: string; icon?: LucideIcon; /** visible if the user has ANY of these */ any?: string[]; portal?: boolean; /** only for roles covering the whole institution or a campus (not teachers, students, parents) */ admin?: boolean; /** visible only if the user has ALL of these (same rule as the API) */ all?: string[] }
export interface NavGroup { label: string; icon: LucideIcon; items: NavItem[] }

const r = (path: string) => `/manage/${path}`;

export const NAV: NavGroup[] = [
  { label: 'Overview', icon: LayoutDashboard, items: [
    { label: 'Dashboard', href: '/', icon: Home },
    { label: 'Notifications', href: '/notifications', icon: Bell },
  ] },
  { label: 'My Portal', icon: GraduationCap, items: [
    { label: 'Overview', href: '/portal', portal: true },
    { label: 'Attendance', href: '/portal/attendance', portal: true },
    { label: 'Timetable', href: '/portal/timetable', portal: true },
    { label: 'Results', href: '/portal/results', portal: true },
    { label: 'Fees', href: '/portal/fees', portal: true },
    { label: 'Online learning', href: '/lms', portal: true },
    { label: 'Leave & requests', href: '/portal/requests', portal: true },
    { label: 'Teacher meetings', href: '/meetings', portal: true },
    { label: 'Complaints', href: '/complaints', portal: true },
  ] },
  { label: 'Students', icon: Users, items: [
    { label: 'All students', href: '/students', any: ['students:read'] },
    { label: 'Add student', href: '/students/new', any: ['students:create'] },
    { label: 'Bulk import', href: '/students/import', any: ['students:import'] },
    { label: 'Promotions', href: '/students/promotions', any: ['students:update'] },
    { label: 'Concessions', href: r('finance/student-discounts'), any: ['fees:read'] },
  ] },
  { label: 'Admissions', icon: UserPlus, items: [
    { label: 'Applications', href: '/admissions', any: ['admissions:read'] },
    { label: 'Admission cycles', href: '/admissions/cycles', any: ['admissions:read'] },
    { label: 'Inquiries', href: r('frontdesk/inquiries'), any: ['frontdesk:read'] },
  ] },
  { label: 'Academics', icon: School, items: [
    { label: 'Sessions', href: r('academic-sessions'), any: ['academics:read'] },
    { label: 'Terms', href: r('terms'), any: ['academics:read'] },
    { label: 'Programs', href: r('programs'), any: ['academics:read'] },
    { label: 'Classes', href: r('classes'), any: ['academics:read'] },
    { label: 'Sections', href: r('sections'), any: ['academics:read'] },
    { label: 'Subjects', href: r('subjects'), any: ['academics:read'] },
    { label: 'Curriculum', href: r('curriculum'), any: ['academics:read'] },
    { label: 'Departments', href: r('departments'), any: ['academics:read'] },
    { label: 'Teacher assignments', href: '/academics/assignments', any: ['teachers:read', 'academics:assign'] },
    { label: 'Classrooms & labs', href: r('classrooms'), any: ['academics:read'] },
    { label: 'Shifts', href: r('shifts'), any: ['academics:read'] },
    { label: 'Holidays', href: r('holidays'), any: ['academics:read'] },
    { label: 'Academic calendar', href: r('calendar-events'), any: ['academics:read'] },
    { label: 'Campuses', href: r('campuses'), any: ['campuses:read'] },
  ] },
  { label: 'Attendance', icon: CalendarCheck, items: [
    { label: 'Mark attendance', href: '/attendance', any: ['attendance:create'] },
    { label: 'Staff attendance', href: '/attendance/staff', all: ['attendance:read', 'employees:read'] },
    { label: 'Reports', href: '/attendance/reports', any: ['attendance:read'] },
    { label: 'Corrections', href: '/attendance/corrections', any: ['attendance:approve'] },
  ] },
  { label: 'Timetable', icon: CalendarClock, items: [
    { label: 'Timetables', href: '/timetable', any: ['timetable:read'] },
    { label: 'Period timings', href: r('period-definitions'), any: ['timetable:read'] },
  ] },
  { label: 'Examinations', icon: ClipboardList, items: [
    { label: 'Examinations', href: '/exams', any: ['exams:read'] },
    { label: 'Marks entry', href: '/exams/marks', any: ['results:create', 'results:update'] },
    { label: 'Re-check requests', href: '/exams/rechecks', any: ['results:read'] },
    { label: 'Grading scales', href: '/exams/grading', any: ['exams:read'] },
  ] },
  { label: 'Fees & Finance', icon: Wallet, items: [
    { label: 'Finance overview', href: '/finance', any: ['fees:read', 'accounting:read'] },
    { label: 'Fee challans', href: '/finance/invoices', any: ['fees:read'] },
    { label: 'Collect payment', href: '/finance/payments', any: ['payments:read', 'payments:create'] },
    { label: 'Fee structures', href: '/finance/fee-structures', any: ['fees:read'] },
    { label: 'Fee types', href: r('finance/fee-types'), any: ['fees:read'] },
    { label: 'Discounts', href: r('finance/discounts'), any: ['fees:read'] },
    { label: 'Scholarships', href: r('finance/scholarships'), any: ['fees:read'] },
    { label: 'Expenses & income', href: '/finance/expenses', any: ['expenses:read'] },
    { label: 'Journal entries', href: '/finance/journals', any: ['accounting:read'] },
    { label: 'Chart of accounts', href: r('finance/accounts'), any: ['accounting:read'] },
    { label: 'Bank accounts', href: r('finance/bank-accounts'), any: ['accounting:read'] },
    { label: 'Financial reports', href: '/finance/reports', any: ['accounting:read', 'fees:read'] },
  ] },
  { label: 'HR & Payroll', icon: Briefcase, items: [
    { label: 'Employees', href: '/hr/employees', any: ['employees:read'] },
    { label: 'Leave', href: '/hr/leave', any: ['leave:read'] },
    { label: 'Payroll', href: '/hr/payroll', any: ['payroll:read'], admin: true },
    { label: 'My payslips', href: '/hr/payslips', any: ['payroll:read', 'leave:create'] },
    { label: 'Designations', href: r('designations'), any: ['employees:read'] },
    { label: 'Leave types', href: r('leave-types'), any: ['leave:read'] },
    { label: 'Salary components', href: r('salary-components'), any: ['payroll:read'], admin: true },
    { label: 'Tax slabs', href: r('tax-slabs'), any: ['payroll:read'], admin: true },
  ] },
  { label: 'Learning (LMS)', icon: BookOpen, items: [
    { label: 'Courses', href: '/lms', any: ['lms:read'] },
    { label: 'Question banks', href: '/lms/question-banks', any: ['lms:create'] },
  ] },
  { label: 'Library', icon: Library, items: [
    { label: 'Circulation', href: '/library', any: ['library:read'] },
    { label: 'Catalogue', href: '/library/books', any: ['library:read'] },
    { label: 'Authors', href: r('library/authors'), any: ['library:read'] },
    { label: 'Publishers', href: r('library/publishers'), any: ['library:read'] },
    { label: 'Categories', href: r('library/categories'), any: ['library:read'] },
  ] },
  { label: 'Transport', icon: Bus, items: [
    { label: 'Allocations & tracking', href: '/transport', any: ['transport:read'] },
    { label: 'Routes', href: r('transport/routes'), any: ['transport:read'] },
    { label: 'Stops', href: r('transport/stops'), any: ['transport:read'] },
    { label: 'Vehicles', href: r('transport/vehicles'), any: ['transport:read'] },
    { label: 'Drivers', href: r('transport/drivers'), any: ['transport:read'] },
    { label: 'Maintenance', href: r('transport/maintenance'), any: ['transport:read'] },
  ] },
  { label: 'Hostel', icon: Hotel, items: [
    { label: 'Allocations', href: '/hostel', any: ['hostel:read'] },
    { label: 'Hostels', href: r('hostel/hostels'), any: ['hostel:read'] },
    { label: 'Rooms', href: r('hostel/rooms'), any: ['hostel:read'] },
    { label: 'Beds', href: r('hostel/beds'), any: ['hostel:read'] },
  ] },
  { label: 'Inventory', icon: Package, items: [
    { label: 'Stock & purchases', href: '/inventory', any: ['inventory:read'] },
    { label: 'Items', href: r('inventory/items'), any: ['inventory:read'] },
    { label: 'Assets', href: r('inventory/assets'), any: ['inventory:read'] },
    { label: 'Suppliers', href: r('inventory/suppliers'), any: ['inventory:read'] },
    { label: 'Purchase requests', href: r('inventory/purchase-requests'), any: ['inventory:read'] },
  ] },
  { label: 'Front Desk', icon: Inbox, items: [
    { label: 'Visitors', href: '/frontdesk', any: ['frontdesk:read'] },
    { label: 'Call log', href: r('frontdesk/calls'), any: ['frontdesk:read'] },
    { label: 'Postal', href: r('frontdesk/postal'), any: ['frontdesk:read'] },
    { label: 'Appointments', href: r('frontdesk/appointments'), any: ['frontdesk:read'] },
  ] },
  { label: 'Communication', icon: MessagesSquare, items: [
    { label: 'Send message', href: '/communication', any: ['communication:create', 'communication:read'] },
    { label: 'Templates', href: r('communication/templates'), any: ['communication:read'] },
    { label: 'Complaints', href: '/complaints', any: ['complaints:read'] },
    { label: 'Parent meetings', href: '/meetings', any: ['communication:read'] },
  ] },
  { label: 'Certificates', icon: FileBadge, items: [
    { label: 'Issued certificates', href: '/certificates', any: ['certificates:read'] },
    { label: 'Templates', href: r('certificates/templates'), any: ['certificates:read'] },
  ] },
  { label: 'Reports', icon: BarChart3, items: [{ label: 'All reports', href: '/reports', any: ['reports:read'] }] },
  { label: 'Website', icon: Globe, items: [
    { label: 'Pages', href: '/website/pages', any: ['website:read'] },
    { label: 'Menus', href: '/website/menus', any: ['website:read'] },
    { label: 'Media library', href: '/website/media', any: ['website:read'] },
    { label: 'Branding & settings', href: '/website/settings', any: ['website:read'] },
    { label: 'Hero slider', href: r('website/sliders'), any: ['website:read'] },
    { label: 'News', href: r('website/news'), any: ['website:read'] },
    { label: 'Events', href: r('website/events'), any: ['website:read'] },
    { label: 'Announcements', href: r('website/announcements'), any: ['website:read'] },
    { label: 'Galleries', href: r('website/galleries'), any: ['website:read'] },
    { label: 'Gallery items', href: r('website/gallery-images'), any: ['website:read'] },
    { label: 'Achievements', href: r('website/achievements'), any: ['website:read'] },
    { label: 'Testimonials', href: r('website/testimonials'), any: ['website:read'] },
    { label: 'Facilities', href: r('website/facilities'), any: ['website:read'] },
    { label: 'Downloads', href: r('website/downloads'), any: ['website:read'] },
    { label: 'Careers', href: r('website/careers'), any: ['website:read'] },
    { label: 'Societies', href: r('website/societies'), any: ['website:read'] },
    { label: 'FAQs', href: r('website/faqs'), any: ['website:read'] },
    { label: 'SEO', href: r('website/seo'), any: ['website:read'] },
    { label: 'Translations', href: r('website/translations'), any: ['website:read'] },
    { label: 'Contact messages', href: r('website/contact-inquiries'), any: ['website:read'] },
    { label: 'Subscribers', href: r('website/newsletter-subscribers'), any: ['website:read'] },
  ] },
  { label: 'Administration', icon: Shield, items: [
    { label: 'Users', href: '/admin/users', icon: UserCog, any: ['users:read'] },
    { label: 'Roles & permissions', href: '/admin/roles', any: ['roles:read'] },
    { label: 'Institution settings', href: '/admin/settings', icon: Settings, any: ['settings:read'] },
    { label: 'Audit log', href: '/admin/audit', icon: ScrollText, any: ['audit:read'] },
    { label: 'Backups & system', href: '/admin/backups', icon: DatabaseBackup, any: ['backup:read'] },
  ] },
];

export const QUICK_ICONS = { Building2, CreditCard, FileText, MessageSquare, Receipt };

export function visibleNav(can: (p: string) => boolean, isPortalUser: boolean, dataScope?: string): NavGroup[] {
  const isAdmin = dataScope === 'ALL' || dataScope === 'CAMPUS';
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => (i.portal ? isPortalUser : !i.any || i.any.some((p) => can(p))) && !(i.admin && !isAdmin) && !(i.all && !i.all.every((p) => can(p))) && !(isPortalUser && !i.portal && i.href !== '/' && i.href !== '/notifications')),
  })).filter((g) => g.items.length > 0);
}
