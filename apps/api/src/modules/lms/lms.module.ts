import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { assignmentSchema, D, gradeSubmissionSchema, isoDateTime, quizAnswerSchema, submissionSchema, uuid } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService } from '../../common/platform.services';
import { NotifyService } from '../../common/messaging.service';
import { cleanHtml } from '../crud/crud.factory';
import { conflict, DomainError, forbidden, notFound, ZodPipe } from '../../common/http';

const courseSchema = z.object({ sessionId: uuid, sectionId: uuid, subjectId: uuid, title: z.string().min(3).max(150), description: z.string().max(5000).optional() });
const moduleSchema = z.object({ week: z.number().int().min(1).max(60), title: z.string().min(2).max(150) });
const resourceSchema = z.object({ type: z.enum(['NOTE', 'PDF', 'VIDEO_LINK', 'LINK', 'FILE']), title: z.string().min(2).max(150), body: z.string().max(50_000).optional(), url: z.string().url().optional(), fileId: uuid.optional() });
const questionSchema = z.object({
  type: z.enum(['MCQ', 'TRUE_FALSE', 'SHORT', 'DESCRIPTIVE']), text: z.string().min(3).max(5000), marks: z.union([z.string(), z.number()]).transform(String), explanation: z.string().max(2000).optional(),
  acceptedAnswers: z.array(z.string().max(200)).default([]),
  options: z.array(z.object({ text: z.string().min(1).max(500), isCorrect: z.boolean() })).default([]),
}).superRefine((q, ctx) => {
  if (['MCQ', 'TRUE_FALSE'].includes(q.type)) {
    if (q.options.length < 2) ctx.addIssue({ code: 'custom', message: 'Objective questions need at least two options', path: ['options'] });
    if (q.options.filter((o) => o.isCorrect).length !== 1) ctx.addIssue({ code: 'custom', message: 'Mark exactly one correct option', path: ['options'] });
  }
});
const quizSchema = z.object({
  courseId: uuid, title: z.string().min(3).max(150), instructions: z.string().max(5000).optional(), timeLimitMinutes: z.number().int().min(1).max(300), maxAttempts: z.number().int().min(1).max(10),
  opensAt: isoDateTime, closesAt: isoDateTime, randomize: z.boolean().default(true), answersVisibleAt: isoDateTime.nullable().optional(), questionIds: z.array(uuid).min(1).max(200),
});

@Injectable()
export class LmsService {
  constructor(private prisma: PrismaService, private access: AccessService, private audit: AuditService, private notify: NotifyService) {}

  private async courseForWrite(ctx: AccessContext, courseId: string) {
    const c = await this.prisma.learningCourse.findUnique({ where: { id: courseId } });
    if (!c) throw notFound('Course');
    await this.access.assertSection(ctx, c.sectionId, { subjectId: c.subjectId, write: true });
    return c;
  }

