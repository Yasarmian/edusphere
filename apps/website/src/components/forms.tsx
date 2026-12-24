'use client';
import { CheckCircle2, Search } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, CardContent, Field, Input, NativeSelect, StatusBadge, Textarea } from '@edusphere/ui';
import { useApiForm } from './client';

const val = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export function ContactForm({ labels }: { labels: Record<string, string> }) {
  const f = useApiForm('/api/v1/public/contact');
  if (f.data) return <p className="flex items-center gap-2 rounded-lg bg-success/10 p-4 text-success"><CheckCircle2 /> {labels.sent}</p>;
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); const d = new FormData(e.currentTarget); await f.submit({ name: val(d, 'name'), email: val(d, 'email') || null, phone: val(d, 'phone') || null, subject: val(d, 'subject'), message: val(d, 'message'), website: val(d, 'website') }); }}>
      <Field label={labels.name} required error={f.fieldErrors.name}><Input name="name" required minLength={2} autoComplete="name" /></Field>
      <Field label={labels.email} error={f.fieldErrors.email}><Input name="email" type="email" autoComplete="email" /></Field>
      <Field label={labels.phone}><Input name="phone" autoComplete="tel" /></Field>
      <Field label={labels.subject} required error={f.fieldErrors.subject}><Input name="subject" required minLength={3} /></Field>
      <Field label={labels.message} required error={f.fieldErrors.message} className="sm:col-span-2"><Textarea name="message" rows={5} required minLength={10} /></Field>
      <input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden />
      {f.error && <p className="text-sm text-destructive sm:col-span-2" role="alert">{f.error}</p>}
      <Button type="submit" loading={f.loading} className="sm:col-span-2 sm:w-40">{labels.submit}</Button>
    </form>
  );
}

export function NewsletterForm({ placeholder, button, done }: { placeholder: string; button: string; done: string }) {
  const f = useApiForm('/api/v1/public/newsletter');
  if (f.data) return <p className="text-sm text-white/90">{done}</p>;
  return (
    <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); await f.submit({ email: val(new FormData(e.currentTarget), 'email') }); }}>
      <Input name="email" type="email" required placeholder={placeholder} className="border-white/20 bg-white/10 text-white placeholder:text-white/60" aria-label={placeholder} />
      <Button type="submit" variant="accent" loading={f.loading}>{button}</Button>
      {f.error && <span className="sr-only" role="alert">{f.error}</span>}
    </form>
  );
}

interface Cycle { id: string; title: string; className: string | null; campusName: string | null; deadline: string; applicationFee: string; eligibility: { minAgeYears?: number; maxAgeYears?: number; minPreviousPercent?: number } | null }

