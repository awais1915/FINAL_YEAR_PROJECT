import { useState, type FormEvent } from 'react'
import { CalendarDays, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, areaCls, selectCls } from '@/components/common'
import { Announcements } from '@/pages/Announcements'
import { api, downloadFile } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fmtDate, fmtDateTime, label, localToIso } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import { useStudents } from '@/lib/useStudents'

interface Meeting {
  id: number; student_id: number; student_name?: string; title: string; kind: string; agenda: string | null; scheduled_at: string
  duration_min: number; provider: string; link: string | null; link_missing: boolean; status: string; minutes: string | null; attendance: string | null
  action_items?: { id: number; text: string; due_date: string | null; done: boolean }[]
}

export function Meetings() {
  const { user } = useAuth()
  const [when, setWhen] = useState('upcoming')
  const list = useApi<{ items: Meeting[] }>(`/api/meetings?when=${when}`)
  const flash = useFlash()
  const staff = user?.role !== 'student'
  const compliance = useApi<{ interval_days: number; attention: { student_id: number; name: string; reg_no: string; last_meeting: string | null; status: string }[] }>(user?.role === 'coordinator' ? '/api/coordinator/meeting-compliance' : null)

  return (
    <div className="space-y-6">
      <PageHeader icon={<CalendarDays className="text-primary dark:text-blue-400" size={24} />} title="Meetings" hint="Meetings use a Microsoft Teams (or other approved) link pasted by the organiser. Times are shown in your local time zone." />
      <Flash flash={flash} />
      {staff && <ScheduleForm flash={flash} onDone={list.reload} />}
      {user?.role === 'coordinator' && compliance.data && (
        <Card className="p-4 text-sm"><h3 className="mb-2 font-semibold">Students needing a meeting (more than {compliance.data.interval_days} days, or none yet)</h3>
          {compliance.data.attention.length === 0 ? <p className="text-slate-500">All students with a verified placement are within the interval.</p> :
            <ul className="space-y-1">{compliance.data.attention.map((a) => <li key={a.student_id} className="flex items-center justify-between"><span>{a.name} ({a.reg_no}) · last: {fmtDate(a.last_meeting)}</span><Pill value={a.status} /></li>)}</ul>}
        </Card>
      )}
      <div className="flex gap-2">
        {['upcoming', 'past', 'all'].map((w) => <Button key={w} size="sm" variant={when === w ? 'default' : 'outline'} onClick={() => setWhen(w)}>{label(w)}</Button>)}
      </div>
      {list.loading && <LoadingRows />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {list.data?.items.length === 0 && <EmptyState title="No meetings" hint="Scheduled meetings will appear here." />}
      <div className="space-y-3">{list.data?.items.map((m) => <MeetingCard key={m.id} m={m} staff={staff} flash={flash} onChanged={list.reload} />)}</div>
      {user?.role !== 'supervisor' && <Announcements />}
    </div>
  )
}

function ScheduleForm({ flash, onDone }: { flash: FlashState; onDone: () => void }) {
  const { user } = useAuth()
  const { students } = useStudents(user!.role)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const g = (k: string) => String(f.get(k) ?? '').trim()
    setBusy(true)
    try {
      await api('/api/meetings', { method: 'POST', body: JSON.stringify({ student_id: Number(g('student_id')), title: g('title'), kind: g('kind'), agenda: g('agenda') || null,
        scheduled_at: localToIso(g('scheduled_at')), duration_min: Number(g('duration_min')), provider: g('provider'), link: g('link') || null }) })
      flash.ok('Meeting scheduled. The student has been notified.')
      setOpen(false)
      onDone()
    } catch (er) { flash.fail(er) } finally { setBusy(false) }
  }
  if (!open) return <div><Button onClick={() => setOpen(true)}>Schedule a meeting</Button></div>
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
        <label>Student *<select name="student_id" required className={`${selectCls} mt-1 w-full`}><option value="">Select…</option>{students.map((s) => <option key={s.student_id} value={s.student_id}>{s.name} ({s.reg_no})</option>)}</select></label>
        <label>Title *<Input name="title" required minLength={3} className="mt-1" /></label>
        <label>Type<select name="kind" className={`${selectCls} mt-1 w-full`}><option value="introductory">Introductory</option><option value="followup">Follow-up</option><option value="visit">Site visit</option></select></label>
        <label>Date and time *<Input name="scheduled_at" type="datetime-local" required className="mt-1" /></label>
        <label>Duration (minutes)<Input name="duration_min" type="number" min={10} max={240} defaultValue={30} className="mt-1" /></label>
        <label>Provider<select name="provider" className={`${selectCls} mt-1 w-full`}><option value="teams">Microsoft Teams</option><option value="other">Other approved link</option></select></label>
        <label className="sm:col-span-2">Meeting link (paste the Teams link)<Input name="link" type="url" placeholder="https://teams.microsoft.com/l/meetup-join/..." className="mt-1" /></label>
        <label className="sm:col-span-2">Agenda<textarea name="agenda" rows={2} maxLength={3000} className={areaCls} /></label>
        <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Schedule'}</Button><Button type="button" variant="outline" onClick={() => setOpen(false)}>Close</Button></div>
      </form>
    </Card>
  )
}

