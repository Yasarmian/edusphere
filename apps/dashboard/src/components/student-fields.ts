import type { FieldSpec } from './form';
import { todayPk } from '@/lib/format';

const rel = (path: string, labelField = 'name', params?: Record<string, unknown>) => ({ path, labelField, params });
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export function studentFields(campusId: string, sessionId: string): FieldSpec[] {
  return [
    { name: 'campusId', kind: 'relation', required: true, relation: rel('campuses'), default: campusId },
    { name: 'sessionId', kind: 'relation', required: true, relation: rel('academic-sessions'), default: sessionId },
    { name: 'programId', kind: 'relation', nullable: true, relation: rel('programs') },
    { name: 'classId', kind: 'relation', required: true, relation: { path: 'classes', labelField: 'name', dependsOn: ['programId'] } },
    { name: 'sectionId', kind: 'relation', required: true, relation: { path: 'sections', labelField: 'name', dependsOn: ['classId', 'campusId'] }, hint: 'Sections of the chosen class and campus' },
    { name: 'admissionDate', kind: 'date', required: true, default: todayPk() },
    { name: 'firstName', kind: 'text', required: true, max: 100 }, { name: 'lastName', kind: 'text', required: true, max: 100 },
    { name: 'fatherName', kind: 'text', required: true, max: 100 }, { name: 'motherName', kind: 'text', nullable: true, max: 100 },
    { name: 'gender', kind: 'select', required: true, options: ['MALE', 'FEMALE', 'OTHER'] }, { name: 'dateOfBirth', kind: 'date', required: true },
    { name: 'bForm', label: 'B-Form / CNIC', kind: 'text', nullable: true, hint: '13 digits; stored encrypted', placeholder: '35202-1234567-1' },
    { name: 'religion', kind: 'text', nullable: true }, { name: 'bloodGroup', kind: 'select', nullable: true, options: BLOOD }, { name: 'nationality', kind: 'text', default: 'Pakistani' },
    { name: 'phone', kind: 'text', nullable: true }, { name: 'email', kind: 'email', nullable: true },
    { name: 'presentAddress', kind: 'text', nullable: true, span: 2 }, { name: 'permanentAddress', kind: 'text', nullable: true, span: 2 }, { name: 'city', kind: 'text', nullable: true },
    { name: 'emergencyName', kind: 'text', nullable: true }, { name: 'emergencyPhone', kind: 'text', nullable: true }, { name: 'previousInstitution', kind: 'text', nullable: true },
    { name: 'needsTransport', kind: 'boolean' }, { name: 'needsHostel', kind: 'boolean' },
    { name: 'createPortalAccount', label: 'Create student portal login', kind: 'boolean' },
  ];
}

