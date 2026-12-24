// Timetable generation as a constraint-satisfaction problem.
//
// Variables : individual lessons (section, subject, n-th weekly period)
// Domain    : (day, period, room)
// Hard constraints:
//   C1 a section attends one lesson per slot
//   C2 a teacher teaches one lesson per slot (across ALL sections, incl. fixed/external busy slots)
//   C3 a room hosts one lesson per slot (incl. fixed/external busy slots)
//   C4 teacher availability (unavailable slots are excluded)
//   C5 teacher weekly workload limit
//   C6 lab lessons need a lab room; every room must fit the section size
//   C7 a subject appears at most `maxPerDay` times per day for a section
//   C8 break periods / holidays are not part of the slot grid
// Search: pre-checks for provable infeasibility, then backtracking with
// most-constrained-first ordering, forward feasibility counting and randomized
// restarts. If no solution is found the solver NEVER returns a partial
// timetable as valid - it returns diagnostics explaining the conflicts.

export type Day = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';

export interface TTRoom {
  id: string;
  capacity: number;
  isLab: boolean;
}

export interface TTRequirement {
  sectionId: string;
  subjectId: string;
  teacherId: string;
  periodsPerWeek: number;
  requiresLab: boolean;
  maxPerDay?: number;
}

export interface TTSection {
  id: string;
  size: number;
  homeRoomId?: string | null;
}

export interface TTTeacher {
  id: string;
  maxWeeklyPeriods: number;
  unavailable?: Array<{ day: Day; period: number }>;
}

export interface TTInput {
  days: Day[];
  /** teaching periods per day, e.g. {MON:[1,2,3,5,6], FRI:[1,2,3]} (breaks excluded) */
  periods: Partial<Record<Day, number[]>>;
  sections: TTSection[];
  teachers: TTTeacher[];
  rooms: TTRoom[];
  requirements: TTRequirement[];
  /** slots already occupied by other (published) timetables */
  busy?: Array<{ day: Day; period: number; teacherId?: string; roomId?: string }>;
  maxSteps?: number;
  restarts?: number;
  seed?: number;
}

export interface TTAssignment {
  sectionId: string;
  subjectId: string;
  teacherId: string;
  roomId: string;
  day: Day;
  period: number;
}

export interface TTConflict {
  code:
    | 'SECTION_OVERLOADED'
    | 'TEACHER_OVERLOADED'
    | 'TEACHER_INSUFFICIENT_AVAILABILITY'
    | 'NO_LAB_ROOM'
    | 'NO_ROOM_FOR_SECTION_SIZE'
    | 'LAB_CAPACITY_EXCEEDED'
    | 'DAILY_LIMIT_TOO_LOW'
    | 'UNKNOWN_TEACHER'
    | 'UNKNOWN_SECTION'
    | 'SEARCH_EXHAUSTED';
  message: string;
  sectionId?: string;
  subjectId?: string;
  teacherId?: string;
}

export interface TTResult {
  ok: boolean;
  assignments: TTAssignment[];
  conflicts: TTConflict[];
  stats: { lessons: number; steps: number; restarts: number };
}