  private async courseForRead(ctx: AccessContext, courseId: string) {
    const c = await this.prisma.learningCourse.findUnique({ where: { id: courseId } });
    if (!c) throw notFound('Course');
    await this.access.assertSection(ctx, c.sectionId);
    if ((ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') && !c.isPublished) throw notFound('Course');
    return c;
  }

  async myCourses(ctx: AccessContext) {
    let where: Prisma.LearningCourseWhereInput = {};
    if (ctx.scope === 'OWN_CLASSES') where = { teacherId: ctx.teacherId ?? '-' };
    else if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') {
      const ids = ctx.scope === 'SELF' ? [ctx.studentId] : ctx.childStudentIds;
      const sections = (await this.prisma.enrollment.findMany({ where: { studentId: { in: ids.filter(Boolean) as string[] }, status: 'ACTIVE' }, select: { sectionId: true } })).map((e) => e.sectionId);
      where = { sectionId: { in: sections }, isPublished: true };
    } else {
      const sections = await this.prisma.section.findMany({ where: this.access.campusWhere(ctx) as Prisma.SectionWhereInput, select: { id: true } });
      where = { sectionId: { in: sections.map((s) => s.id) } };
    }
    const courses = await this.prisma.learningCourse.findMany({ where, include: { _count: { select: { modules: true, assignments: true, quizzes: true } }, section: { select: { name: true, class: { select: { name: true } } } }, subject: { select: { name: true } }, teacher: { select: { employee: { select: { firstName: true, lastName: true } } } } }, orderBy: { title: 'asc' } });
    return courses;
  }

  async createCourse(ctx: AccessContext, b: z.infer<typeof courseSchema>) {
    await this.access.assertSection(ctx, b.sectionId, { subjectId: b.subjectId, write: true });
    const teacherId = ctx.teacherId ?? (await this.prisma.teacherAssignment.findFirst({ where: { sectionId: b.sectionId, subjectId: b.subjectId, sessionId: b.sessionId } }))?.teacherId;
    if (!teacherId) throw new DomainError('NO_TEACHER', 'Assign a teacher to this subject first');
    return this.prisma.learningCourse.create({ data: { ...b, teacherId, description: b.description ? cleanHtml(b.description) : null } });
  }

  async course(ctx: AccessContext, id: string) {
    await this.courseForRead(ctx, id);
    const isStudent = ctx.scope === 'SELF' || ctx.scope === 'CHILDREN';
    return this.prisma.learningCourse.findUnique({
      where: { id },
      include: {
        modules: { orderBy: [{ week: 'asc' }, { sortOrder: 'asc' }], include: { resources: { orderBy: { createdAt: 'asc' } } } },
        // students and parents also get their own (or their children's) submissions and attempts
        assignments: { where: isStudent ? { isPublished: true } : {}, orderBy: { dueAt: 'asc' }, include: isStudent ? { submissions: { where: { studentId: { in: ctx.scope === 'SELF' ? [ctx.studentId!] : ctx.childStudentIds } }, select: { id: true, studentId: true, submittedAt: true, isLate: true, finalMarks: true, feedback: true, gradedAt: true } } } : { _count: { select: { submissions: true } } } },
        quizzes: { where: isStudent ? { isPublished: true } : {}, orderBy: { opensAt: 'asc' }, select: { id: true, title: true, opensAt: true, closesAt: true, timeLimitMinutes: true, maxAttempts: true, isPublished: true, answersVisibleAt: true,
          ...(isStudent ? { attempts: { where: { studentId: { in: ctx.scope === 'SELF' ? [ctx.studentId!] : ctx.childStudentIds } }, select: { id: true, attemptNo: true, status: true, score: true, maxScore: true, startedAt: true, expiresAt: true } } } : { _count: { select: { attempts: true } } }) } },
        announcements: { orderBy: { createdAt: 'desc' }, take: 20 },
        forumThreads: { orderBy: { createdAt: 'desc' }, take: 50, include: { _count: { select: { posts: true } } } },
      },
    });
  }

  async addModule(ctx: AccessContext, courseId: string, b: z.infer<typeof moduleSchema>) {
    await this.courseForWrite(ctx, courseId);
    return this.prisma.learningModule.create({ data: { courseId, ...b } });
  }

  async addResource(ctx: AccessContext, moduleId: string, b: z.infer<typeof resourceSchema>) {
    const m = await this.prisma.learningModule.findUnique({ where: { id: moduleId } });
    if (!m) throw notFound('Module');
    await this.courseForWrite(ctx, m.courseId);
    if (b.type === 'VIDEO_LINK' && b.url && !/^https:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com|drive\.google\.com)\//.test(b.url)) throw new DomainError('VIDEO_HOST', 'Video links must be YouTube, Vimeo or Google Drive');
    return this.prisma.learningResource.create({ data: { moduleId, ...b, body: b.body ? cleanHtml(b.body) : null } });
  }

  async announce(ctx: AccessContext, courseId: string, b: { title: string; body: string }) {
    const c = await this.courseForWrite(ctx, courseId);
    const a = await this.prisma.courseAnnouncement.create({ data: { courseId, title: b.title, body: cleanHtml(b.body) } });
    const students = await this.prisma.student.findMany({ where: { enrollments: { some: { sectionId: c.sectionId, status: 'ACTIVE' } }, userId: { not: null } }, select: { userId: true } });
    for (const s of students) await this.notify.toUser(ctx.institutionId, s.userId!, 'COURSE_ANNOUNCEMENT', { course: c.title, title: b.title }, { channels: ['IN_APP'], link: `/portal/courses/${c.id}`, fallbackTitle: '{{course}}: {{title}}', fallbackBody: '{{title}}' });
    return a;
  }

  // ------------------------------------------------------------- assignments
  async createAssignment(ctx: AccessContext, b: z.infer<typeof assignmentSchema>) {
    const c = await this.courseForWrite(ctx, b.courseId);
    if (b.lateCutoffAt && new Date(b.lateCutoffAt) < new Date(b.dueAt)) throw new DomainError('INVALID_CUTOFF', 'Late cut-off must be after the due date');
    const a = await this.prisma.assignment.create({ data: { courseId: b.courseId, title: b.title, instructions: cleanHtml(b.instructions), dueAt: new Date(b.dueAt), maxMarks: b.maxMarks, allowLate: b.allowLate, latePenaltyPercent: b.latePenaltyPercent, lateCutoffAt: b.lateCutoffAt ? new Date(b.lateCutoffAt) : null } });
    const students = await this.prisma.student.findMany({ where: { enrollments: { some: { sectionId: c.sectionId, status: 'ACTIVE' } }, userId: { not: null } }, select: { userId: true } });
    for (const s of students) await this.notify.toUser(ctx.institutionId, s.userId!, 'ASSIGNMENT_NEW', { course: c.title, title: b.title, due: new Date(b.dueAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }) }, { channels: ['IN_APP'], fallbackTitle: 'New assignment: {{title}}', fallbackBody: '{{course}} — due {{due}}' });
    return a;
  }

