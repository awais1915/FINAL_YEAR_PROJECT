import { useEffect, useState, type FormEvent } from 'react'
import {
  CalendarDays,
  Camera,
  CameraOff,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Hand,
  Info,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  PhoneOff,
  Plus,
  Radio,
  Settings,
  Smile,
  UserCheck,
  UserPlus,
  Users,
  Video,
} from 'lucide-react'
import { ConfirmDialog, Modal } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, areaCls, selectCls } from '@/components/common'
import { api, downloadFile } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fmtDate, fmtDateTime, label, localToIso } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import { useStudents } from '@/lib/useStudents'

interface Meeting {
  id: number
  student_id: number
  organizer_id: number
  student_name?: string
  title: string
  kind: string
  agenda: string | null
  scheduled_at: string
  duration_min: number
  provider: string
  link: string | null
  link_missing: boolean
  status: string
  minutes: string | null
  attendance: string | null
  action_items?: { id: number; text: string; due_date: string | null; done: boolean }[]
}

type FilterTab = 'upcoming' | 'ongoing' | 'past' | 'all'

function isMeetingOngoing(m: Meeting): boolean {
  if (m.status !== 'scheduled') return false
  const start = new Date(m.scheduled_at).getTime()
  const end = start + (m.duration_min || 30) * 60 * 1000
  const now = Date.now()
  return now >= start - 15 * 60 * 1000 && now <= end
}

