import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ZodTypeAny } from 'zod';
import { isoDate, isoDateTime, marksStr, moneyStr } from '@edusphere/validation';
import { CurrentUser } from '../../common/auth.decorators';
import type { AccessContext } from '../../common/access.service';
import { CRUD_DEFINITIONS } from './crud.definitions';
import type { CrudDef } from './crud.factory';

/**
 * Describes CRUD resources to the dashboard so generic list/edit screens are generated from the
 * same Zod schemas the server validates with — forms can never drift from the API.
 */
export type FieldKind = 'text' | 'textarea' | 'richtext' | 'number' | 'money' | 'boolean' | 'date' | 'datetime' | 'time' | 'select' | 'relation' | 'url' | 'email' | 'json' | 'tags' | 'color';

export interface FieldMeta {
  name: string;
  kind: FieldKind;
  required: boolean;
  nullable: boolean;
  max?: number;
  min?: number;
  options?: string[];
  default?: unknown;
  /** for relation fields: the resource path to load options from and the field used as the label */
  relation?: { path: string; labelField: string };
}

/** Foreign keys the dashboard can offer as dropdowns. Paths are API routes that list the target. */
const RELATIONS: Record<string, { path: string; labelField: string }> = {
  campusId: { path: 'campuses', labelField: 'name' },
  sessionId: { path: 'academic-sessions', labelField: 'name' },
  departmentId: { path: 'departments', labelField: 'name' },
  programId: { path: 'programs', labelField: 'name' },
  classId: { path: 'classes', labelField: 'name' },
  sectionId: { path: 'sections', labelField: 'name' },
  subjectId: { path: 'subjects', labelField: 'name' },
  shiftId: { path: 'shifts', labelField: 'name' },
  classroomId: { path: 'classrooms', labelField: 'name' },
  designationId: { path: 'designations', labelField: 'name' },
  leaveTypeId: { path: 'leave-types', labelField: 'name' },
  feeTypeId: { path: 'finance/fee-types', labelField: 'name' },
  discountId: { path: 'finance/discounts', labelField: 'name' },
  scholarshipId: { path: 'finance/scholarships', labelField: 'name' },
  bankAccountId: { path: 'finance/bank-accounts', labelField: 'title' },
  accountId: { path: 'finance/accounts', labelField: 'name' },
  parentAccountId: { path: 'finance/accounts', labelField: 'name' },
  galleryId: { path: 'website/galleries', labelField: 'title' },
  vehicleId: { path: 'transport/vehicles', labelField: 'registrationNo' },
  driverId: { path: 'transport/drivers', labelField: 'fullName' },
  routeId: { path: 'transport/routes', labelField: 'name' },
  hostelId: { path: 'hostel/hostels', labelField: 'name' },
  roomId: { path: 'hostel/rooms', labelField: 'roomNo' },
  supplierId: { path: 'inventory/suppliers', labelField: 'name' },
  itemId: { path: 'inventory/items', labelField: 'name' },
  categoryId: { path: 'library/categories', labelField: 'name' },
  studentId: { path: 'students', labelField: 'registrationNo' },
  employeeId: { path: 'employees', labelField: 'employeeNo' },
};