  /** Server-side deadline enforcement and late flagging. */
  async submit(ctx: AccessContext, assignmentId: string, b: z.infer<typeof submissionSchema>) {
    if (!ctx.studentId) throw forbidden('Only students can submit assignments');
    const a = await this.prisma.assignment.findUnique({ where: { id: assignmentId }, include: { course: true } });
    if (!a || !a.isPublished) throw notFound('Assignment');
    await this.access.assertSection(ctx, a.course.sectionId);
    if (!b.text && !b.fileId) throw new DomainError('EMPTY_SUBMISSION', 'Add text or attach a file');
    const now = new Date();
    const late = now > a.dueAt;
    if (late && (!a.allowLate || (a.lateCutoffAt && now > a.lateCutoffAt))) throw new DomainError('DEADLINE_PASSED', 'The submission deadline has passed');
    const existing = await this.prisma.submission.findUnique({ where: { assignmentId_studentId: { assignmentId, studentId: ctx.studentId } } });
    if (existing?.gradedAt) throw conflict('This submission has already been graded');
    return this.prisma.submission.upsert({
      where: { assignmentId_studentId: { assignmentId, studentId: ctx.studentId } },
      create: { assignmentId, studentId: ctx.studentId, text: b.text, fileId: b.fileId, isLate: late },
      update: { text: b.text, fileId: b.fileId, isLate: late, submittedAt: now },
    });
  }

  async submissions(ctx: AccessContext, assignmentId: string) {
    const a = await this.prisma.assignment.findUnique({ where: { id: assignmentId }, include: { course: true } });
    if (!a) throw notFound('Assignment');
    await this.access.assertSection(ctx, a.course.sectionId, { subjectId: a.course.subjectId, write: true });
    const [subs, enrolled] = await Promise.all([
      this.prisma.submission.findMany({ where: { assignmentId } }),
      this.prisma.enrollment.findMany({ where: { sectionId: a.course.sectionId, status: 'ACTIVE' }, select: { rollNo: true, student: { select: { id: true, firstName: true, lastName: true, registrationNo: true } } }, orderBy: { rollNo: 'asc' } }),
    ]);
    return enrolled.map((e) => ({ ...e.student, rollNo: e.rollNo, submission: subs.find((s) => s.studentId === e.student.id) ?? null }));
  }

  async grade(ctx: AccessContext, submissionId: string, b: z.infer<typeof gradeSubmissionSchema>) {
    const s = await this.prisma.submission.findUnique({ where: { id: submissionId }, include: { assignment: { include: { course: true } } } });
    if (!s) throw notFound('Submission');
    await this.access.assertSection(ctx, s.assignment.course.sectionId, { subjectId: s.assignment.course.subjectId, write: true });
    if (D(b.rawMarks).gt(s.assignment.maxMarks)) throw new DomainError('INVALID_MARKS', 'Marks exceed the maximum');
    const final = s.isLate ? D(b.rawMarks).mul(D(100).minus(s.assignment.latePenaltyPercent)).div(100).toDecimalPlaces(2) : D(b.rawMarks);
    const r = await this.prisma.submission.update({ where: { id: submissionId }, data: { rawMarks: b.rawMarks, finalMarks: final.toFixed(2), feedback: b.feedback, gradedById: ctx.userId, gradedAt: new Date() } });
    await this.audit.log(ctx, { action: 'ASSIGNMENT_GRADED', module: 'lms', recordId: submissionId, newValues: { rawMarks: b.rawMarks, final: final.toFixed(2) } });
    return r;
  }

