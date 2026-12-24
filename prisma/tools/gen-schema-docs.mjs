#!/usr/bin/env node
// Generates docs/DATABASE_SCHEMA.md and docs/ER_DIAGRAM.md from prisma/schema.prisma (the source of truth).
//   node prisma/tools/gen-schema-docs.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = readFileSync(join(root, 'prisma', 'schema.prisma'), 'utf8');
const SCALARS = new Set(['String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'Bytes']);

const enums = {};
for (const m of src.matchAll(/^enum (\w+) \{([\s\S]*?)^\}/gm)) enums[m[1]] = m[2].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('@@'));
const models = [];
for (const m of src.matchAll(/((?:^\/\/\/.*\n)*)^model (\w+) \{([\s\S]*?)^\}/gm)) {
  const doc = m[1].split('\n').map((l) => l.replace(/^\/\/\/\s?/, '').trim()).filter(Boolean).join(' ');
  const fields = []; const attrs = [];
  let table = m[2];
  for (const raw of m[3].split('\n')) {
    const l = raw.trim();
    if (!l || l.startsWith('//')) continue;
    if (l.startsWith('@@')) { const t = l.match(/@@map\("([^"]+)"\)/); if (t) table = t[1]; else attrs.push(l); continue; }
    const f = l.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
    if (!f) continue;
    const [, name, type, list, opt, rest] = f;
    const col = rest.match(/@map\("([^"]+)"\)/)?.[1] ?? name;
    const rel = rest.match(/@relation\((?:"[^"]*",\s*)?(?:name:\s*"[^"]*",\s*)?fields:\s*\[([^\]]+)\][^)]*?onDelete:\s*(\w+)/);
    fields.push({ name, type, list: !!list, optional: !!opt, col, rest, isRelation: !SCALARS.has(type) && !enums[type], fk: rel ? { fields: rel[1], onDelete: rel[2] } : rest.includes('fields:') ? { fields: rest.match(/fields:\s*\[([^\]]+)\]/)[1], onDelete: '' } : null });
  }
  models.push({ name: m[2], table, doc, fields, attrs });
}

const domain = (t) => {
  const rules = [
    ['Identity & access', /^(user|role|permission|session|refresh|login|password|email|two|api)/],
    ['Institution & settings', /^(institution|campus|setting|holiday|shift|period|academic_session|term|department|designation|sequence|audit|backup|job|notification|media|file)/],
    ['Academics', /^(class|section|subject|program|curriculum|syllab|classroom|timetable|lesson|teacher|homework|assignment_?)/],
    ['Students & admissions', /^(student|guardian|enrol|admission|application|promotion|merit|transfer|discipline|medical)/],
    ['Attendance', /attendance/],
    ['Examinations', /^(exam|mark|grad|result|recheck|question_paper)/],
    ['Fees & finance', /^(fee|invoice|payment|receipt|refund|scholarship|concession|discount|fine|ledger|account|journal|bank|expense|income|budget|gateway|cash)/],
    ['HR & payroll', /^(employee|leave|salary|payroll|payslip|loan|advance|tax|performance|attendance_staff)/],
    ['LMS', /^(course|lms|quiz|submission|question|attempt)/],
    ['Library', /^(library|book)/], ['Transport', /^(transport|route|vehicle|driver|stop)/], ['Hostel', /^(hostel|room|bed)/],
    ['Inventory', /^(inventory|item|stock|supplier|purchase)/], ['Front desk', /^(visitor|gate|call|postal|enquir)/],
    ['Communication & engagement', /^(message|sms|template|announcement|complaint|meeting|certificate|notice|circular|communication)/],
    ['Website CMS', /^(page|website|menu|news|event|gallery|video|slider|testimonial|faq|download|career|job_|achievement|facilit|societ|contact|newsletter|seo|translation|content|popup)/],
  ];
  const extra = { appointments: 'Front desk', inquiries: 'Front desk', assessments: 'Examinations', seating_plans: 'Examinations', invigilation_duties: 'Examinations', interviews: 'Students & admissions',
    asset_maintenance: 'Inventory', assets: 'Inventory', authors: 'Library', publishers: 'Library', reservations: 'Library', calendar_events: 'Academics', chart_of_accounts: 'Fees & finance', other_income: 'Fees & finance',
    document_templates: 'Communication & engagement', parent_teacher_meetings: 'Communication & engagement', employment_contracts: 'HR & payroll', qualifications: 'HR & payroll',
    push_subscriptions: 'Communication & engagement', forum_posts: 'LMS', forum_threads: 'LMS', learning_courses: 'LMS', learning_modules: 'LMS', learning_resources: 'LMS', fuel_logs: 'Transport', galleries: 'Website CMS', id_sequences: 'Institution & settings' };
  if (extra[t]) return extra[t];
  return rules.find(([, re]) => re.test(t))?.[0] ?? 'Other';
};
const groups = new Map();
for (const m of models) { const d = domain(m.table); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(m); }
const order = ['Identity & access', 'Institution & settings', 'Academics', 'Students & admissions', 'Attendance', 'Examinations', 'Fees & finance', 'HR & payroll', 'LMS', 'Library', 'Transport', 'Hostel', 'Inventory', 'Front desk', 'Communication & engagement', 'Website CMS', 'Other'];