/** Same column name, different target, depending on the resource. */
const RELATION_OVERRIDES: Record<string, Record<string, { path: string; labelField: string }>> = {
  sections: { roomId: { path: 'classrooms', labelField: 'name' } },
  'finance/accounts': { parentId: { path: 'finance/accounts', labelField: 'name' } },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const def_ = (t: ZodTypeAny) => (t as any)._def;

function describe(name: string, schema: ZodTypeAny, html: string[], rel: Record<string, { path: string; labelField: string }>): FieldMeta {
  let t: ZodTypeAny = schema;
  let required = true;
  let nullable = false;
  let dflt: unknown;
  // unwrap modifiers while remembering what they say
  for (let i = 0; i < 12; i++) {
    const d = def_(t);
    if (t === isoDate) return { name, kind: 'date', required, nullable, default: dflt };
    if (t === isoDateTime) return { name, kind: 'datetime', required, nullable, default: dflt };
    if (t === moneyStr) return { name, kind: 'money', required, nullable, default: dflt };
    if (t === marksStr) return { name, kind: 'number', required, nullable, default: dflt };
    if (d.typeName === 'ZodOptional') { required = false; t = d.innerType; continue; }
    if (d.typeName === 'ZodNullable') { nullable = true; required = false; t = d.innerType; continue; }
    if (d.typeName === 'ZodDefault') { required = false; dflt = d.defaultValue(); t = d.innerType; continue; }
    if (d.typeName === 'ZodEffects') { t = d.schema; continue; }
    if (d.typeName === 'ZodPipeline') { t = d.in; continue; }
    if (d.typeName === 'ZodUnion') {
      // `x.or(z.literal(''))` style unions: describe the first meaningful branch
      const opts = d.options as ZodTypeAny[];
      if (opts.every((o) => ['ZodString', 'ZodNumber'].includes(def_(o).typeName))) return { name, kind: 'number', required, nullable, default: dflt };
      t = opts.find((o) => def_(o).typeName !== 'ZodLiteral') ?? opts[0];
      continue;
    }
    break;
  }
  const d = def_(t);
  const base = { name, required, nullable, default: dflt };
  switch (d.typeName) {
    case 'ZodBoolean': return { ...base, kind: 'boolean', required: false };
    case 'ZodNumber': {
      const min = d.checks?.find((c: { kind: string }) => c.kind === 'min')?.value;
      const max = d.checks?.find((c: { kind: string }) => c.kind === 'max')?.value;
      return { ...base, kind: 'number', min, max };
    }
    case 'ZodEnum': return { ...base, kind: 'select', options: d.values };
    case 'ZodNativeEnum': return { ...base, kind: 'select', options: Object.values(d.values) };
    case 'ZodArray': return { ...base, kind: 'tags', required: false };
    case 'ZodObject': case 'ZodRecord': return { ...base, kind: 'json' };
    case 'ZodString': {
      const checks = (d.checks ?? []) as Array<{ kind: string; value?: number; regex?: RegExp }>;
      const max = checks.find((c) => c.kind === 'max')?.value;
      const min = checks.find((c) => c.kind === 'min')?.value;
      if (html.includes(name)) return { ...base, kind: 'richtext', max };
      if (checks.some((c) => c.kind === 'uuid')) return rel[name] ? { ...base, kind: 'relation', relation: rel[name] } : { ...base, kind: 'text' };
      if (checks.some((c) => c.kind === 'email')) return { ...base, kind: 'email', max };
      if (checks.some((c) => c.kind === 'datetime')) return { ...base, kind: 'datetime' };
      const rx = checks.find((c) => c.kind === 'regex')?.regex?.source ?? '';
      if (rx.includes('\\d{2}:\\d{2}')) return { ...base, kind: 'time' };
      if (rx.includes('\\d{4}-\\d{2}-\\d{2}')) return { ...base, kind: 'date' };
      if (rx.includes('#') && rx.includes('a-f')) return { ...base, kind: 'color' };
      if (/url|image|cover|photo|logo|link/i.test(name)) return { ...base, kind: 'url', max };
      return { ...base, kind: (max ?? 0) > 300 ? 'textarea' : 'text', max, min };
    }
    default:
      return { ...base, kind: 'text' };
  }
}

export function resourceMeta(def: CrudDef) {
  const shape = def.create.shape as Record<string, ZodTypeAny>;
  const rel = { ...RELATIONS, ...(RELATION_OVERRIDES[def.path] ?? {}) };
  return {
    path: def.path, label: def.label, module: def.module, tag: def.tag,
    publishable: !!def.publishable, revisions: !!def.revisions, readOnly: !!def.readOnly, softDelete: !!def.softDelete,
    search: def.search ?? [], filters: def.filters ?? [], sortable: def.sortable ?? [],
    parent: def.parent ? { field: def.parent.field, ...(rel[def.parent.field] ?? {}) } : null,
    fields: Object.entries(shape).map(([k, v]) => describe(k, v, def.html ?? [], rel)),
  };
}

@ApiTags('Meta')
@Controller('meta')
export class CrudMetaController {
  @Get('resources')
  @ApiOperation({ summary: 'Field descriptions of the generic resources the signed-in user may read' })
  resources(@CurrentUser() ctx: AccessContext) {
    const perms = ctx.permissions;
    return CRUD_DEFINITIONS.filter((d) => perms.has(d.readPerm ?? `${d.module}:read`)).map(resourceMeta);
  }
}