  // ------------------------------------------------------------- question bank & quizzes
  async createBank(ctx: AccessContext, b: { subjectId: string; name: string }) {
    if (!ctx.teacherId && !ctx.permissions.has('lms:create')) throw forbidden();
    if (!(await this.prisma.subject.count({ where: { id: b.subjectId, institutionId: ctx.institutionId } }))) throw notFound('Subject');
    return this.prisma.questionBank.create({ data: { subjectId: b.subjectId, name: b.name, ownerId: ctx.userId } });
  }

  async banks(ctx: AccessContext) {
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') throw forbidden();
    return this.prisma.questionBank.findMany({ where: { subject: { institutionId: ctx.institutionId }, ...(ctx.scope === 'OWN_CLASSES' ? { ownerId: ctx.userId } : {}) }, include: { _count: { select: { questions: true } }, subject: { select: { name: true } } } });
  }

  async addQuestion(ctx: AccessContext, bankId: string, b: z.infer<typeof questionSchema>) {
    const bank = await this.prisma.questionBank.findFirst({ where: { id: bankId, subject: { institutionId: ctx.institutionId } } });
    if (!bank) throw notFound('Question bank');
    if (bank.ownerId !== ctx.userId && ctx.scope === 'OWN_CLASSES') throw forbidden();
    return this.prisma.question.create({
      data: { bankId, type: b.type, text: b.text, marks: b.marks, explanation: b.explanation, acceptedAnswers: b.acceptedAnswers.map((a) => a.trim().toLowerCase()), options: { create: b.options.map((o, i) => ({ text: o.text, isCorrect: o.isCorrect, sortOrder: i })) } },
      include: { options: true },
    });
  }

  async bankQuestions(ctx: AccessContext, bankId: string) {
    const bank = await this.prisma.questionBank.findFirst({ where: { id: bankId, subject: { institutionId: ctx.institutionId } } });
    if (!bank) throw notFound('Question bank');
    if (bank.ownerId !== ctx.userId && ctx.scope === 'OWN_CLASSES') throw forbidden();
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') throw forbidden();
    return this.prisma.question.findMany({ where: { bankId }, include: { options: { orderBy: { sortOrder: 'asc' } } } });
  }

  async createQuiz(ctx: AccessContext, b: z.infer<typeof quizSchema>) {
    await this.courseForWrite(ctx, b.courseId);
    if (new Date(b.closesAt) <= new Date(b.opensAt)) throw new DomainError('INVALID_WINDOW', 'Closing time must be after opening time');
    const n = await this.prisma.question.count({ where: { id: { in: b.questionIds }, bank: { subject: { institutionId: ctx.institutionId } } } });
    if (n !== b.questionIds.length) throw new DomainError('INVALID_QUESTIONS', 'Unknown question');
    return this.prisma.quiz.create({
      data: { courseId: b.courseId, title: b.title, instructions: b.instructions, timeLimitMinutes: b.timeLimitMinutes, maxAttempts: b.maxAttempts, opensAt: new Date(b.opensAt), closesAt: new Date(b.closesAt), randomize: b.randomize, answersVisibleAt: b.answersVisibleAt ? new Date(b.answersVisibleAt) : null, questions: { create: b.questionIds.map((q, i) => ({ questionId: q, sortOrder: i })) } },
    });
  }

  async publishQuiz(ctx: AccessContext, id: string, publish: boolean) {
    const q = await this.prisma.quiz.findUnique({ where: { id } });
    if (!q) throw notFound('Quiz');
    await this.courseForWrite(ctx, q.courseId);
    return this.prisma.quiz.update({ where: { id }, data: { isPublished: publish } });
  }