export function AdmissionForm({ cycles }: { cycles: Cycle[] }) {
  const f = useApiForm('/api/v1/admissions/public/apply');
  const [cycleId, setCycleId] = useState(cycles[0]?.id ?? '');
  const cycle = cycles.find((c) => c.id === cycleId);
  const done = f.data as { applicationNo: string; trackingPin: string } | null;
  if (done) {
    return (
      <Card className="border-success/40"><CardContent className="space-y-4 p-8 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
        <h2 className="text-2xl font-bold">Application submitted</h2>
        <p className="text-muted-foreground">Save these details — the PIN is shown only once. You will need both to check your status.</p>
        <div className="mx-auto grid max-w-md grid-cols-2 gap-3 rounded-lg bg-muted p-4 text-start">
          <span className="text-sm text-muted-foreground">Application No.</span><span className="font-mono font-bold">{done.applicationNo}</span>
          <span className="text-sm text-muted-foreground">Tracking PIN</span><span className="font-mono text-xl font-bold tracking-widest">{done.trackingPin}</span>
        </div>
        <div className="flex justify-center gap-2"><Button onClick={() => window.print()} variant="outline">Print</Button><Button asChild><a href="/admissions/status">Check status</a></Button></div>
      </CardContent></Card>
    );
  }
  if (!cycles.length) return <p className="rounded-lg border p-6 text-center text-muted-foreground">Admissions are currently closed. Please check the announcements for upcoming admission dates.</p>;
  const e = f.fieldErrors;
  return (
    <form className="space-y-8" onSubmit={async (ev) => {
      ev.preventDefault();
      const d = new FormData(ev.currentTarget);
      await f.submit({
        cycleId, firstName: val(d, 'firstName'), lastName: val(d, 'lastName'), fatherName: val(d, 'fatherName'), motherName: val(d, 'motherName') || null, gender: val(d, 'gender'), dateOfBirth: val(d, 'dateOfBirth'),
        bForm: val(d, 'bForm') || null, religion: val(d, 'religion') || null, bloodGroup: val(d, 'bloodGroup') || null, email: val(d, 'email') || null, phone: val(d, 'phone'), address: val(d, 'address') || null,
        guardianName: val(d, 'guardianName'), guardianRelation: val(d, 'guardianRelation'), guardianPhone: val(d, 'guardianPhone'), guardianCnic: val(d, 'guardianCnic') || null, guardianEmail: val(d, 'guardianEmail') || null,
        guardianOccupation: val(d, 'guardianOccupation') || null, previousInstitution: val(d, 'previousInstitution') || null, previousPercentage: val(d, 'previousPercentage') || null,
        needsTransport: d.get('needsTransport') === 'on', needsHostel: d.get('needsHostel') === 'on', website: val(d, 'website'),
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }}>
      <fieldset className="space-y-4"><legend className="mb-2 text-lg font-semibold">1. Program</legend>
        <Field label="Apply for" required><NativeSelect value={cycleId} onChange={(x) => setCycleId(x.target.value)}>{cycles.map((c) => <option key={c.id} value={c.id}>{c.title}{c.campusName ? ` — ${c.campusName}` : ''}</option>)}</NativeSelect></Field>
        {cycle && <div className="flex flex-wrap gap-2 text-sm"><Badge variant="secondary">Deadline: {new Date(cycle.deadline).toLocaleDateString('en-PK')}</Badge><Badge variant="secondary">Application fee: Rs. {Number(cycle.applicationFee).toLocaleString()}</Badge>
          {cycle.eligibility?.minAgeYears != null && <Badge variant="outline">Age {cycle.eligibility.minAgeYears}–{cycle.eligibility.maxAgeYears ?? '…'} years</Badge>}
          {cycle.eligibility?.minPreviousPercent != null && <Badge variant="outline">Min. {cycle.eligibility.minPreviousPercent}% previous marks</Badge>}</div>}
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><legend className="mb-2 text-lg font-semibold sm:col-span-2 lg:col-span-3">2. Student information</legend>
        <Field label="First name" required error={e.firstName}><Input name="firstName" required /></Field>
        <Field label="Last name" required error={e.lastName}><Input name="lastName" required /></Field>
        <Field label="Father's name" required error={e.fatherName}><Input name="fatherName" required /></Field>
        <Field label="Mother's name"><Input name="motherName" /></Field>
        <Field label="Gender" required error={e.gender}><NativeSelect name="gender" required defaultValue=""><option value="" disabled>Select</option><option value="MALE">Male</option><option value="FEMALE">Female</option></NativeSelect></Field>
        <Field label="Date of birth" required error={e.dateOfBirth}><Input name="dateOfBirth" type="date" required /></Field>
        <Field label="B-Form / CNIC number" hint="13 digits, e.g. 35202-1234567-1" error={e.bForm}><Input name="bForm" inputMode="numeric" /></Field>
        <Field label="Religion"><Input name="religion" /></Field>
        <Field label="Blood group"><NativeSelect name="bloodGroup" defaultValue=""><option value="">—</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => <option key={b}>{b}</option>)}</NativeSelect></Field>
        <Field label="Mobile number" required hint="03XXXXXXXXX" error={e.phone}><Input name="phone" required inputMode="tel" /></Field>
        <Field label="Email"><Input name="email" type="email" /></Field>
        <Field label="Address" className="sm:col-span-2 lg:col-span-3"><Input name="address" /></Field>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><legend className="mb-2 text-lg font-semibold sm:col-span-2 lg:col-span-3">3. Parent / guardian</legend>
        <Field label="Guardian name" required error={e.guardianName}><Input name="guardianName" required /></Field>
        <Field label="Relation" required error={e.guardianRelation}><NativeSelect name="guardianRelation" defaultValue="Father"><option>Father</option><option>Mother</option><option>Brother</option><option>Uncle</option><option>Other</option></NativeSelect></Field>
        <Field label="Guardian mobile" required error={e.guardianPhone}><Input name="guardianPhone" required inputMode="tel" /></Field>
        <Field label="Guardian CNIC" error={e.guardianCnic}><Input name="guardianCnic" inputMode="numeric" /></Field>
        <Field label="Guardian email" error={e.guardianEmail}><Input name="guardianEmail" type="email" /></Field>
        <Field label="Occupation"><Input name="guardianOccupation" /></Field>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2"><legend className="mb-2 text-lg font-semibold sm:col-span-2">4. Previous education & services</legend>
        <Field label="Previous institution"><Input name="previousInstitution" /></Field>
        <Field label="Previous result (%)" error={e.previousPercentage}><Input name="previousPercentage" inputMode="decimal" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="needsTransport" className="h-4 w-4" /> Transport required</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="needsHostel" className="h-4 w-4" /> Hostel required</label>
      </fieldset>
      <input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden />
      {f.error && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" role="alert">{f.error}</p>}
      <p className="text-xs text-muted-foreground">By submitting you confirm the information is correct. Your data is used only for admission processing (see our Privacy Policy).</p>
      <Button type="submit" size="lg" loading={f.loading}>Submit application</Button>
    </form>
  );
}

export function AdmissionStatusForm() {
  const f = useApiForm('/api/v1/admissions/public/status');
  const r = f.data as { applicationNo: string; applicant: string; cycle: string; status: string; test: { date: string; venue: string } | null; interview: string | null; merit: { rank: number; category: string } | null } | null;
  return (
    <div className="space-y-6">
      <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={async (e) => { e.preventDefault(); const d = new FormData(e.currentTarget); await f.submit({ applicationNo: val(d, 'applicationNo'), pin: val(d, 'pin') }); }}>
        <Field label="Application number" required><Input name="applicationNo" required placeholder="APP-2026-00001" /></Field>
        <Field label="6-digit PIN" required><Input name="pin" required inputMode="numeric" pattern="\d{6}" maxLength={6} /></Field>
        <Button type="submit" loading={f.loading}><Search /> Check</Button>
      </form>
      {f.error && <p className="text-sm text-destructive" role="alert">{f.error}</p>}
      {r && (
        <Card><CardContent className="grid gap-3 p-6 sm:grid-cols-2">
          <div><p className="text-xs text-muted-foreground">Applicant</p><p className="font-semibold">{r.applicant}</p></div>
          <div><p className="text-xs text-muted-foreground">Applied for</p><p className="font-semibold">{r.cycle}</p></div>
          <div><p className="text-xs text-muted-foreground">Status</p><StatusBadge status={r.status} /></div>
          {r.merit && <div><p className="text-xs text-muted-foreground">Merit</p><p className="font-semibold">Rank {r.merit.rank} ({r.merit.category.toLowerCase()})</p></div>}
          {r.test && <div className="sm:col-span-2"><p className="text-xs text-muted-foreground">Admission test</p><p className="font-semibold">{new Date(r.test.date).toLocaleString('en-PK')} — {r.test.venue}</p></div>}
          {r.interview && <div className="sm:col-span-2"><p className="text-xs text-muted-foreground">Interview</p><p className="font-semibold">{new Date(r.interview).toLocaleString('en-PK')}</p></div>}
        </CardContent></Card>
      )}
    </div>
  );
}

export function ResultLookup() {
  const f = useApiForm('/api/v1/public/results/lookup');
  const r = f.data as { student: string; registrationNo: string; results: Array<{ exam: string; totalMarks: string; obtainedMarks: string; percentage: string; grade: string; gpa: string | null; status: string; position: number | null; verificationCode: string; items: Array<{ subjectName: string; totalMarks: string; obtainedMarks: string; grade: string; isPass: boolean; isAbsent: boolean }> }> } | null;
  return (
    <div className="space-y-6">
      <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={async (e) => { e.preventDefault(); const d = new FormData(e.currentTarget); await f.submit({ registrationNo: val(d, 'registrationNo'), dateOfBirth: val(d, 'dateOfBirth') }); }}>
        <Field label="Registration number" required><Input name="registrationNo" required placeholder="SCH-2026-0001" /></Field>
        <Field label="Date of birth" required><Input name="dateOfBirth" type="date" required /></Field>
        <Button type="submit" loading={f.loading}><Search /> View result</Button>
      </form>
      {f.error && <p className="text-sm text-destructive" role="alert">{f.error}</p>}
      {r && r.results.map((res) => (
        <Card key={res.verificationCode}><CardContent className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-lg font-bold">{res.exam}</p><p className="text-sm text-muted-foreground">{r.student} · {r.registrationNo}</p></div><StatusBadge status={res.status} /></div>
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-start text-muted-foreground"><th className="py-2 text-start">Subject</th><th className="text-end">Total</th><th className="text-end">Obtained</th><th className="text-end">Grade</th></tr></thead>
            <tbody>{res.items.map((it) => <tr key={it.subjectName} className="border-b last:border-0"><td className="py-2">{it.subjectName}</td><td className="text-end">{Number(it.totalMarks)}</td><td className="text-end">{it.isAbsent ? 'Absent' : Number(it.obtainedMarks)}</td><td className={`text-end font-semibold ${it.isPass ? '' : 'text-destructive'}`}>{it.grade}</td></tr>)}</tbody></table></div>
          <div className="flex flex-wrap gap-4 text-sm"><span><b>{Number(res.obtainedMarks)}</b> / {Number(res.totalMarks)}</span><span><b>{Number(res.percentage).toFixed(2)}%</b></span><span>Grade <b>{res.grade}</b></span>{res.gpa && <span>GPA <b>{Number(res.gpa).toFixed(2)}</b></span>}{res.position && <span>Position <b>{res.position}</b></span>}</div>
          <p className="text-xs text-muted-foreground">Verification code: {res.verificationCode}. Official result cards are available on the student/parent portal.</p>
        </CardContent></Card>
      ))}
    </div>
  );
}
