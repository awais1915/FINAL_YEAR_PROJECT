import { useState, type FormEvent } from 'react'
import { Eye, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StudentAvatar } from '@/components/Avatar'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, areaCls } from '@/components/common'
import { api } from '@/lib/api'
import { useFlash } from '@/lib/useFlash'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useStudents } from '@/lib/useStudents'
import { StudentDossierModal } from '@/pages/SupervisorProgress'

interface Progress {
  student: { id: number; name: string; reg_no: string; semester: number | null }
  placement_state: string; meeting_status: string
  site_supervisor: { name: string | null; email: string | null; phone: string | null; visit_notes: string | null } | null
  logs: { id: number; week_no: number; summary: string; hours: number | null; status: string; feedback: string | null }[]
  reports: { id: number; cycle_no: number; content: string; status: string; feedback: string | null }[]
}

export function StudentDetail({ id }: { id: number }) {
  const { data, error, loading, reload } = useApi<Progress>(`/api/students/${id}/progress`)
  const flash = useFlash()
  if (loading) return <LoadingRows rows={1} />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  return (
    <Card className="space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2"><strong>{data.student.name}</strong><span className="text-slate-500">{data.student.reg_no}</span><Pill value={data.placement_state} /><span className="text-xs">Meetings:</span><Pill value={data.meeting_status} /></div>
      {(data.placement_state === 'placed' || data.placement_state === 'approved') && <SiteSupervisorForm id={id} current={data.site_supervisor} flash={flash} onSaved={reload} />}
      <Flash flash={flash} />
      <h4 className="font-semibold">Weekly logs</h4>
      {data.logs.length === 0 ? <p className="text-slate-500">No logs yet.</p> : data.logs.map((l) => <p key={l.id}><strong>Week {l.week_no}</strong> <Pill value={l.status} /> {l.hours ?? 0} h — {l.summary}</p>)}
      <h4 className="font-semibold">Progress reports</h4>
      {data.reports.length === 0 ? <p className="text-slate-500">No reports yet.</p> : data.reports.map((r) => <p key={r.id}><strong>Report {r.cycle_no}</strong> <Pill value={r.status} /> — {r.content}</p>)}
    </Card>
  )
}

export function SupervisorStudents() {
  const { students, error, loading, reload } = useStudents('supervisor')
  const [open, setOpen] = useState<number | null>(null)
  const [dossierId, setDossierId] = useState<number | null>(null)
  const flash = useFlash()
  return (
    <div className="space-y-6">
      <PageHeader icon={<Users className="text-primary dark:text-blue-400" size={24} />} title="Assigned Students" hint="You can see only students assigned to you." />
      <Flash flash={flash} />
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!loading && !error && students.length === 0 && <EmptyState title="No students assigned yet" hint="The Internship Coordinator assigns students to supervisors." />}
      <div className="space-y-3">{students.map((s) => (
        <div key={s.student_id} className="space-y-2">
          <Card className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
            <div className="flex items-center gap-3"><StudentAvatar studentId={s.student_id} name={s.name} size={40} /><div><p className="font-semibold">{s.name}</p><p className="text-xs text-slate-500">{s.reg_no} · semester {s.semester ?? '—'} · stage: {label(s.stage)}</p></div></div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setDossierId(s.student_id)} className="gap-1"><Eye size={14} /> View Status &amp; CV</Button>
              <Button size="sm" variant="outline" onClick={() => setOpen(open === s.student_id ? null : s.student_id)} aria-expanded={open === s.student_id}>{open === s.student_id ? 'Hide progress' : 'View progress'}</Button>
            </div>
          </Card>
          {open === s.student_id && <StudentDetail id={s.student_id} />}
        </div>))}</div>
      <StudentDossierModal studentId={dossierId} flash={flash} onClose={() => setDossierId(null)} />
    </div>
  )
}

function SiteSupervisorForm({ id, current, flash, onSaved }: { id: number; current: Progress['site_supervisor']; flash: ReturnType<typeof useFlash>; onSaved: () => void }) {
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const g = (k: string) => String(f.get(k) ?? '').trim() || null
    try { await api(`/api/students/${id}/site-supervisor`, { method: 'PUT', body: JSON.stringify({ name: g('name'), email: g('email'), phone: g('phone'), visit_notes: g('visit_notes') }) }); flash.ok('On-site supervisor details saved.'); onSaved() } catch (er) { flash.fail(er) }
  }
  return (
    <form onSubmit={submit} className="space-y-2 rounded-md border border-slate-200 p-3 dark:border-slate-800">
      <h4 className="font-semibold">On-site supervisor and visit notes</h4>
      <div className="grid gap-2 sm:grid-cols-3"><Input name="name" required minLength={2} placeholder="Name" aria-label="Site supervisor name" defaultValue={current?.name ?? ''} /><Input name="email" type="email" placeholder="Email" aria-label="Site supervisor email" defaultValue={current?.email ?? ''} /><Input name="phone" placeholder="Phone" aria-label="Site supervisor phone" defaultValue={current?.phone ?? ''} /></div>
      <textarea name="visit_notes" rows={2} maxLength={3000} className={areaCls} placeholder="Visit details / notes" aria-label="Visit notes" defaultValue={current?.visit_notes ?? ''} />
      <Button size="sm" type="submit">Save</Button>
    </form>
  )
}