const typeOf = (f) => {
  const db = f.rest.match(/@db\.(\w+(?:\([^)]*\))?)/)?.[1];
  const base = enums[f.type] ? `enum ${f.type}` : db === 'Uuid' ? 'uuid' : db?.startsWith('Decimal') ? `numeric${db.slice(7)}` : db === 'Date' ? 'date' : db === 'Timestamptz(6)' ? 'timestamptz' : f.type === 'DateTime' ? 'timestamp' : f.type === 'Json' ? 'jsonb' : f.type.toLowerCase();
  return base + (f.list ? '[]' : '');
};
const notes = (f, m) => {
  const n = [];
  if (f.rest.includes('@id')) n.push('PK');
  if (f.rest.includes('@unique')) n.push('unique');
  const fk = m.fields.find((r) => r.isRelation && r.fk && r.fk.fields.split(',').map((x) => x.trim()).includes(f.name));
  if (fk) n.push(`FK → ${models.find((x) => x.name === fk.type)?.table ?? fk.type}${fk.fk.onDelete ? ` (${fk.fk.onDelete})` : ''}`);
  const def = f.rest.match(/@default\(((?:[^()]|\([^)]*\))*)\)/)?.[1];
  if (def) n.push(`default ${def}`);
  return n.join(', ');
};

let md = `# Database schema\n\nGenerated from \`prisma/schema.prisma\` by \`node prisma/tools/gen-schema-docs.mjs\` — regenerate after every schema change.\n\n`;
md += `PostgreSQL 16 · ${models.length} tables · ${Object.keys(enums).length} enum types · ${src.match(/@relation\(/g)?.length ?? 0} relations.\n\n`;
md += `Conventions: UUID primary keys; snake_case table and column names; money is \`numeric(14,2)\` (never floating point); dates without time are \`date\`, instants are \`timestamptz\` (stored UTC, shown in Asia/Karachi); most tables carry \`institution_id\` for tenant isolation and \`created_at\`/\`updated_at\`. Additional integrity rules that Prisma cannot express (check constraints, partial unique indexes, the balanced-journal trigger and the posted-journal immutability trigger) are in \`prisma/migrations/20261220000100_integrity_constraints\`.\n\n## Contents\n\n`;
for (const g of order.filter((g) => groups.has(g))) md += `- [${g}](#${g.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/ +/g, '-')}) (${groups.get(g).length})\n`;
for (const g of order.filter((g) => groups.has(g))) {
  md += `\n## ${g}\n`;
  for (const m of groups.get(g).sort((a, b) => a.table.localeCompare(b.table))) {
    md += `\n### \`${m.table}\` (${m.name})\n\n${m.doc ? `${m.doc}\n\n` : ''}| Column | Type | Null | Notes |\n|---|---|---|---|\n`;
    for (const f of m.fields.filter((f) => !f.isRelation)) md += `| ${f.col} | ${typeOf(f)} | ${f.optional ? 'yes' : 'no'} | ${notes(f, m)} |\n`;
    const idx = m.attrs.filter((a) => /^@@(unique|index|id)/.test(a));
    if (idx.length) md += `\nIndexes: ${idx.map((a) => `\`${a.replace(/, map: "[^"]*"/, '')}\``).join(' · ')}\n`;
  }
}
md += `\n## Enum types\n\n| Enum | Values |\n|---|---|\n${Object.entries(enums).map(([k, v]) => `| ${k} | ${v.join(', ')} |`).join('\n')}\n`;
writeFileSync(join(root, 'docs', 'DATABASE_SCHEMA.md'), md);