  /** Starts an attempt: time limit and window are enforced on the server; correct answers are never sent. */
  async startAttempt(ctx: AccessContext, quizId: string) {
    if (!ctx.studentId) throw forbidden('Only students can attempt quizzes');
    const quiz = await this.prisma.quiz.findUnique({ where: { id: quizId }, include: { course: true, questions: { orderBy: { sortOrder: 'asc' } } } });
    if (!quiz || !quiz.isPublished) throw notFound('Quiz');
    await this.access.assertSection(ctx, quiz.course.sectionId);
    const now = new Date();
    if (now < quiz.opensAt) throw new DomainError('QUIZ_NOT_OPEN', 'This quiz has not opened yet');
    if (now > quiz.closesAt) throw new DomainError('QUIZ_CLOSED', 'This quiz is closed');
    const open = await this.prisma.quizAttempt.findFirst({ where: { quizId, studentId: ctx.studentId, status: 'IN_PROGRESS' } });
    if (open && open.expiresAt > now) return this.attemptView(open.id, ctx.studentId);
    if (open) await this.finalize(open.id);
    const count = await this.prisma.quizAttempt.count({ where: { quizId, studentId: ctx.studentId } });
    if (count >= quiz.maxAttempts) throw new DomainError('NO_ATTEMPTS_LEFT', `Maximum ${quiz.maxAttempts} attempt(s) used`);
    const order = quiz.questions.map((q) => q.questionId);
    if (quiz.randomize) for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    const expiresAt = new Date(Math.min(now.getTime() + quiz.timeLimitMinutes * 60_000, quiz.closesAt.getTime()));
    const a = await this.prisma.quizAttempt.create({ data: { quizId, studentId: ctx.studentId, attemptNo: count + 1, questionOrder: order, expiresAt } });
    return this.attemptView(a.id, ctx.studentId);
  }

  /** Re-opens an in-progress attempt (e.g. after a page reload). Expired attempts are finalised instead. */
  async resumeAttempt(ctx: AccessContext, attemptId: string) {
    const a = await this.prisma.quizAttempt.findUnique({ where: { id: attemptId } });
    if (!a || a.studentId !== ctx.studentId) throw notFound('Attempt');
    if (a.status !== 'IN_PROGRESS') throw conflict('This attempt has been submitted');
    if (Date.now() > a.expiresAt.getTime() + 30_000) {
      await this.finalize(a.id);
      throw new DomainError('TIME_UP', 'Time is up. Answers saved before the deadline were submitted.');
    }
    return this.attemptView(a.id, ctx.studentId!);
  }

  private async attemptView(attemptId: string, studentId: string) {
    const a = await this.prisma.quizAttempt.findUnique({ where: { id: attemptId }, include: { answers: true, quiz: true } });
    if (!a || a.studentId !== studentId) throw notFound('Attempt');
    const qs = await this.prisma.question.findMany({ where: { id: { in: a.questionOrder } }, include: { options: { orderBy: { sortOrder: 'asc' }, select: { id: true, text: true } } } });
    return {
      attemptId: a.id, quizTitle: a.quiz.title, expiresAt: a.expiresAt, serverTime: new Date(), status: a.status,
      questions: a.questionOrder.map((id) => qs.find((q) => q.id === id)!).filter(Boolean).map((q) => ({ id: q.id, type: q.type, text: q.text, marks: q.marks, options: q.options, saved: a.answers.find((x) => x.questionId === q.id) ?? null })),
    };
  }

  async saveAnswers(ctx: AccessContext, attemptId: string, b: z.infer<typeof quizAnswerSchema>, submit: boolean) {
    const a = await this.prisma.quizAttempt.findUnique({ where: { id: attemptId } });
    if (!a || a.studentId !== ctx.studentId) throw notFound('Attempt');
    if (a.status !== 'IN_PROGRESS') throw conflict('This attempt has been submitted');
    const now = new Date();
    // grace of 30 seconds for network latency
    if (now.getTime() > a.expiresAt.getTime() + 30_000) {
      await this.finalize(a.id);
      throw new DomainError('TIME_UP', 'Time is up. Answers saved before the deadline were submitted.');
    }
    const allowed = new Set(a.questionOrder);
    for (const ans of b.answers) {
      if (!allowed.has(ans.questionId)) throw new DomainError('INVALID_QUESTION', 'Question is not part of this attempt');
      if (ans.selectedOptionId) {
        const ok = await this.prisma.questionOption.count({ where: { id: ans.selectedOptionId, questionId: ans.questionId } });
        if (!ok) throw new DomainError('INVALID_OPTION', 'Option does not belong to the question');
      }
      await this.prisma.quizAnswer.upsert({
        where: { attemptId_questionId: { attemptId, questionId: ans.questionId } },
        create: { attemptId, questionId: ans.questionId, selectedOptionId: ans.selectedOptionId, text: ans.text },
        update: { selectedOptionId: ans.selectedOptionId, text: ans.text },
      });
    }
    if (submit) return this.finalize(attemptId);
    return { saved: b.answers.length, expiresAt: a.expiresAt };
  }