function MeetingCard({ m, staff, flash, onChanged }: { m: Meeting; staff: boolean; flash: FlashState; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const detail = useApi<Meeting>(open ? `/api/meetings/${m.id}` : null)
  const [minutes, setMinutes] = useState('')
  const [items, setItems] = useState('')
  const [attendance, setAttendance] = useState('present')

  const act = async (fn: () => Promise<unknown>, okMsg: string) => { try { await fn(); flash.ok(okMsg); onChanged(); detail.reload() } catch (e) { flash.fail(e) } }
  const d = detail.data ?? m

  return (
    <Card className="space-y-2 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="font-semibold">{m.title}</p><p className="text-xs text-slate-500">{fmtDateTime(m.scheduled_at)} · {m.duration_min} min · {label(m.kind)}{m.student_name ? ` · ${m.student_name}` : ''}</p></div>
        <Pill value={m.status} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {m.status === 'scheduled' && (m.link
          ? <a href={m.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-white">{m.provider === 'teams' ? 'Join Teams meeting' : 'Join meeting'} <ExternalLink size={12} /></a>
          : <span className="text-xs text-amber-700 dark:text-amber-300">No meeting link has been added yet.</span>)}
        <Button size="sm" variant="outline" onClick={() => downloadFile(`/api/meetings/${m.id}/ics`, `meeting-${m.id}.ics`).catch(flash.fail)}>Add to calendar</Button>
        <Button size="sm" variant="outline" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide details' : 'Details'}</Button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          {detail.loading && <LoadingRows rows={1} />}
          {d.agenda && <p><strong>Agenda:</strong> {d.agenda}</p>}
          {d.minutes && <p className="whitespace-pre-line"><strong>Minutes:</strong> {d.minutes}</p>}
          {d.attendance && <p><strong>Attendance:</strong> {d.attendance}</p>}
          {d.action_items && d.action_items.length > 0 && (
            <ul className="space-y-1">{d.action_items.map((a) => (
              <li key={a.id}><label className="flex items-center gap-2"><input type="checkbox" checked={a.done} onChange={() => act(() => api(`/api/meetings/${m.id}/actions/${a.id}/toggle`, { method: 'POST' }), 'Action item updated.')} />{a.text}</label></li>))}</ul>)}
          {staff && m.status === 'scheduled' && (
            <div className="space-y-2">
              <label className="block">Meeting minutes<textarea className={areaCls} rows={3} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
              <label className="block">Action items (one per line)<textarea className={areaCls} rows={2} value={items} onChange={(e) => setItems(e.target.value)} /></label>
              <label className="block">Student attendance<select className={`${selectCls} ml-2`} value={attendance} onChange={(e) => setAttendance(e.target.value)}><option value="present">Present</option><option value="absent">Absent</option></select></label>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => act(() => api(`/api/meetings/${m.id}/complete`, { method: 'POST', body: JSON.stringify({ minutes: minutes || null, attendance, action_items: items.split('\n').map((x) => x.trim()).filter(Boolean) }) }), 'Meeting marked completed.')}>Mark completed</Button>
                <Button size="sm" variant="outline" onClick={() => { if (window.confirm('Cancel this meeting? The student will be notified.')) void act(() => api(`/api/meetings/${m.id}/cancel`, { method: 'POST' }), 'Meeting cancelled.') }}>Cancel meeting</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
