import { CalendarDays, Eye, Radio, Users, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { PageHeader, Pill, selectCls } from '@/components/common'
import { Button } from '@/components/ui/button'
import { AttendanceButton } from '@/components/AttendanceButton'
import { Card } from '@/components/ui/primitives'
import { fmtDateTime } from '@/lib/format'
import { MEETING_KIND, fmtDuration, type MeetingItem, type ParticipantRow } from '@/lib/meetings'
import { initialParam } from '@/lib/query'
import { useApi } from '@/lib/useApi'
import { cn } from '@/lib/utils'

type When = 'live' | 'upcoming' | 'past'
interface Section { id: number; name: string; batch_name: string | null; supervisor_name: string | null }

/**
 * Coordinator oversight of every supervisor's meetings across all sections.
 * Joining is optional: nothing here invites the Coordinator automatically; the server only admits them to live meetings.
 */
export function CoordinatorMeetings() {
  const [when, setWhen] = useState<When>(() => initialParam('tab', 'live', ['live', 'upcoming', 'past'] as const))
  const [section, setSection] = useState('')
  const list = useApi<{ items: MeetingItem[] }>(`/api/meetings?when=${when}${section ? `&section_id=${section}` : ''}`)
  const live = useApi<{ items: MeetingItem[] }>('/api/meetings?when=live')
  const sections = useApi<{ items: Section[] }>('/api/coordinator/sections')
  const server = useApi<{ configured: boolean; reachable?: boolean; message: string | null }>('/api/meetings/server-status')

  useEffect(() => {
    // live status changes when a supervisor starts or ends a meeting: refresh quietly
    const t = setInterval(() => { live.reload(); if (when !== 'past') list.reload() }, 15000)
    return () => clearInterval(t)
  }, [when, live.reload, list.reload])  // eslint-disable-line react-hooks/exhaustive-deps

  const liveCount = live.data?.items.length ?? 0
  const items = list.data?.items ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<CalendarDays className="text-primary dark:text-blue-400" size={24} />}
        title="Meetings"
        hint="Every supervisor's meetings across all sections. Joining is optional — open a live meeting only when you choose to."
      />
      {server.data && (!server.data.configured || server.data.reachable === false) && (
        <Card className="border-amber-200 bg-amber-50/60 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          {server.data.message ?? 'The meeting server is not configured. You can see meetings but nobody can join until it is set up.'}
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {(['live', 'upcoming', 'past'] as const).map((w) => (
          <button
            key={w}
            type="button"
            onClick={() => setWhen(w)}
            aria-pressed={when === w}
            className={cn(
              'flex items-center justify-between rounded-xl border bg-white px-4 py-3 text-left transition dark:bg-slate-900',
              when === w ? 'border-primary ring-2 ring-primary/20' : 'border-slate-200 hover:border-blue-300 dark:border-slate-800',
            )}
          >
            <span className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              {w === 'live' ? <Radio size={16} className="text-green-600" /> : w === 'upcoming' ? <CalendarDays size={16} className="text-primary" /> : <Eye size={16} className="text-slate-500" />}
              {w === 'live' ? 'Live now' : w === 'upcoming' ? 'Upcoming' : 'History'}
            </span>
            {w === 'live' && <span className={cn('rounded-full px-2 py-0.5 text-xs font-bold', liveCount > 0 ? 'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800')}>{liveCount}</span>}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="m-section" className="text-sm text-slate-600 dark:text-slate-300">Section</label>
        <select id="m-section" className={cn(selectCls, 'sm:w-80')} value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">All sections</option>
          {sections.data?.items.map((s) => (
            <option key={s.id} value={s.id}>{s.name}{s.batch_name ? ` · ${s.batch_name}` : ''}{s.supervisor_name ? ` · ${s.supervisor_name}` : ''}</option>
          ))}
        </select>
      </div>

      {list.loading && !list.data && <LoadingRows />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {!list.loading && !list.error && items.length === 0 && (
        <EmptyState
          title={when === 'live' ? 'No meeting is live right now' : when === 'upcoming' ? 'No upcoming meetings' : 'No past meetings'}
          hint={when === 'live' ? 'When a supervisor starts a meeting it appears here and you can choose to join.' : 'Meetings scheduled by supervisors appear here.'}
        />
      )}
      <div className="grid gap-3 xl:grid-cols-2">{items.map((m) => <OversightCard key={m.id} m={m} />)}</div>
    </div>
  )
}

function OversightCard({ m }: { m: MeetingItem }) {
  const navigate = useNavigate()
  const [showPeople, setShowPeople] = useState(false)
  const people = useApi<{ items: ParticipantRow[] }>(showPeople ? `/api/meetings/${m.id}/participants` : null)
  const live = m.status === 'live'
  return (
    <Card className={cn('ips-fade-up space-y-3 p-4 text-sm', live && 'border-green-300 dark:border-green-900')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100">{m.title}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {fmtDateTime(m.scheduled_at)} · {m.duration_min} min · {MEETING_KIND[m.kind] ?? m.kind}
          </p>
        </div>
        {live ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800 dark:bg-green-950/60 dark:text-green-300">
            <span className="ips-speaking h-2 w-2 rounded-full bg-green-500" /> Live
          </span>
        ) : (
          <Pill value={m.status === 'ended' ? 'completed' : m.status} />
        )}
      </div>
      <dl className="grid gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-2 dark:text-slate-300">
        <div><dt className="inline text-slate-500">Supervisor: </dt><dd className="inline font-medium">{m.supervisor?.name ?? '—'}</dd></div>
        <div><dt className="inline text-slate-500">Section: </dt><dd className="inline font-medium">{m.sections && m.sections.length > 0 ? m.sections.join(', ') : 'Not linked to a section'}</dd></div>
        <div><dt className="inline text-slate-500">Invited students: </dt><dd className="inline">{m.invited_count ?? '—'}</dd></div>
        {live && <div><dt className="inline text-slate-500">In the room now: </dt><dd className="inline">{m.in_room_count ?? 0}</dd></div>}
        {m.started_at && <div className="sm:col-span-2"><dt className="inline text-slate-500">Started: </dt><dd className="inline">{fmtDateTime(m.started_at)}{m.ended_at ? ` · ended ${fmtDateTime(m.ended_at)}` : ''}{m.duration_seconds ? ` · ${fmtDuration(m.duration_seconds)}` : ''}</dd></div>}
        {m.my_status === 'removed' && <div className="sm:col-span-2 text-rose-600">The host removed you from this meeting.</div>}
      </dl>
      <div className="flex flex-wrap gap-2">
        {live && m.provider === 'internsync' && m.my_status !== 'removed' && (
          <Button size="sm" variant="success" onClick={() => navigate(`/meet/${m.id}`)}>
            <Video size={14} /> Join meeting (optional)
          </Button>
        )}
        <Button size="sm" variant="outline" aria-expanded={showPeople} onClick={() => setShowPeople((v) => !v)}>
          <Users size={14} /> {showPeople ? 'Hide participants' : 'Participants'}
        </Button>
        <AttendanceButton meeting={m} />
      </div>
      {showPeople && (
        people.loading ? <LoadingRows rows={1} /> : people.error ? <ErrorBox message={people.error} onRetry={people.reload} /> : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
            {(people.data?.items ?? []).length === 0 && <li className="px-3 py-2 text-slate-500">Nobody has joined yet.</li>}
            {people.data?.items.map((p) => (
              <li key={p.user_id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-slate-800 dark:text-slate-200">{p.name} <span className="text-slate-400">({p.role === 'host' ? 'host' : p.role === 'observer' ? 'coordinator' : 'student'})</span></span>
                <span className={p.in_room ? 'text-green-700 dark:text-green-400' : 'text-slate-400'}>{p.in_room ? 'in the room' : 'not in the room'}</span>
              </li>
            ))}
          </ul>
        )
      )}
    </Card>
  )
}
