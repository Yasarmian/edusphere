// One-off schema refactor (kept for reference): adds Prisma relations – and therefore real foreign
// keys – for UUID reference columns that were previously unconstrained.
// Deliberately excluded: audit_logs (append-only evidence must outlive the rows it mentions),
// polymorphic ids (ContentRevision.entityId, JournalEntry.sourceId).
import fs from 'node:fs';

const file = new URL('../schema.src.prisma', import.meta.url);
let src = fs.readFileSync(file, 'utf8');

const USER = ['createdById', 'updatedById', 'decidedById', 'changedById', 'approvedById', 'generatedById', 'receivedById', 'postedById', 'issuedById', 'enteredById',
  'verifiedById', 'publishedById', 'markedById', 'takenById', 'requestedById', 'reviewedById', 'appliedById', 'uploadedById', 'gradedById', 'authorId', 'ownerId',
  'submittedById', 'assignedToId', 'evaluatorId', 'userId'];
const FILE = ['fileId', 'photoFileId', 'avatarFileId', 'attachmentFileId'];
const TARGET = {
  institutionId: 'Institution', campusId: 'Campus', sessionId: 'AcademicSession', classId: 'Class', programId: 'Program', sectionId: 'Section', subjectId: 'Subject',
  teacherId: 'Teacher', substituteTeacherId: 'Teacher', studentId: 'Student', employeeId: 'Employee', guardianId: 'Guardian', departmentId: 'Department', termId: 'Term',
  enrollmentId: 'Enrollment', fromEnrollmentId: 'Enrollment', toEnrollmentId: 'Enrollment', classroomId: 'Classroom', journalEntryId: 'JournalEntry', bankAccountId: 'BankAccount',
  ledgerAccountId: 'ChartOfAccount', expenseAccountId: 'ChartOfAccount', incomeAccountId: 'ChartOfAccount', feeTypeId: 'FeeType', invoiceId: 'Invoice', paymentId: 'Payment',
  parentExamId: 'Examination', stopId: 'RouteStop', vehicleId: 'Vehicle', hostelId: 'Hostel', wardenId: 'Employee', headEmployeeId: 'Employee', assetId: 'Asset', itemId: 'InventoryItem',
  purchaseOrderId: 'PurchaseOrder', reversalOfId: 'JournalEntry', requestId: 'PurchaseRequest', questionId: 'Question', selectedOptionId: 'QuestionOption', reissueOfId: 'Certificate',
};
const OVERRIDE = { 'Section.roomId': 'Classroom', 'ChartOfAccount.parentId': 'ChartOfAccount' };
const SKIP_MODELS = new Set(['AuditLog']);
const SKIP_FIELDS = new Set(['ContentRevision.entityId', 'JournalEntry.sourceId']);

const models = new Map();
for (const m of src.matchAll(/^model (\w+) \{\n([\s\S]*?)\n\}/gm)) models.set(m[1], m[2]);
const back = new Map(); // target -> lines
let added = 0;
for (const [model, body] of models) {
  if (SKIP_MODELS.has(model)) continue;
  const relFields = new Set([...body.matchAll(/fields: \[([^\]]+)\]/g)].flatMap((x) => x[1].split(',').map((s) => s.trim())));
  const existingNames = new Set([...body.matchAll(/^\s+(\w+)\s/gm)].map((x) => x[1]));
  const lines = [];
  for (const f of body.matchAll(/^\s+(\w+Id)\s+String(\??)\s+([^\n]*)@db\.Uuid/gm)) {
    const [, field, opt, attrs] = f;
    const unique = /@unique/.test(attrs);
    if (relFields.has(field) || SKIP_FIELDS.has(`${model}.${field}`)) continue;
    const isUser = USER.includes(field);
    const isFile = FILE.includes(field);
    const target = OVERRIDE[`${model}.${field}`] ?? (isUser ? 'User' : isFile ? 'MediaFile' : TARGET[field]);
    if (!target) { console.warn(`no target for ${model}.${field}`); continue; }
    const nullable = opt === '?';
    const onDelete = (isUser || isFile) && nullable ? 'SetNull' : 'Restrict';
    let name = field.replace(/Id$/, '');
    if (existingNames.has(name)) name = `${name}Ref`;
    const rel = `${model}_${field}`;
    lines.push(`  ${name} ${target}${nullable ? '?' : ''} @relation("${rel}", fields: [${field}], references: [id], onDelete: ${onDelete})`);
    const backName = `${model[0].toLowerCase()}${model.slice(1)}By${field[0].toUpperCase()}${field.slice(1)}`;
    back.set(target, [...(back.get(target) ?? []), `  ${backName} ${model}${unique ? '?' : '[]'} @relation("${rel}")`]);
    added++;
  }
  if (lines.length) src = src.replace(`model ${model} {\n${body}\n}`, `model ${model} {\n${body}\n\n  // integrity relations\n${lines.join('\n')}\n}`);
}
for (const [target, lines] of back) {
  const m = src.match(new RegExp(`^model ${target} \\{\\n([\\s\\S]*?)\\n\\}`, 'm'));
  src = src.replace(m[0], `model ${target} {\n${m[1]}\n\n  // back-relations (integrity)\n${lines.join('\n')}\n}`);
}
fs.writeFileSync(file, src);
console.log(`added ${added} relations`);