  /** Auto-grades objective & short answers; descriptive answers await manual grading. */
  private async finalize(attemptId: string) {
    const a = await this.prisma.quizAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true } });
    if (a.status !== 'IN_PROGRESS') return { status: a.status, score: a.score };
    const qs = await this.prisma.question.findMany({ where: { id: { in: a.questionOrder } }, include: { options: true } });
    let score = D(0);
    let max = D(0);
    let needsManual = false;
    for (const q of qs) {
      max = max.plus(q.marks);
      const ans = a.answers.find((x) => x.questionId === q.id);
      let correct: boolean | null = null;
      if (q.type === 'MCQ' || q.type === 'TRUE_FALSE') correct = !!ans?.selectedOptionId && q.options.find((o) => o.id === ans.selectedOptionId)?.isCorrect === true;
      else if (q.type === 'SHORT' && q.acceptedAnswers.length) correct = !!ans?.text && q.acceptedAnswers.includes(ans.text.trim().toLowerCase());
      else needsManual = needsManual || !!ans?.text;
      if (correct !== null) {
        const awarded = correct ? D(q.marks) : D(0);
        score = score.plus(awarded);
        if (ans) await this.prisma.quizAnswer.update({ where: { id: ans.id }, data: { isCorrect: correct, awardedMarks: awarded.toFixed(2) } });
      }
    }
    const r = await this.prisma.quizAttempt.update({ where: { id: attemptId }, data: { status: needsManual ? 'SUBMITTED' : 'GRADED', submittedAt: new Date(), score: score.toFixed(2), maxScore: max.toFixed(2) } });
    return { status: r.status, score: r.score, maxScore: r.maxScore };
  }

  async gradeAnswer(ctx: AccessContext, answerId: string, marks: string) {
    const ans = await this.prisma.quizAnswer.findUnique({ where: { id: answerId }, include: { attempt: { include: { quiz: { include: { course: true } } } } } });
    if (!ans) throw notFound('Answer');
    await this.access.assertSection(ctx, ans.attempt.quiz.course.sectionId, { subjectId: ans.attempt.quiz.course.subjectId, write: true });
    const q = await this.prisma.question.findUniqueOrThrow({ where: { id: ans.questionId } });
    if (D(marks).gt(q.marks)) throw new DomainError('INVALID_MARKS', 'Marks exceed the question maximum');
    await this.prisma.quizAnswer.update({ where: { id: answerId }, data: { awardedMarks: marks, isCorrect: D(marks).gt(0) } });
    const all = await this.prisma.quizAnswer.findMany({ where: { attemptId: ans.attemptId } });
    const total = all.reduce((a, x) => a.plus(x.awardedMarks ?? 0), D(0));
    const qs = await this.prisma.question.findMany({ where: { id: { in: all.map((x) => x.questionId) }, type: 'DESCRIPTIVE' } });
    const pending = all.some((x) => qs.some((q) => q.id === x.questionId) && x.awardedMarks == null);
    return this.prisma.quizAttempt.update({ where: { id: ans.attemptId }, data: { score: total.toFixed(2), status: pending ? 'SUBMITTED' : 'GRADED' } });
  }

  /** Students see correct answers only after answersVisibleAt. */
  async review(ctx: AccessContext, attemptId: string) {
    const a = await this.prisma.quizAttempt.findUnique({ where: { id: attemptId }, include: { quiz: { include: { course: true } }, answers: true } });
    if (!a) throw notFound('Attempt');
    const isOwner = a.studentId === ctx.studentId || ctx.childStudentIds.includes(a.studentId);
    if (!isOwner) await this.access.assertSection(ctx, a.quiz.course.sectionId, { subjectId: a.quiz.course.subjectId, write: true });
    if (a.status === 'IN_PROGRESS' && isOwner) throw new DomainError('IN_PROGRESS', 'Submit the attempt first');
    const reveal = !isOwner || (a.quiz.answersVisibleAt != null && a.quiz.answersVisibleAt <= new Date());
    const qs = await this.prisma.question.findMany({ where: { id: { in: a.questionOrder } }, include: { options: { orderBy: { sortOrder: 'asc' } } } });
    return {
      attemptId: a.id, status: a.status, score: a.score, maxScore: a.maxScore, answersRevealed: reveal,
      questions: a.questionOrder.map((id) => qs.find((q) => q.id === id)!).filter(Boolean).map((q) => {
        const ans = a.answers.find((x) => x.questionId === q.id);
        return {
          id: q.id, text: q.text, type: q.type, marks: q.marks, yourAnswer: ans ? { selectedOptionId: ans.selectedOptionId, text: ans.text, awardedMarks: ans.awardedMarks, isCorrect: reveal ? ans.isCorrect : undefined, answerId: ans.id } : null,
          options: q.options.map((o) => ({ id: o.id, text: o.text, ...(reveal ? { isCorrect: o.isCorrect } : {}) })),
          ...(reveal ? { explanation: q.explanation, acceptedAnswers: q.acceptedAnswers } : {}),
        };
      }),
    };
  }

  async quizAttempts(ctx: AccessContext, quizId: string) {
    const quiz = await this.prisma.quiz.findUnique({ where: { id: quizId }, include: { course: true } });
    if (!quiz) throw notFound('Quiz');
    await this.access.assertSection(ctx, quiz.course.sectionId, { subjectId: quiz.course.subjectId, write: true });
    return this.prisma.quizAttempt.findMany({ where: { quizId }, orderBy: [{ studentId: 'asc' }, { attemptNo: 'asc' }] });
  }

  // ------------------------------------------------------------- forum & progress
  async thread(ctx: AccessContext, courseId: string, b: { title: string; body: string }) {
    await this.courseForRead(ctx, courseId);
    return this.prisma.forumThread.create({ data: { courseId, authorId: ctx.userId, title: b.title, body: cleanHtml(b.body) } });
  }

  async posts(ctx: AccessContext, threadId: string) {
    const t = await this.prisma.forumThread.findUnique({ where: { id: threadId }, include: { posts: { orderBy: { createdAt: 'asc' } } } });
    if (!t) throw notFound('Thread');
    await this.courseForRead(ctx, t.courseId);
    const users = await this.prisma.user.findMany({ where: { id: { in: [t.authorId, ...t.posts.map((p) => p.authorId)] } }, select: { id: true, fullName: true } });
    const name = (id: string) => users.find((u) => u.id === id)?.fullName ?? 'User';
    return { ...t, author: name(t.authorId), posts: t.posts.map((p) => ({ ...p, author: name(p.authorId) })) };
  }

  async reply(ctx: AccessContext, threadId: string, body: string) {
    const t = await this.prisma.forumThread.findUnique({ where: { id: threadId } });
    if (!t) throw notFound('Thread');
    await this.courseForRead(ctx, t.courseId);
    return this.prisma.forumPost.create({ data: { threadId, authorId: ctx.userId, body: cleanHtml(body) } });
  }

  async progress(ctx: AccessContext, courseId: string) {
    const c = await this.courseForRead(ctx, courseId);
    const studentIds = ctx.scope === 'SELF' ? [ctx.studentId!] : ctx.scope === 'CHILDREN' ? ctx.childStudentIds : (await this.prisma.enrollment.findMany({ where: { sectionId: c.sectionId, status: 'ACTIVE' }, select: { studentId: true } })).map((e) => e.studentId);
    const [assignments, quizzes] = await Promise.all([
      this.prisma.assignment.findMany({ where: { courseId, isPublished: true }, include: { submissions: { where: { studentId: { in: studentIds } } } } }),
      this.prisma.quiz.findMany({ where: { courseId, isPublished: true }, include: { attempts: { where: { studentId: { in: studentIds } } } } }),
    ]);
    const students = await this.prisma.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, firstName: true, lastName: true } });
    return students.map((s) => ({
      studentId: s.id, name: `${s.firstName} ${s.lastName}`,
      assignmentsSubmitted: assignments.filter((a) => a.submissions.some((x) => x.studentId === s.id)).length, assignmentsTotal: assignments.length,
      quizzesAttempted: quizzes.filter((q) => q.attempts.some((x) => x.studentId === s.id)).length, quizzesTotal: quizzes.length,
      averageAssignment: (() => { const g = assignments.flatMap((a) => a.submissions.filter((x) => x.studentId === s.id && x.finalMarks != null).map((x) => D(x.finalMarks!).div(a.maxMarks).mul(100))); return g.length ? g.reduce((a, b) => a.plus(b), D(0)).div(g.length).toFixed(1) : null; })(),
    }));
  }
}

