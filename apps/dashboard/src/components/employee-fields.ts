import type { FieldSpec } from './form';

export const employeeFields = (campusId: string): FieldSpec[] => [
  { name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId },
  { name: 'type', kind: 'select', required: true, options: ['TEACHING', 'NON_TEACHING'], default: 'TEACHING' },
  { name: 'employmentType', kind: 'select', required: true, options: ['PERMANENT', 'CONTRACT', 'VISITING', 'PART_TIME', 'PROBATION'], default: 'PERMANENT' },
  { name: 'firstName', kind: 'text', required: true }, { name: 'lastName', kind: 'text', required: true }, { name: 'fatherName', kind: 'text', nullable: true },
  { name: 'gender', kind: 'select', required: true, options: ['MALE', 'FEMALE'] }, { name: 'dateOfBirth', kind: 'date', nullable: true }, { name: 'cnic', label: 'CNIC', kind: 'text', nullable: true, hint: 'Stored encrypted' },
  { name: 'phone', kind: 'text', nullable: true }, { name: 'email', kind: 'email', nullable: true }, { name: 'address', kind: 'text', nullable: true },
  { name: 'departmentId', kind: 'relation', nullable: true, relation: { path: 'departments', labelField: 'name' } }, { name: 'designationId', kind: 'relation', nullable: true, relation: { path: 'designations', labelField: 'name' } },
  { name: 'joiningDate', kind: 'date', required: true },
  { name: 'basicSalary', kind: 'money', hint: 'Allowances are set on the profile' },
  { name: 'specialization', kind: 'text', nullable: true, showIf: { field: 'type', in: ['TEACHING'] } }, { name: 'maxWeeklyPeriods', kind: 'number', showIf: { field: 'type', in: ['TEACHING'] }, default: 30 },
  { name: 'showOnWebsite', label: 'Show on website faculty page', kind: 'boolean' }, { name: 'websiteBio', kind: 'textarea', nullable: true, showIf: { field: 'showOnWebsite', in: [true] } },
  { name: 'createPortalAccount', label: 'Create staff login', kind: 'boolean' },
];
