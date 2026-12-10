import { CalendarDays, Video } from 'lucide-react'
import { nowLocalInput } from '@/lib/formValidation'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ConfirmDialog, Modal } from '@/components/Dialog'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, areaCls, selectCls } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { api, downloadFile } from '@/lib/api'
import { AttendanceButton } from '@/components/AttendanceButton'
import { useAuth } from '@/lib/auth'
import { fmtDateTime } from '@/lib/format'
import { MEETING_KIND, fmtDuration, isOver, type MeetingItem } from '@/lib/meetings'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import { useStudents } from '@/lib/useStudents'
import { hasFlag, initialParam } from '@/lib/query'

const toggleCls = 'flex items-center gap-2 text-sm'

/** Meetings for Supervisors (host) and Students (invited). The Coordinator has no student-meeting module. */
export function Meetings() {
  const { user } = useAuth()
  const isSupervisor = user?.role === 'supervisor'
  const [tab, setTab] = useState<'upcoming' | 'past'>(() => initialParam('tab', 'upcoming', ['upcoming', 'past'] as const))
  const list = useApi<{ items: MeetingItem[] }>(`/api/meetings?when=${tab}`)
  const flash = useFlash()
  const [scheduling, setScheduling] = useState(() => isSupervisor && hasFlag('schedule'))

  useEffect(() => {                                    // keep "Live" badges current without a page reload
    if (tab !== 'upcoming') return
    const t = setInterval(list.reload, 15000)
    return () => clearInterval(t)
  }, [tab, list.reload])

  const items = list.data?.items ?? []
  return (
    <div className="space-y-6">
      <PageHeader icon={<CalendarDays className="text-primary dark:text-blue-400" size={24} />} title="Meetings"
        hint={isSupervisor ? 'Host video meetings with your assigned students. Meetings run inside this system.' : 'Meetings organised by your assigned supervisor. Join from here when the host starts the meeting.'}
        action={isSupervisor ? <Button onClick={() => setScheduling(true)}><Video size={16} /> Schedule meeting</Button> : undefined} />
      <Flash flash={flash} />
      <div className="flex flex-wrap gap-2" role="tablist">
        {(['upcoming', 'past'] as const).map((t) => <Button key={t} size="sm" role="tab" aria-selected={tab === t} variant={tab === t ? 'default' : 'outline'} onClick={() => setTab(t)}>{t === 'upcoming' ? 'Upcoming' : 'History'}</Button>)}
      </div>
      {list.loading && !list.data && <LoadingRows />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {!list.loading && !list.error && items.length === 0 && <EmptyState title={tab === 'upcoming' ? 'No upcoming meetings' : 'No past meetings'} hint={isSupervisor && tab === 'upcoming' ? 'Use "Schedule meeting" to invite your students.' : 'Meetings will appear here.'} />}
      <div className="space-y-3">{items.map((m) => <MeetingCard key={m.id} m={m} flash={flash} onChanged={list.reload} />)}</div>
      {scheduling && <ScheduleModal flash={flash} onClose={() => setScheduling(false)} onDone={() => { setScheduling(false); list.reload() }} />}
    </div>
  )
}

function MeetingCard({ m, flash, onChanged }: { m: MeetingItem; flash: FlashState; onChanged: () => void }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [cancelAsk, setCancelAsk] = useState(false)
  const [resched, setResched] = useState(false)
  const detail = useApi<MeetingItem>(open ? `/api/meetings/${m.id}` : null)
  const d = detail.data ?? m
  const live = m.status === 'live'

  async function toggleAction(aid: number) {
    try { await api(`/api/meetings/${m.id}/actions/${aid}/toggle`, { method: 'POST' }); detail.reload() } catch (e) { flash.fail(e) }
  }
  async function cancel() {
    try { await api(`/api/meetings/${m.id}/cancel`, { method: 'POST' }); flash.ok('Meeting cancelled. Participants were notified.'); onChanged() } catch (e) { flash.fail(e) } finally { setCancelAsk(false) }
  }

  return (
    <Card className="ips-fade-up space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100">{m.title}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{fmtDateTime(m.scheduled_at)} · {m.duration_min} min · {MEETING_KIND[m.kind] ?? m.kind}{m.provider !== 'internsync' ? ' · external link (older record)' : ''}</p>
        </div>
        {live ? <span className="inline-flex items-center gap-1.5 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800 dark:bg-green-950/60 dark:text-green-300"><span className="ips-speaking h-2 w-2 rounded-full bg-green-500" /> Live</span> : <Pill value={m.status === 'ended' ? 'completed' : m.status} />}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!isOver(m) && m.provider === 'internsync' && (
          <Button variant={live ? 'success' : 'default'} size="sm" onClick={() => navigate(`/meet/${m.id}`)}>
            <Video size={14} /> {m.is_host ? (live ? 'Join meeting' : 'Start meeting') : live ? 'Join meeting' : 'Open lobby'}
          </Button>)}
        {m.legacy_link && !isOver(m) && <a href={m.legacy_link} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-600">Open external link</a>}
        {!isOver(m) && <Button size="sm" variant="outline" onClick={() => downloadFile(`/api/meetings/${m.id}/ics`, `meeting-${m.id}.ics`).catch(flash.fail)}>Add to calendar</Button>}
        {m.is_host && <AttendanceButton meeting={m} />}
        <Button size="sm" variant="outline" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide details' : 'Details'}</Button>
        {m.is_host && m.status === 'scheduled' && <>
          <Button size="sm" variant="outline" onClick={() => setResched(true)}>Reschedule</Button>
          <Button size="sm" variant="outline" onClick={() => setCancelAsk(true)}>Cancel meeting</Button></>}
      </div>
      {open && (
        <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          {detail.loading && <LoadingRows rows={1} />}
          {d.host && <p><span className="text-slate-500">Host:</span> {d.host.name}</p>}
          {d.agenda && <p className="whitespace-pre-line"><span className="text-slate-500">Agenda:</span> {d.agenda}</p>}
          {d.started_at && <p className="text-xs text-slate-500">Started {fmtDateTime(d.started_at)}{d.ended_at ? ` · ended ${fmtDateTime(d.ended_at)}` : ''}{d.duration_seconds ? ` · duration ${fmtDuration(d.duration_seconds)}` : ''}</p>}
          {d.minutes && <p className="whitespace-pre-line rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><strong>Minutes:</strong> {d.minutes}</p>}
          {d.action_items && d.action_items.length > 0 && (
            <ul className="space-y-1">{d.action_items.map((a) => <li key={a.id}><label className={toggleCls}><input type="checkbox" checked={a.done} onChange={() => void toggleAction(a.id)} /> <span className={a.done ? 'line-through opacity-60' : ''}>{a.text}</span></label></li>)}</ul>)}
          {m.is_host && (m.status === 'ended' || m.status === 'completed') && <NotesForm id={m.id} flash={flash} onSaved={detail.reload} />}
        </div>)}
      <ConfirmDialog open={cancelAsk} title="Cancel this meeting?" message="The invited students will be notified. This cannot be undone." confirmLabel="Cancel meeting" cancelLabel="Keep meeting" destructive onConfirm={() => void cancel()} onCancel={() => setCancelAsk(false)} />
      {resched && <RescheduleModal m={m} flash={flash} onClose={() => setResched(false)} onDone={() => { setResched(false); onChanged() }} />}
    </Card>
  )
}

function NotesForm({ id, flash, onSaved }: { id: number; flash: FlashState; onSaved: () => void }) {
  const [minutes, setMinutes] = useState('')
  const [items, setItems] = useState('')
  async function save() {
    try { await api(`/api/meetings/${id}/notes`, { method: 'POST', body: JSON.stringify({ minutes: minutes || null, action_items: items.split('\n').map((x) => x.trim()).filter(Boolean) }) }); flash.ok('Notes saved.'); setMinutes(''); setItems(''); onSaved() } catch (e) { flash.fail(e) }
  }
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <p className="text-xs font-semibold text-slate-500">Add minutes and action items</p>
      <textarea aria-label="Minutes" className={areaCls} rows={3} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="Minutes" />
      <textarea aria-label="Action items" className={areaCls} rows={2} value={items} onChange={(e) => setItems(e.target.value)} placeholder="Action items (one per line)" />
      <Button size="sm" disabled={!minutes.trim() && !items.trim()} onClick={() => void save()}>Save notes</Button>
    </div>
  )
}

function localToIso(v: string): string { return new Date(v).toISOString() }

function RescheduleModal({ m, flash, onClose, onDone }: { m: MeetingItem; flash: FlashState; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    try { await api(`/api/meetings/${m.id}`, { method: 'PATCH', body: JSON.stringify({ title: String(f.get('title')), scheduled_at: localToIso(String(f.get('when'))), duration_min: Number(f.get('duration')) }) }); flash.ok('Meeting updated. Participants were notified.'); onDone() }
    catch (er) { flash.fail(er) } finally { setBusy(false) }
  }
  return (
    <Modal open title="Reschedule meeting" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <label className="block">Title<Input name="title" defaultValue={m.title} required minLength={3} className="mt-1" /></label>
        <label className="block">New date and time<Input name="when" type="datetime-local" required min={nowLocalInput()} data-error="Choose a date and time in the future." className="mt-1" /></label>
        <label className="block">Duration (minutes)<Input name="duration" type="number" min={10} max={240} defaultValue={m.duration_min} className="mt-1" /></label>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button></div>
      </form>
    </Modal>
  )
}

function ScheduleModal({ flash, onClose, onDone }: { flash: FlashState; onClose: () => void; onDone: () => void }) {
  const { students, loading } = useStudents('supervisor')
  const [picked, setPicked] = useState<number[]>([])
  const [section, setSection] = useState('')
  const [busy, setBusy] = useState(false)
  const sections = useMemo(() => Array.from(new Set(students.map((s) => s.section_id).filter((x): x is number => typeof x === 'number'))).sort((a, b) => a - b), [students])
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const g = (k: string) => String(f.get(k) ?? '').trim()
    if (picked.length === 0 && !section) { flash.fail(new Error('Choose at least one student or a section.')); return }
    setBusy(true)
    try {
      await api('/api/meetings', { method: 'POST', body: JSON.stringify({
        title: g('title'), kind: g('kind'), agenda: g('agenda') || null, scheduled_at: localToIso(g('when')), duration_min: Number(g('duration')),
        student_ids: picked, section_id: section ? Number(section) : null,
        waiting_room: f.get('waiting_room') === 'on', allow_screen_share: f.get('allow_screen_share') === 'on', allow_chat: f.get('allow_chat') === 'on' }) })
      flash.ok('Meeting scheduled. Invited students were notified.')
      onDone()
    } catch (er) { flash.fail(er) } finally { setBusy(false) }
  }
  return (
    <Modal open title="Schedule a meeting" description="Only your assigned students can be invited." onClose={onClose} maxWidthClass="max-w-2xl">
      <form onSubmit={submit} className="space-y-3 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">Title *<Input name="title" required minLength={3} maxLength={200} className="mt-1" placeholder="Weekly check-in" /></label>
          <label className="block">Type<select name="kind" className={`${selectCls} mt-1 w-full`}><option value="introductory">Introductory</option><option value="followup">Follow-up</option><option value="visit">Site visit</option></select></label>
          <label className="block">Date and time *<Input name="when" type="datetime-local" required min={nowLocalInput()} data-error="Choose a date and time in the future." className="mt-1" /></label>
          <label className="block">Duration (minutes)<Input name="duration" type="number" min={10} max={240} defaultValue={30} className="mt-1" /></label>
          {sections.length > 0 && <label className="block">Invite a whole section<select className={`${selectCls} mt-1 w-full`} value={section} onChange={(e) => setSection(e.target.value)}><option value="">None</option>{sections.map((s) => <option key={s} value={s}>Section {s}</option>)}</select></label>}
        </div>
        <fieldset className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <legend className="px-1 text-xs text-slate-500">Students ({picked.length} selected)</legend>
          {loading ? <p className="text-xs text-slate-500">Loading…</p> : students.length === 0 ? <p className="text-xs text-slate-500">No students are assigned to you yet.</p> : (
            <div className="grid max-h-44 gap-1 overflow-y-auto sm:grid-cols-2">
              {students.map((s) => <label key={s.student_id} className={toggleCls}><input type="checkbox" checked={picked.includes(s.student_id)} onChange={() => toggle(s.student_id)} /> {s.name} <span className="text-xs text-slate-500">({s.reg_no})</span></label>)}
            </div>)}
          {students.length > 1 && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setPicked(picked.length === students.length ? [] : students.map((s) => s.student_id))}>{picked.length === students.length ? 'Clear selection' : 'Select all'}</Button>}
        </fieldset>
        <label className="block">Agenda<textarea name="agenda" rows={2} maxLength={3000} className={areaCls} /></label>
        <div className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-3 dark:bg-slate-800/60">
          <label className={toggleCls}><input type="checkbox" name="waiting_room" defaultChecked /> Waiting room</label>
          <label className={toggleCls}><input type="checkbox" name="allow_screen_share" defaultChecked /> Students can share screen</label>
          <label className={toggleCls}><input type="checkbox" name="allow_chat" defaultChecked /> Students can chat</label>
        </div>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Scheduling…' : 'Schedule meeting'}</Button></div>
      </form>
    </Modal>
  )
}