@ApiTags('LMS')
@Controller('lms')
export class LmsController {
  constructor(private svc: LmsService) {}

  @Get('courses') @Permissions('lms:read') mine(@CurrentUser() ctx: AccessContext) { return this.svc.myCourses(ctx); }
  @Post('courses') @Permissions('lms:create') create(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(courseSchema)) b: z.infer<typeof courseSchema>) { return this.svc.createCourse(ctx, b); }
  @Get('courses/:id') @Permissions('lms:read') course(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.course(ctx, id); }
  @Post('courses/:id/modules') @Permissions('lms:create') module(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(moduleSchema)) b: z.infer<typeof moduleSchema>) { return this.svc.addModule(ctx, id, b); }
  @Post('modules/:id/resources') @Permissions('lms:create') resource(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(resourceSchema)) b: z.infer<typeof resourceSchema>) { return this.svc.addResource(ctx, id, b); }
  @Post('courses/:id/announcements') @Permissions('lms:create') announce(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ title: z.string().min(3).max(150), body: z.string().min(1).max(10000) }))) b: { title: string; body: string }) { return this.svc.announce(ctx, id, b); }
  @Get('courses/:id/progress') @Permissions('lms:read') progress(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.progress(ctx, id); }

  @Post('assignments') @Permissions('lms:create') assignment(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(assignmentSchema)) b: z.infer<typeof assignmentSchema>) { return this.svc.createAssignment(ctx, b); }
  @Post('assignments/:id/submit') @Permissions('lms:read') submit(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(submissionSchema)) b: z.infer<typeof submissionSchema>) { return this.svc.submit(ctx, id, b); }
  @Get('assignments/:id/submissions') @Permissions('lms:update') subs(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.submissions(ctx, id); }
  @Put('submissions/:id/grade') @Permissions('lms:update') grade(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(gradeSubmissionSchema)) b: z.infer<typeof gradeSubmissionSchema>) { return this.svc.grade(ctx, id, b); }

  @Get('question-banks') @Permissions('lms:create') banks(@CurrentUser() ctx: AccessContext) { return this.svc.banks(ctx); }
  @Post('question-banks') @Permissions('lms:create') bank(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ subjectId: uuid, name: z.string().min(2).max(100) }))) b: { subjectId: string; name: string }) { return this.svc.createBank(ctx, b); }
  @Get('question-banks/:id/questions') @Permissions('lms:create') questions(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.bankQuestions(ctx, id); }
  @Post('question-banks/:id/questions') @Permissions('lms:create') question(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(questionSchema)) b: z.infer<typeof questionSchema>) { return this.svc.addQuestion(ctx, id, b); }

  @Post('quizzes') @Permissions('lms:create') quiz(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(quizSchema)) b: z.infer<typeof quizSchema>) { return this.svc.createQuiz(ctx, b); }
  @Post('quizzes/:id/publish') @Permissions('lms:update') publishQuiz(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ publish: z.boolean() }))) b: { publish: boolean }) { return this.svc.publishQuiz(ctx, id, b.publish); }
  @Post('quizzes/:id/attempts') @Permissions('lms:read') start(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.startAttempt(ctx, id); }
  @Get('quizzes/:id/attempts') @Permissions('lms:update') attempts(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.quizAttempts(ctx, id); }
  @Put('attempts/:id/answers') @Permissions('lms:read') save(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(quizAnswerSchema)) b: z.infer<typeof quizAnswerSchema>) { return this.svc.saveAnswers(ctx, id, b, false); }
  @Post('attempts/:id/submit') @Permissions('lms:read') submitAttempt(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(quizAnswerSchema)) b: z.infer<typeof quizAnswerSchema>) { return this.svc.saveAnswers(ctx, id, b, true); }
  @Get('attempts/:id') @Permissions('lms:read') resume(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.resumeAttempt(ctx, id); }
  @Get('attempts/:id/review') @Permissions('lms:read') review(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.review(ctx, id); }
  @Put('answers/:id/grade') @Permissions('lms:update') gradeAnswer(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ marks: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/) }))) b: { marks: string }) { return this.svc.gradeAnswer(ctx, id, b.marks); }

  @Post('courses/:id/threads') @Permissions('lms:read') thread(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ title: z.string().min(3).max(150), body: z.string().min(1).max(10000) }))) b: { title: string; body: string }) { return this.svc.thread(ctx, id, b); }
  @Get('threads/:id') @Permissions('lms:read') posts(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.posts(ctx, id); }
  @Post('threads/:id/posts') @Permissions('lms:read') reply(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ body: z.string().min(1).max(10000) }))) b: { body: string }) { return this.svc.reply(ctx, id, b.body); }
}

@Module({ controllers: [LmsController], providers: [LmsService] })
export class LmsModule {}