export function Meetings() {
  const { user } = useAuth()
  const [filter, setFilter] = useState<FilterTab>('upcoming')
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [detailMeeting, setDetailMeeting] = useState<Meeting | null>(null)
  const [roomMeeting, setRoomMeeting] = useState<Meeting | null>(null)

  const apiWhen = filter === 'past' ? 'past' : filter === 'upcoming' ? 'upcoming' : 'all'
  const list = useApi<{ items: Meeting[] }>(`/api/meetings?when=${apiWhen}`)
  const flash = useFlash()
  const isStaff = user?.role !== 'student'
  const compliance = useApi<{
    interval_days: number
    attention: { student_id: number; name: string; reg_no: string; last_meeting: string | null; status: string }[]
  }>(user?.role === 'coordinator' ? '/api/coordinator/meeting-compliance' : null)

  const items = (list.data?.items ?? []).filter((m) => {
    if (filter === 'ongoing') return isMeetingOngoing(m)
    return true
  })

  if (roomMeeting && user) {
    return (
      <MeetingRoomPrototype
        meeting={roomMeeting}
        currentUser={user}
        onLeave={() => setRoomMeeting(null)}
        flash={flash}
      />
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<CalendarDays className="text-primary dark:text-blue-400" size={22} />}
        title="Meetings"
        hint="Schedule and manage supervision meetings, or open the integrated Meeting Room interface."
        action={
          isStaff ? (
            <Button size="sm" onClick={() => setScheduleOpen(true)} className="gap-1.5">
              <Plus size={15} /> Schedule Meeting
            </Button>
          ) : undefined
        }
      />

      <Flash flash={flash} />

      {user?.role === 'coordinator' && compliance.data && (
        <Card className="p-4 text-sm">
          <h3 className="mb-2 font-semibold text-slate-900 dark:text-slate-100">
            Supervision Meeting Compliance (Interval: {compliance.data.interval_days} days)
          </h3>
          {compliance.data.attention.length === 0 ? (
            <p className="text-xs text-slate-500">
              All students with a verified placement have met with their supervisor within the required interval.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {compliance.data.attention.map((a) => (
                <li key={a.student_id} className="flex items-center justify-between py-2">
                  <span>
                    <strong>{a.name}</strong> ({a.reg_no}) · Last meeting: {fmtDate(a.last_meeting)}
                  </span>
                  <Pill value={a.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {(
          [
            ['upcoming', 'Upcoming Meetings'],
            ['ongoing', 'Ongoing Meetings'],
            ['past', 'Past Meetings'],
            ['all', 'All Scheduled Meetings'],
          ] as const
        ).map(([k, lbl]) => (
          <Button
            key={k}
            size="sm"
            variant={filter === k ? 'default' : 'outline'}
            onClick={() => setFilter(k)}
          >
            {lbl}
          </Button>
        ))}
      </div>

      {list.loading && <LoadingRows rows={3} />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {!list.loading && !list.error && items.length === 0 && (
        <EmptyState
          title={`No ${filter} meetings`}
          hint="Scheduled meetings between students and faculty supervisors appear here."
        />
      )}

      {items.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map((m) => (
            <Card key={m.id} className="flex flex-col justify-between gap-4 p-5 text-sm">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{m.title}</h2>
                    <p className="text-xs text-slate-500">
                      {m.student_name ? `Student: ${m.student_name} · ` : ''}
                      Type: <span className="capitalize">{label(m.kind)}</span> · Organizer ID #{m.organizer_id}
                    </p>
                  </div>
                  <Pill value={isMeetingOngoing(m) ? 'active' : m.status} />
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
                    <CalendarDays size={13} className="text-slate-400" />
                    {fmtDateTime(m.scheduled_at)}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
                    <Clock size={13} className="text-slate-400" />
                    {m.duration_min} minutes
                  </span>
                </div>

                {m.agenda && <p className="line-clamp-2 text-xs text-slate-500">Agenda: {m.agenda}</p>}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  {m.status === 'scheduled' && (
                    <Button
                      size="sm"
                      onClick={() => setRoomMeeting(m)}
                      className="gap-1.5 text-xs"
                    >
                      <Video size={14} /> Join Meeting Room
                    </Button>
                  )}
                  {m.status === 'scheduled' && m.link && (
                    <a
                      href={m.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      External Link <ExternalLink size={12} />
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadFile(`/api/meetings/${m.id}/ics`, `meeting-${m.id}.ics`).catch(flash.fail)
                    }
                    className="gap-1 text-xs"
                  >
                    <Download size={13} /> .ICS
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDetailMeeting(m)}
                    className="gap-1 text-xs"
                  >
                    <Eye size={13} /> View Details
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Schedule Meeting Modal */}
      {isStaff && (
        <ScheduleMeetingModal
          open={scheduleOpen}
          flash={flash}
          onClose={() => setScheduleOpen(false)}
          onCreated={() => {
            setScheduleOpen(false)
            list.reload()
          }}
        />
      )}

      {/* Meeting Details & Minutes Modal */}
      <MeetingDetailsModal
        meeting={detailMeeting}
        isStaff={isStaff}
        flash={flash}
        onClose={() => setDetailMeeting(null)}
        onJoinRoom={(m) => {
          setDetailMeeting(null)
          setRoomMeeting(m)
        }}
        onChanged={() => {
          list.reload()
        }}
      />
    </div>
  )
}

function ScheduleMeetingModal({
  open,
  flash,
  onClose,
  onCreated,
}: {
  open: boolean
  flash: FlashState
  onClose: () => void
  onCreated: () => void
}) {
  const { user } = useAuth()
  const { students } = useStudents(user!.role)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const g = (k: string) => String(f.get(k) ?? '').trim()
    setBusy(true)
    try {
      await api('/api/meetings', {
        method: 'POST',
        body: JSON.stringify({
          student_id: Number(g('student_id')),
          title: g('title'),
          kind: g('kind'),
          agenda: g('agenda') || null,
          scheduled_at: localToIso(g('scheduled_at')),
          duration_min: Number(g('duration_min')),
          provider: g('provider'),
          link: g('link') || null,
        }),
      })
      flash.ok('Meeting scheduled and student notified.')
      onCreated()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Schedule Supervision Meeting"
      description="Schedule a meeting with an assigned student."
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Student *</span>
          <select name="student_id" required className={`${selectCls} mt-1 w-full`}>
            <option value="">Select student…</option>
            {students.map((s) => (
              <option key={s.student_id} value={s.student_id}>
                {s.name} ({s.reg_no})
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Meeting Title *</span>
          <Input name="title" required minLength={3} placeholder="e.g. Biweekly Supervision Check-in" className="mt-1" />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Meeting Type</span>
          <select name="kind" className={`${selectCls} mt-1 w-full`}>
            <option value="introductory">Introductory</option>
            <option value="followup">Follow-up</option>
            <option value="visit">Site Visit</option>
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Date &amp; Time *</span>
          <Input name="scheduled_at" type="datetime-local" required className="mt-1" />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Duration (minutes)</span>
          <Input name="duration_min" type="number" min={10} max={240} defaultValue={30} className="mt-1" />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Provider</span>
          <select name="provider" className={`${selectCls} mt-1 w-full`}>
            <option value="teams">Microsoft Teams</option>
            <option value="other">Other Approved Link</option>
          </select>
        </label>
        <label className="block sm:col-span-2">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            External Meeting Link (optional — or use the built-in Meeting Room UI)
          </span>
          <Input
            name="link"
            type="url"
            placeholder="https://teams.microsoft.com/l/meetup-join/..."
            className="mt-1"
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Agenda</span>
          <textarea name="agenda" rows={2} maxLength={3000} className={areaCls} />
        </label>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 sm:col-span-2 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Scheduling…' : 'Schedule Meeting'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function MeetingDetailsModal({
  meeting,
  isStaff,
  flash,
  onClose,
  onJoinRoom,
  onChanged,
}: {
  meeting: Meeting | null
  isStaff: boolean
  flash: FlashState
  onClose: () => void
  onJoinRoom: (m: Meeting) => void
  onChanged: () => void
}) {
  const detail = useApi<Meeting>(meeting ? `/api/meetings/${meeting.id}` : null)
  const [minutes, setMinutes] = useState('')
  const [items, setItems] = useState('')
  const [attendance, setAttendance] = useState('present')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [busy, setBusy] = useState(false)

  const d = detail.data ?? meeting

  async function toggleActionItem(aid: number) {
    if (!meeting) return
    try {
      await api(`/api/meetings/${meeting.id}/actions/${aid}/toggle`, { method: 'POST' })
      detail.reload()
    } catch (e) {
      flash.fail(e)
    }
  }

  async function completeMeeting() {
    if (!meeting) return
    setBusy(true)
    try {
      await api(`/api/meetings/${meeting.id}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          minutes: minutes || null,
          attendance,
          action_items: items
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean),
        }),
      })
      flash.ok('Meeting marked as completed.')
      onChanged()
      detail.reload()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function cancelMeeting() {
    if (!meeting) return
    setBusy(true)
    try {
      await api(`/api/meetings/${meeting.id}/cancel`, { method: 'POST' })
      flash.ok('Meeting cancelled.')
      setConfirmCancel(false)
      onChanged()
      onClose()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={meeting !== null}
      title={d ? d.title : 'Meeting Details'}
      description={d ? `${fmtDateTime(d.scheduled_at)} · ${d.duration_min} minutes` : undefined}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      {d && (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
            <div>
              Status: <Pill value={d.status} />
            </div>
            {d.status === 'scheduled' && (
              <Button size="sm" onClick={() => onJoinRoom(d)} className="gap-1.5 text-xs">
                <Video size={14} /> Open Meeting Room
              </Button>
            )}
          </div>

          {d.agenda && (
            <div>
              <p className="text-xs font-semibold text-slate-500">Agenda</p>
              <p className="mt-1 text-slate-700 dark:text-slate-300">{d.agenda}</p>
            </div>
          )}

          {d.minutes && (
            <div>
              <p className="text-xs font-semibold text-slate-500">Recorded Minutes</p>
              <p className="mt-1 whitespace-pre-line text-slate-700 dark:text-slate-300">{d.minutes}</p>
            </div>
          )}

          {d.attendance && (
            <p className="text-xs">
              <strong className="text-slate-500">Attendance:</strong>{' '}
              <span className="capitalize">{d.attendance}</span>
            </p>
          )}

          {d.action_items && d.action_items.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-500">Action Items</p>
              <ul className="space-y-1.5 text-xs">
                {d.action_items.map((a) => (
                  <li key={a.id}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={a.done}
                        onChange={() => void toggleActionItem(a.id)}
                      />
                      <span className={a.done ? 'line-through text-slate-400' : ''}>{a.text}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {isStaff && d.status === 'scheduled' && (
            <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Record Minutes &amp; Complete Meeting
              </p>
              <label className="block text-xs">
                Meeting Minutes
                <textarea
                  className={areaCls}
                  rows={3}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              </label>
              <label className="block text-xs">
                Action Items (one per line)
                <textarea
                  className={areaCls}
                  rows={2}
                  value={items}
                  onChange={(e) => setItems(e.target.value)}
                />
              </label>
              <label className="flex items-center gap-2 text-xs">
                Student Attendance:
                <select
                  className={selectCls}
                  value={attendance}
                  onChange={(e) => setAttendance(e.target.value)}
                >
                  <option value="present">Present</option>
                  <option value="absent">Absent</option>
                </select>
              </label>
              <div className="flex justify-between gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmCancel(true)}
                  className="text-rose-600 hover:text-rose-700"
                >
                  Cancel Meeting
                </Button>
                <Button type="button" size="sm" onClick={() => void completeMeeting()} disabled={busy}>
                  Mark Completed
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel Scheduled Meeting"
        message="Are you sure you want to cancel this meeting? The student will be notified."
        confirmLabel="Cancel Meeting"
        destructive
        busy={busy}
        onConfirm={cancelMeeting}
        onCancel={() => setConfirmCancel(false)}
      />
    </Modal>
  )
}

/* ========================================================================== */
/* PART D SECTION 6B: CLICKABLE TEAMS/ZOOM-LIKE MEETING ROOM UI PROTOTYPE     */
/* ========================================================================== */

interface Participant {
  id: string
  name: string
  role: string
  isSelf?: boolean
  muted: boolean
  cameraOn: boolean
  handRaised: boolean
}

function MeetingRoomPrototype({
  meeting,
  currentUser,
  onLeave,
  flash,
}: {
  meeting: Meeting
  currentUser: { id: number; full_name: string; role: string }
  onLeave: () => void
  flash: FlashState
}) {
  // Interactive prototype state (all 20 required UI controls)
  const [micOn, setMicOn] = useState(true)
  const [camOn, setCamOn] = useState(false)
  const [sharingScreen, setSharingScreen] = useState(false)
  const [handRaised, setHandRaised] = useState(false)
  const [recording, setRecording] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [sidePanel, setSidePanel] = useState<'none' | 'participants' | 'chat' | 'info' | 'settings'>('participants')
  const [activeReaction, setActiveReaction] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [confirmEndAll, setConfirmEndAll] = useState(false)

  // Waiting room & participants state (prototype)
  const [waitingRoom, setWaitingRoom] = useState<{ id: string; name: string; role: string }[]>([
    { id: 'w-1', name: meeting.student_name ?? 'Assigned Student (Waiting Room Preview)', role: 'Student' },
  ])
  const [participants, setParticipants] = useState<Participant[]>([
    {
      id: 'self',
      name: `${currentUser.full_name} (You)`,
      role: currentUser.role,
      isSelf: true,
      muted: false,
      cameraOn: false,
      handRaised: false,
    },
    {
      id: 'peer-1',
      name:
        currentUser.role === 'student'
          ? 'Faculty Supervisor (Placeholder Tile)'
          : meeting.student_name ?? 'Assigned Student (Placeholder Tile)',
      role: currentUser.role === 'student' ? 'Supervisor' : 'Student',
      muted: true,
      cameraOn: false,
      handRaised: false,
    },
  ])

  // Local prototype chat messages
  const [chatInput, setChatInput] = useState('')
  const [chatLog, setChatLog] = useState<{ id: number; sender: string; text: string; time: string }[]>([
    {
      id: 1,
      sender: 'System',
      text: 'Welcome to the Meeting Room UI prototype. Real-time WebRTC/LiveKit audio & video streaming is reserved for future integration.',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ])

  // Settings state
  const [selectedMic, setSelectedMic] = useState('Default System Microphone')
  const [selectedSpeaker, setSelectedSpeaker] = useState('Default System Output')
  const [selectedCam, setSelectedCam] = useState('Integrated HD Webcam')
  const [gridLayout, setGridLayout] = useState<'gallery' | 'speaker'>('gallery')

  const isOrganizer = currentUser.role !== 'student'

  // Live meeting duration timer
  useEffect(() => {
    const t = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [])

  const fmtTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  function triggerReaction(emoji: string) {
    setActiveReaction(emoji)
    window.setTimeout(() => setActiveReaction(null), 2500)
  }

  function copyInviteLink() {
    const link = meeting.link || `${window.location.origin}/${currentUser.role}/meetings?room=${meeting.id}`
    void navigator.clipboard?.writeText(link)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  function admitWaiting(w: { id: string; name: string; role: string }) {
    setWaitingRoom((prev) => prev.filter((x) => x.id !== w.id))
    setParticipants((prev) => [
      ...prev,
      { id: w.id, name: w.name, role: w.role, muted: true, cameraOn: false, handRaised: false },
    ])
  }

  function toggleMuteParticipant(id: string) {
    setParticipants((prev) => prev.map((p) => (p.id === id ? { ...p, muted: !p.muted } : p)))
  }

  function sendChatMessage(e: FormEvent) {
    e.preventDefault()
    if (!chatInput.trim()) return
    setChatLog((prev) => [
      ...prev,
      {
        id: prev.length + 1,
        sender: currentUser.full_name,
        text: chatInput.trim(),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ])
    setChatInput('')
  }

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-100 shadow-2xl ${
        isFullscreen ? 'fixed inset-0 z-50 rounded-none' : 'min-h-[640px]'
      }`}
    >
      {/* Top Prototype Notice & Meeting Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge className="bg-amber-500/20 text-amber-300 ring-1 ring-inset ring-amber-500/40">
            UI Prototype — WebRTC/LiveKit Ready (No Live Media Stream)
          </Badge>
          <span className="font-semibold text-white">{meeting.title}</span>
          <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-slate-300">{fmtTimer(elapsedSec)}</span>
          {recording && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-950/90 px-2.5 py-0.5 font-medium text-rose-300 ring-1 ring-rose-500/40">
              <Radio size={12} className="animate-pulse text-rose-400" /> Recording UI Active
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copyInviteLink}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
            {copied ? 'Link Copied' : 'Copy Invite Link'}
          </button>
          <button
            type="button"
            onClick={() => setSidePanel(sidePanel === 'info' ? 'none' : 'info')}
            aria-label="Meeting information"
            className={`rounded-md p-1.5 ${sidePanel === 'info' ? 'bg-primary text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
          >
            <Info size={15} />
          </button>
          <button
            type="button"
            onClick={() => setSidePanel(sidePanel === 'settings' ? 'none' : 'settings')}
            aria-label="Meeting settings"
            className={`rounded-md p-1.5 ${sidePanel === 'settings' ? 'bg-primary text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
          >
            <Settings size={15} />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            aria-label="Toggle full screen"
            className="rounded-md bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      {/* Central Stage + Optional Side Panel */}
      <div className="flex flex-1 overflow-hidden">
        {/* Main Video / Screen-Sharing Stage */}
        <div className="flex flex-1 flex-col justify-between p-4">
          {sharingScreen && (
            <div className="mb-4 flex flex-1 flex-col items-center justify-center rounded-xl border border-blue-500/40 bg-slate-900/90 p-6 text-center">
              <MonitorUp size={36} className="mb-2 text-blue-400" />
              <p className="text-sm font-semibold text-white">Screen-Sharing Layout Active (Prototype)</p>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                This stage demonstrates the presentation layout when screen sharing is active. Actual screen capture will connect via WebRTC getDisplayMedia in a future phase.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSharingScreen(false)}
                className="mt-3 border-slate-700 bg-slate-800 text-xs text-white hover:bg-slate-700"
              >
                Stop Screen Share Layout
              </Button>
            </div>
          )}

          {/* Participant Grid */}
          <div
            className={`grid flex-1 gap-3 ${
              sharingScreen
                ? 'max-h-36 grid-cols-2 sm:grid-cols-3'
                : gridLayout === 'speaker'
                  ? 'grid-cols-1'
                  : 'grid-cols-1 sm:grid-cols-2'
            }`}
          >
            {participants.map((p) => {
              const isMe = p.isSelf
              const effectiveMuted = isMe ? !micOn : p.muted
              const effectiveCam = isMe ? camOn : p.cameraOn
              const effectiveHand = isMe ? handRaised : p.handRaised

              return (
                <div
                  key={p.id}
                  className="relative flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-900 p-6"
                >
                  {/* Top-right badges */}
                  <div className="absolute right-3 top-3 flex items-center gap-1.5">
                    {effectiveHand && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-medium text-amber-300">
                        <Hand size={12} /> Hand Raised
                      </span>
                    )}
                    {isMe && activeReaction && (
                      <span className="rounded-full bg-slate-800 px-2.5 py-1 text-base shadow">
                        {activeReaction}
                      </span>
                    )}
                  </div>

                  {/* Avatar Circle */}
                  <div className="flex h-20 w-20 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-xl font-bold text-blue-400">
                    {p.name
                      .split(' ')
                      .map((w) => w[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()}
                  </div>

                  <p className="mt-3 text-sm font-semibold text-white">{p.name}</p>
                  <p className="text-xs capitalize text-slate-400">
                    {p.role} · {effectiveCam ? 'Camera UI On (Prototype)' : 'Camera Off'}
                  </p>

                  {/* Bottom-left participant status */}
                  <div className="absolute bottom-3 left-3 flex items-center gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${
                        effectiveMuted ? 'bg-rose-950/80 text-rose-300' : 'bg-emerald-950/80 text-emerald-300'
                      }`}
                    >
                      {effectiveMuted ? <MicOff size={12} /> : <Mic size={12} />}
                      {effectiveMuted ? 'Muted' : 'Mic Ready'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Right Side Drawer (Participants / Waiting Room / Chat / Info / Settings) */}
        {sidePanel !== 'none' && (
          <aside className="flex w-80 shrink-0 flex-col border-l border-slate-800 bg-slate-900 p-4 text-xs">
            {sidePanel === 'participants' && (
              <div className="flex flex-1 flex-col space-y-4 overflow-y-auto">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <h3 className="font-semibold text-white">Participants ({participants.length})</h3>
                  {isOrganizer && (
                    <button
                      type="button"
                      onClick={() =>
                        setParticipants((prev) => prev.map((p) => (p.isSelf ? p : { ...p, muted: true })))
                      }
                      className="text-[11px] text-blue-400 hover:underline"
                    >
                      Mute All Others
                    </button>
                  )}
                </div>

                {/* Waiting Room UI */}
                {waitingRoom.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3">
                    <p className="font-semibold text-amber-300">Waiting Room ({waitingRoom.length})</p>
                    {waitingRoom.map((w) => (
                      <div key={w.id} className="flex items-center justify-between gap-2">
                        <span className="truncate text-slate-200">{w.name}</span>
                        {isOrganizer && (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => admitWaiting(w)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-500"
                            >
                              <UserCheck size={11} /> Admit
                            </button>
                            <button
                              type="button"
                              onClick={() => setWaitingRoom((prev) => prev.filter((x) => x.id !== w.id))}
                              className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700"
                            >
                              Deny
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <ul className="space-y-2">
                  {participants.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center justify-between rounded-md bg-slate-800/70 px-3 py-2"
                    >
                      <div>
                        <p className="font-medium text-white">{p.name}</p>
                        <p className="text-[11px] capitalize text-slate-400">{p.role}</p>
                      </div>
                      {!p.isSelf && isOrganizer && (
                        <button
                          type="button"
                          onClick={() => toggleMuteParticipant(p.id)}
                          className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                        >
                          {p.muted ? 'Unmute' : 'Mute'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {sidePanel === 'chat' && (
              <div className="flex flex-1 flex-col justify-between">
                <div className="border-b border-slate-800 pb-2">
                  <h3 className="font-semibold text-white">In-Meeting Chat (Prototype)</h3>
                </div>
                <div className="my-3 flex-1 space-y-2.5 overflow-y-auto">
                  {chatLog.map((c) => (
                    <div key={c.id} className="rounded-lg bg-slate-800/80 p-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <strong className="text-slate-200">{c.sender}</strong>
                        <span>{c.time}</span>
                      </div>
                      <p className="mt-1 text-slate-200">{c.text}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={sendChatMessage} className="flex gap-1.5">
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Type a message…"
                    className="h-9 flex-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 text-xs text-white outline-none focus:border-blue-500"
                  />
                  <Button type="submit" size="sm" className="h-9 px-3 text-xs">
                    Send
                  </Button>
                </form>
              </div>
            )}

            {sidePanel === 'info' && (
              <div className="space-y-3">
                <h3 className="border-b border-slate-800 pb-2 font-semibold text-white">Meeting Information</h3>
                <p>
                  <span className="text-slate-400">Title:</span> <strong className="text-white">{meeting.title}</strong>
                </p>
                <p>
                  <span className="text-slate-400">Scheduled:</span> {fmtDateTime(meeting.scheduled_at)}
                </p>
                <p>
                  <span className="text-slate-400">Duration:</span> {meeting.duration_min} minutes
                </p>
                {meeting.agenda && (
                  <p>
                    <span className="text-slate-400">Agenda:</span> {meeting.agenda}
                  </p>
                )}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={copyInviteLink}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-500"
                  >
                    <UserPlus size={14} /> Copy Meeting Invitation
                  </button>
                </div>
              </div>
            )}

            {sidePanel === 'settings' && (
              <div className="space-y-3">
                <h3 className="border-b border-slate-800 pb-2 font-semibold text-white">
                  Audio, Video &amp; Layout Settings
                </h3>
                <label className="block space-y-1">
                  <span className="text-slate-400">Microphone Device</span>
                  <select
                    value={selectedMic}
                    onChange={(e) => setSelectedMic(e.target.value)}
                    className="h-9 w-full rounded border border-slate-700 bg-slate-800 px-2 text-white"
                  >
                    <option>Default System Microphone</option>
                    <option>Headset Microphone (USB)</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Speaker Output</span>
                  <select
                    value={selectedSpeaker}
                    onChange={(e) => setSelectedSpeaker(e.target.value)}
                    className="h-9 w-full rounded border border-slate-700 bg-slate-800 px-2 text-white"
                  >
                    <option>Default System Output</option>
                    <option>Headphones (Stereo)</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Camera Device</span>
                  <select
                    value={selectedCam}
                    onChange={(e) => setSelectedCam(e.target.value)}
                    className="h-9 w-full rounded border border-slate-700 bg-slate-800 px-2 text-white"
                  >
                    <option>Integrated HD Webcam</option>
                    <option>External USB Camera</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Stage Layout</span>
                  <select
                    value={gridLayout}
                    onChange={(e) => setGridLayout(e.target.value as 'gallery' | 'speaker')}
                    className="h-9 w-full rounded border border-slate-700 bg-slate-800 px-2 text-white"
                  >
                    <option value="gallery">Gallery Grid View</option>
                    <option value="speaker">Active Speaker View</option>
                  </select>
                </label>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Bottom Meeting Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900 px-4 py-3">
        {/* Left: Audio / Video / Screen Share / Recording */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMicOn((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              micOn ? 'bg-slate-800 text-white hover:bg-slate-700' : 'bg-rose-600 text-white hover:bg-rose-500'
            }`}
          >
            {micOn ? <Mic size={15} /> : <MicOff size={15} />}
            {micOn ? 'Mute' : 'Unmute'}
          </button>

          <button
            type="button"
            onClick={() => setCamOn((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              camOn ? 'bg-blue-600 text-white hover:bg-blue-500' : 'bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            {camOn ? <Camera size={15} /> : <CameraOff size={15} />}
            {camOn ? 'Camera On' : 'Camera Off'}
          </button>

          <button
            type="button"
            onClick={() => setSharingScreen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              sharingScreen ? 'bg-emerald-600 text-white hover:bg-emerald-500' : 'bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            <MonitorUp size={15} />
            {sharingScreen ? 'Sharing Screen' : 'Share Screen'}
          </button>

          <button
            type="button"
            onClick={() => setRecording((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              recording ? 'bg-rose-600 text-white hover:bg-rose-500' : 'bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            <Radio size={15} />
            {recording ? 'Stop Recording UI' : 'Record UI'}
          </button>
        </div>

        {/* Center: Raise Hand, Reactions, Participants, Chat */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHandRaised((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              handRaised ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            <Hand size={15} />
            {handRaised ? 'Lower Hand' : 'Raise Hand'}
          </button>

          <div className="flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1">
            <Smile size={14} className="mr-1 text-slate-400" />
            {['👍', '👏', '🎉', '❤️', '💡'].map((emo) => (
              <button
                key={emo}
                type="button"
                onClick={() => triggerReaction(emo)}
                aria-label={`React ${emo}`}
                className="rounded px-1.5 py-0.5 text-sm hover:bg-slate-700"
              >
                {emo}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSidePanel(sidePanel === 'participants' ? 'none' : 'participants')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              sidePanel === 'participants' ? 'bg-primary text-white' : 'bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            <Users size={15} /> Participants ({participants.length})
          </button>

          <button
            type="button"
            onClick={() => setSidePanel(sidePanel === 'chat' ? 'none' : 'chat')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              sidePanel === 'chat' ? 'bg-primary text-white' : 'bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            <MessageSquare size={15} /> Chat
          </button>
        </div>

        {/* Right: Leave Meeting / End Meeting for Organizer */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700"
          >
            <PhoneOff size={15} /> Leave Room
          </button>
          {isOrganizer && (
            <button
              type="button"
              onClick={() => setConfirmEndAll(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
            >
              End Meeting
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmEndAll}
        title="End Meeting for All Participants"
        message="End this meeting session and return to the Meetings dashboard?"
        confirmLabel="End Meeting"
        destructive
        onConfirm={() => {
          setConfirmEndAll(false)
          flash.ok('Meeting room session ended.')
          onLeave()
        }}
        onCancel={() => setConfirmEndAll(false)}
      />
    </div>
  )
}