interface Lesson {
  idx: number;
  req: TTRequirement;
  section: TTSection;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function generateTimetable(input: TTInput): TTResult {
  const conflicts = precheck(input);
  const lessonsCount = input.requirements.reduce((a, r) => a + r.periodsPerWeek, 0);
  if (conflicts.length) return { ok: false, assignments: [], conflicts, stats: { lessons: lessonsCount, steps: 0, restarts: 0 } };

  const slots: Array<{ day: Day; period: number }> = [];
  for (const d of input.days) for (const p of input.periods[d] ?? []) slots.push({ day: d, period: p });
  const slotKey = (d: Day, p: number) => `${d}:${p}`;

  const sectionById = new Map(input.sections.map((s) => [s.id, s]));
  const teacherById = new Map(input.teachers.map((t) => [t.id, t]));
  const unavailable = new Set<string>();
  for (const t of input.teachers) for (const u of t.unavailable ?? []) unavailable.add(`${t.id}|${slotKey(u.day, u.period)}`);

  const lessons: Lesson[] = [];
  for (const req of input.requirements) {
    for (let i = 0; i < req.periodsPerWeek; i++) lessons.push({ idx: lessons.length, req, section: sectionById.get(req.sectionId)! });
  }

  const maxSteps = input.maxSteps ?? 200_000;
  const restarts = input.restarts ?? 8;
  const failCount = new Map<string, number>();
  let totalSteps = 0;

  for (let attempt = 0; attempt <= restarts; attempt++) {
    const rand = rng((input.seed ?? 12345) + attempt * 7919);
    const teacherBusy = new Set<string>();
    const roomBusy = new Set<string>();
    const sectionBusy = new Set<string>();
    const subjectDay = new Map<string, number>();
    const teacherLoad = new Map<string, number>();
    for (const b of input.busy ?? []) {
      if (b.teacherId) teacherBusy.add(`${b.teacherId}|${slotKey(b.day, b.period)}`);
      if (b.roomId) roomBusy.add(`${b.roomId}|${slotKey(b.day, b.period)}`);
    }

    // Most constrained first: labs, then teachers with the least slack, then bigger subjects.
    const teacherDemand = new Map<string, number>();
    for (const r of input.requirements) teacherDemand.set(r.teacherId, (teacherDemand.get(r.teacherId) ?? 0) + r.periodsPerWeek);
    const order = [...lessons].sort((a, b) => {
      const la = a.req.requiresLab ? 0 : 1;
      const lb = b.req.requiresLab ? 0 : 1;
      if (la !== lb) return la - lb;
      const ta = (teacherDemand.get(a.req.teacherId) ?? 0) / Math.max(1, teacherById.get(a.req.teacherId)!.maxWeeklyPeriods);
      const tb = (teacherDemand.get(b.req.teacherId) ?? 0) / Math.max(1, teacherById.get(b.req.teacherId)!.maxWeeklyPeriods);
      if (ta !== tb) return tb - ta;
      if (a.req.periodsPerWeek !== b.req.periodsPerWeek) return b.req.periodsPerWeek - a.req.periodsPerWeek;
      return rand() - 0.5;
    });

    const assignment: Array<TTAssignment | undefined> = new Array(lessons.length);
    let steps = 0;

    const candidates = (l: Lesson): Array<{ day: Day; period: number; roomId: string }> => {
      const out: Array<{ day: Day; period: number; roomId: string }> = [];
      const r = l.req;
      const maxPerDay = r.maxPerDay ?? Math.max(1, Math.ceil(r.periodsPerWeek / input.days.length));
      const load = teacherLoad.get(r.teacherId) ?? 0;
      if (load >= teacherById.get(r.teacherId)!.maxWeeklyPeriods) return out;
      for (const s of slots) {
        const k = slotKey(s.day, s.period);
        if (sectionBusy.has(`${l.section.id}|${k}`)) continue;
        if (teacherBusy.has(`${r.teacherId}|${k}`)) continue;
        if (unavailable.has(`${r.teacherId}|${k}`)) continue;
        if ((subjectDay.get(`${l.section.id}|${r.subjectId}|${s.day}`) ?? 0) >= maxPerDay) continue;
        const room = pickRoom(l, k);
        if (room) out.push({ day: s.day, period: s.period, roomId: room });
      }
      return out;
    };

    const pickRoom = (l: Lesson, k: string): string | null => {
      if (!l.req.requiresLab && l.section.homeRoomId && !roomBusy.has(`${l.section.homeRoomId}|${k}`)) return l.section.homeRoomId;
      for (const room of input.rooms) {
        if (room.isLab !== l.req.requiresLab) continue;
        if (room.capacity < l.section.size) continue;
        if (!l.req.requiresLab && room.id !== l.section.homeRoomId && isSomeonesHomeRoom(room.id)) continue;
        if (!roomBusy.has(`${room.id}|${k}`)) return room.id;
      }
      return null;
    };
    const homeRooms = new Set(input.sections.map((s) => s.homeRoomId).filter(Boolean) as string[]);
    const isSomeonesHomeRoom = (id: string) => homeRooms.has(id);

    const place = (l: Lesson, c: { day: Day; period: number; roomId: string }) => {
      const k = slotKey(c.day, c.period);
      sectionBusy.add(`${l.section.id}|${k}`);
      teacherBusy.add(`${l.req.teacherId}|${k}`);
      roomBusy.add(`${c.roomId}|${k}`);
      const sd = `${l.section.id}|${l.req.subjectId}|${c.day}`;
      subjectDay.set(sd, (subjectDay.get(sd) ?? 0) + 1);
      teacherLoad.set(l.req.teacherId, (teacherLoad.get(l.req.teacherId) ?? 0) + 1);
      assignment[l.idx] = { sectionId: l.section.id, subjectId: l.req.subjectId, teacherId: l.req.teacherId, roomId: c.roomId, day: c.day, period: c.period };
    };
    const unplace = (l: Lesson) => {
      const a = assignment[l.idx]!;
      const k = slotKey(a.day, a.period);
      sectionBusy.delete(`${l.section.id}|${k}`);
      teacherBusy.delete(`${l.req.teacherId}|${k}`);
      roomBusy.delete(`${a.roomId}|${k}`);
      const sd = `${l.section.id}|${l.req.subjectId}|${a.day}`;
      subjectDay.set(sd, (subjectDay.get(sd) ?? 1) - 1);
      teacherLoad.set(l.req.teacherId, (teacherLoad.get(l.req.teacherId) ?? 1) - 1);
      assignment[l.idx] = undefined;
    };

    // iterative backtracking (avoids deep recursion for large schools)
    const stack: Array<{ lesson: Lesson; options: Array<{ day: Day; period: number; roomId: string }>; next: number }> = [];
    let pos = 0;
    let exhausted = false;
    while (pos < order.length) {
      if (++steps > maxSteps) { exhausted = true; break; }
      let frame = stack[pos];
      if (!frame) {
        const lesson = order[pos];
        const options = candidates(lesson);
        // spread lessons: prefer days where the subject is not yet scheduled, then random tie-break
        options.sort((a, b) => {
          const da = subjectDay.get(`${lesson.section.id}|${lesson.req.subjectId}|${a.day}`) ?? 0;
          const db = subjectDay.get(`${lesson.section.id}|${lesson.req.subjectId}|${b.day}`) ?? 0;
          return da - db || rand() - 0.5;
        });
        frame = { lesson, options, next: 0 };
        stack[pos] = frame;
      } else {
        unplace(frame.lesson);
      }
      if (frame.next < frame.options.length) {
        place(frame.lesson, frame.options[frame.next++]);
        pos++;
      } else {
        const key = `${frame.lesson.req.sectionId}|${frame.lesson.req.subjectId}|${frame.lesson.req.teacherId}`;
        failCount.set(key, (failCount.get(key) ?? 0) + 1);
        stack[pos] = undefined as never;
        stack.length = pos;
        pos--;
        if (pos < 0) { exhausted = true; break; }
      }
    }
    totalSteps += steps;
    if (!exhausted && pos === order.length) {
      return {
        ok: true,
        assignments: assignment.filter(Boolean) as TTAssignment[],
        conflicts: [],
        stats: { lessons: lessons.length, steps: totalSteps, restarts: attempt },
      };
    }
  }

  const worst = [...failCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return {
    ok: false,
    assignments: [],
    conflicts: worst.length
      ? worst.map(([k, n]) => {
          const [sectionId, subjectId, teacherId] = k.split('|');
          return {
            code: 'SEARCH_EXHAUSTED' as const,
            message: `Could not place all periods of this subject (failed ${n} times). The teacher's other sections, room availability and the per-day subject limit leave no free slot. Consider freeing teacher availability, adding rooms, reducing weekly periods or assigning another teacher.`,
            sectionId, subjectId, teacherId,
          };
        })
      : [{ code: 'SEARCH_EXHAUSTED', message: 'No valid timetable found within the search limit.' }],
    stats: { lessons: lessons.length, steps: totalSteps, restarts },
  };
}

export function precheck(input: TTInput): TTConflict[] {
  const conflicts: TTConflict[] = [];
  const slotsPerWeek = input.days.reduce((a, d) => a + (input.periods[d]?.length ?? 0), 0);
  const sectionIds = new Set(input.sections.map((s) => s.id));
  const teachers = new Map(input.teachers.map((t) => [t.id, t]));
  const busyByTeacher = new Map<string, number>();
  for (const b of input.busy ?? []) if (b.teacherId) busyByTeacher.set(b.teacherId, (busyByTeacher.get(b.teacherId) ?? 0) + 1);

  const perSection = new Map<string, number>();
  const perTeacher = new Map<string, number>();
  let labDemand = 0;
  for (const r of input.requirements) {
    if (!sectionIds.has(r.sectionId)) conflicts.push({ code: 'UNKNOWN_SECTION', message: 'Requirement references an unknown section', sectionId: r.sectionId });
    if (!teachers.has(r.teacherId)) conflicts.push({ code: 'UNKNOWN_TEACHER', message: 'Requirement has no valid teacher assigned', teacherId: r.teacherId, subjectId: r.subjectId, sectionId: r.sectionId });
    perSection.set(r.sectionId, (perSection.get(r.sectionId) ?? 0) + r.periodsPerWeek);
    perTeacher.set(r.teacherId, (perTeacher.get(r.teacherId) ?? 0) + r.periodsPerWeek);
    if (r.requiresLab) labDemand += r.periodsPerWeek;
    const maxPerDay = r.maxPerDay ?? Math.max(1, Math.ceil(r.periodsPerWeek / Math.max(1, input.days.length)));
    if (maxPerDay * input.days.length < r.periodsPerWeek) {
      conflicts.push({ code: 'DAILY_LIMIT_TOO_LOW', message: `${r.periodsPerWeek} weekly periods cannot fit with at most ${maxPerDay} per day`, sectionId: r.sectionId, subjectId: r.subjectId });
    }
  }
  for (const [sid, n] of perSection) {
    if (n > slotsPerWeek) conflicts.push({ code: 'SECTION_OVERLOADED', message: `Section needs ${n} periods but only ${slotsPerWeek} teaching slots exist per week`, sectionId: sid });
  }
  for (const [tid, n] of perTeacher) {
    const t = teachers.get(tid);
    if (!t) continue;
    if (n > t.maxWeeklyPeriods) conflicts.push({ code: 'TEACHER_OVERLOADED', message: `Teacher needs ${n} periods but the workload limit is ${t.maxWeeklyPeriods}`, teacherId: tid });
    const free = slotsPerWeek - (t.unavailable?.length ?? 0) - (busyByTeacher.get(tid) ?? 0);
    if (n > free) conflicts.push({ code: 'TEACHER_INSUFFICIENT_AVAILABILITY', message: `Teacher needs ${n} periods but is available for only ${free}`, teacherId: tid });
  }
  const labs = input.rooms.filter((r) => r.isLab);
  for (const r of input.requirements.filter((x) => x.requiresLab)) {
    const size = input.sections.find((s) => s.id === r.sectionId)?.size ?? 0;
    if (!labs.some((l) => l.capacity >= size)) conflicts.push({ code: 'NO_LAB_ROOM', message: `No laboratory can seat ${size} students`, sectionId: r.sectionId, subjectId: r.subjectId });
  }
  if (labDemand > labs.length * slotsPerWeek) conflicts.push({ code: 'LAB_CAPACITY_EXCEEDED', message: `Lab periods required (${labDemand}) exceed lab slots available (${labs.length * slotsPerWeek})` });
  for (const s of input.sections) {
    const fits = s.homeRoomId || input.rooms.some((r) => !r.isLab && r.capacity >= s.size);
    if (!fits && input.requirements.some((r) => r.sectionId === s.id && !r.requiresLab)) {
      conflicts.push({ code: 'NO_ROOM_FOR_SECTION_SIZE', message: `No classroom can seat ${s.size} students`, sectionId: s.id });
    }
  }
  return conflicts;
}

/** Validates a (manually edited) set of assignments against hard constraints. */
export function findClashes(assignments: TTAssignment[]): string[] {
  const seen = new Map<string, TTAssignment>();
  const errors: string[] = [];
  for (const a of assignments) {
    for (const [kind, id] of [['section', a.sectionId], ['teacher', a.teacherId], ['room', a.roomId]] as const) {
      if (!id) continue;
      const key = `${kind}|${id}|${a.day}|${a.period}`;
      if (seen.has(key)) errors.push(`${kind} ${id} is double-booked on ${a.day} period ${a.period}`);
      else seen.set(key, a);
    }
  }
  return errors;
}