// ER diagrams: one Mermaid diagram per domain (a single diagram of 190+ tables is unreadable)
let er = `# Entity–relationship diagrams\n\nGenerated from \`prisma/schema.prisma\` by \`node prisma/tools/gen-schema-docs.mjs\`. One diagram per domain; links to tables in other domains are shown with the foreign table name only. Column details are in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). GitHub, GitLab and VS Code (Markdown Preview Mermaid) render these diagrams.\n\n`;
er += `## Overview\n\n\`\`\`mermaid\nflowchart LR\n  INST[Institution & campuses] --> ACAD[Academics: sessions, classes, sections, subjects]\n  INST --> USERS[Users, roles, permissions]\n  ACAD --> STU[Students & guardians]\n  ADM[Admissions] --> STU\n  STU --> ATT[Attendance]\n  STU --> EXM[Exams & results]\n  STU --> FEE[Fee invoices & payments]\n  FEE --> GL[General ledger: journals]\n  HR[Employees & payroll] --> GL\n  HR --> ACAD\n  STU --> LMS[LMS]\n  STU --> OPS[Library, transport, hostel]\n  INV[Inventory & purchasing] --> GL\n  CMS[Website CMS] --> PUB[Public website]\n  USERS --> AUD[Audit log]\n\`\`\`\n`;
const nameOf = (n) => models.find((x) => x.name === n)?.table ?? n;
for (const g of order.filter((g) => groups.has(g))) {
  const inG = new Set(groups.get(g).map((m) => m.name));
  er += `\n## ${g}\n\n\`\`\`mermaid\nerDiagram\n`;
  const seen = new Set();
  for (const m of groups.get(g)) {
    const cols = m.fields.filter((f) => !f.isRelation && (f.rest.includes('@id') || f.rest.includes('@unique') || /Id$/.test(f.name) || ['name', 'title', 'status', 'code'].includes(f.name))).slice(0, 8);
    er += `  ${m.table} {\n${cols.map((f) => `    ${typeOf(f).replace(/[^a-zA-Z0-9_]/g, '_')} ${f.col}${f.rest.includes('@id') ? ' PK' : / → |Id$/.test(f.name) ? ' FK' : ''}`).join('\n')}\n  }\n`;
    for (const f of m.fields.filter((f) => f.isRelation && f.fk)) {
      const key = `${m.table}-${f.type}-${f.name}`; if (seen.has(key)) continue; seen.add(key);
      const target = nameOf(f.type);
      if (!inG.has(f.type) && !['users', 'institutions', 'campuses', 'students', 'employees', 'academic_sessions', 'sections', 'classes', 'subjects'].includes(target)) continue;
      er += `  ${target} ||--o{ ${m.table} : "${f.name}"\n`;
    }
  }
  er += '```\n';
}
writeFileSync(join(root, 'docs', 'ER_DIAGRAM.md'), er);
console.log(`docs/DATABASE_SCHEMA.md and docs/ER_DIAGRAM.md written: ${models.length} tables, ${Object.keys(enums).length} enums`);
const other = groups.get('Other')?.map((m) => m.table) ?? [];
if (other.length) console.log('Unclassified tables:', other.join(', '));
