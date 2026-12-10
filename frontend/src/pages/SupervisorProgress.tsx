import { useState, type FormEvent } from 'react'
import { nowLocalInput } from '@/lib/formValidation'
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Eye,
  FileText,
  Lock,
  Plus,
  RotateCcw,
  Unlock,
  UserCircle,
} from 'lucide-react'
import { Modal } from '@/components/Dialog'
import { StudentAvatar } from '@/components/Avatar'
import { FileUpload } from '@/components/FileUpload'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, areaCls, selectCls } from '@/components/common'
import { api, downloadFile, tokenStore, uploadWithProgress } from '@/lib/api'
import { fmtDate, fmtDateTime, label, localToIso } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import { initialParam } from '@/lib/query'

const ALL_FILE_TYPES = ['pdf', 'doc', 'docx', 'zip', 'rar', 'ppt', 'pptx', 'xlsx', 'txt']

interface TaskItem {
  id: number
  section_id: number | null
  section_name: string
  title: string
  description: string | null
  category: string
  allowed_types: string[]
  max_mb: number
  due_at: string
  status: string
  is_past_due: boolean
  effective_state: string
  has_attachment: boolean
  attachment_name: string | null
  total_students: number
  submitted_count: number
  reviewed_count: number
  pending_count: number
}

interface StudentMonitoringRow {
  student_id: number
  student_name: string
  reg_no: string
  section_name: string | null
  status: string
  submitted_at: string | null
  extended_until: string | null
  submission: {
    id: number
    version: number
    original_name: string
    file_kind: string
    size_bytes: number
    comment: string | null
    status: string
    feedback: string | null
    submitted_at: string
  } | null
}

interface StudentDossier {
  student: {
    id: number
    name: string
    email: string
    personal_email: string | null
    phone: string | null
    reg_no: string
    department: string
    semester: number | null
    cgpa: number | null
    batch: string | null
    section: string | null
    has_photo?: boolean
  }
  internship: {
    placement_state: string
    placement_status: string | null
    organisation_name: string | null
    role_title: string | null
    domain: string | null
    work_mode: string | null
    duration_weeks: number | null
    start_date: string | null
    end_date: string | null
    site_supervisor: { name: string | null; email: string | null; phone: string | null } | null
  }
  cv: { id: number; version: number; original_name: string; uploaded_at: string } | null
  confirmed_skills: string[]
}

interface QueueItem {
  id: number
  student: { id: number; name: string }
  week_no?: number
  cycle_no?: number
  text: string | null
  hours?: number | null
  submitted_at: string
}

export function SupervisorProgress() {
  const [tab, setTab] = useState<'tasks' | 'queue'>(() => initialParam('tab', 'tasks', ['tasks', 'queue'] as const))
  const [createOpen, setCreateOpen] = useState(false)
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null)
  const tasks = useApi<{ items: TaskItem[] }>('/api/tasks')
  const queue = useApi<{ logs: QueueItem[]; reports: QueueItem[] }>('/api/review/queue')
  const flash = useFlash()

  const activeTask = tasks.data?.items.find((t) => t.id === selectedTaskId) ?? tasks.data?.items[0] ?? null

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<ClipboardList className="text-primary dark:text-blue-400" size={22} />}
        title="Weekly Logs & Progress Reports"
        hint="Create reporting tasks for your assigned sections, monitor student submissions, and review weekly logs."
        action={
          <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
            <Plus size={15} /> Create Submission
          </Button>
        }
      />

      <Flash flash={flash} />

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <Button size="sm" variant={tab === 'tasks' ? 'default' : 'outline'} onClick={() => setTab('tasks')}>
          Submission Tasks &amp; Monitoring ({tasks.data?.items.length ?? 0})
        </Button>
        <Button size="sm" variant={tab === 'queue' ? 'default' : 'outline'} onClick={() => setTab('queue')}>
          Standard Weekly Logs Queue ({(queue.data?.logs.length ?? 0) + (queue.data?.reports.length ?? 0)})
        </Button>
      </div>

      {tab === 'tasks' && (
        <div className="space-y-6">
          {tasks.loading && <LoadingRows rows={2} />}
          {tasks.error && <ErrorBox message={tasks.error} onRetry={tasks.reload} />}
          {!tasks.loading && !tasks.error && tasks.data?.items.length === 0 && (
            <EmptyState
              title="No submission tasks created yet"
              hint="Click 'Create Submission' above to assign a weekly log or progress report task to your section."
            />
          )}

          {tasks.data && tasks.data.items.length > 0 && (
            <>
              {/* Task Selector Cards */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tasks.data.items.map((t) => {
                  const isSelected = activeTask?.id === t.id
                  return (
                    <Card
                      key={t.id}
                      onClick={() => setSelectedTaskId(t.id)}
                      className={`cursor-pointer space-y-2 p-4 text-sm transition ${
                        isSelected
                          ? 'border-primary ring-2 ring-primary/15 dark:border-blue-500'
                          : 'hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-slate-900 dark:text-slate-100">{t.title}</h3>
                        <Pill value={t.effective_state} />
                      </div>
                      <p className="text-xs text-slate-500">
                        Section: <strong>{t.section_name}</strong> · Category: {label(t.category)}
                      </p>
                      <p className="text-xs text-slate-500">Due: {fmtDateTime(t.due_at)}</p>
                      <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
                        <span>
                          Submitted: <strong>{t.submitted_count}</strong> / {t.total_students}
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Reviewed: {t.reviewed_count}
                        </span>
                      </div>
                    </Card>
                  )
                })}
              </div>

              {/* Selected Task Monitoring Table */}
              {activeTask && (
                <TaskMonitoringPanel
                  key={activeTask.id}
                  taskId={activeTask.id}
                  flash={flash}
                  onTaskUpdated={tasks.reload}
                />
              )}
            </>
          )}
        </div>
      )}

      {tab === 'queue' && (
        <div className="space-y-4">
          {queue.loading && <LoadingRows rows={2} />}
          {queue.error && <ErrorBox message={queue.error} onRetry={queue.reload} />}
          {queue.data && queue.data.logs.length + queue.data.reports.length === 0 && (
            <EmptyState
              title="Nothing waiting in standard queue"
              hint="Standard weekly log entries and fortnightly reports submitted by your students appear here."
            />
          )}
          {queue.data?.logs.map((i) => (
            <ReviewQueueItem key={`l${i.id}`} kind="log" item={i} flash={flash} onDone={queue.reload} />
          ))}
          {queue.data?.reports.map((i) => (
            <ReviewQueueItem key={`r${i.id}`} kind="report" item={i} flash={flash} onDone={queue.reload} />
          ))}
        </div>
      )}

      <CreateTaskModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        flash={flash}
        onCreated={(newId) => {
          setCreateOpen(false)
          tasks.reload()
          setSelectedTaskId(newId)
        }}
      />
    </div>
  )
}

function CreateTaskModal({
  open,
  onClose,
  flash,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  flash: FlashState
  onCreated: (id: number) => void
}) {
  const sections = useApi<{
    total_assigned_students: number
    items: { id: number; name: string; students: number }[]
  }>('/api/supervisor/sections')
  const [allowedTypes, setAllowedTypes] = useState<string[]>(['pdf', 'docx', 'zip'])
  const [refFile, setRefFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)

  const toggleExt = (ext: string) =>
    setAllowedTypes((prev) => (prev.includes(ext) ? prev.filter((x) => x !== ext) : [...prev, ext]))

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (allowedTypes.length === 0) {
      flash.fail(new Error('Select at least one allowed file format.'))
      return
    }
    const f = new FormData(e.currentTarget)
    const fd = new FormData()
    fd.append('title', String(f.get('title')).trim())
    fd.append('description', String(f.get('description') ?? '').trim())
    fd.append('category', String(f.get('category')))
    const secVal = String(f.get('section_id') ?? '')
    if (secVal) fd.append('section_id', secVal)
    fd.append('allowed_types', allowedTypes.join(','))
    fd.append('max_mb', String(f.get('max_mb') || '10'))
    fd.append('due_at', localToIso(String(f.get('due_at'))))
    if (refFile) fd.append('file', refFile)

    setBusy(true)
    try {
      const r = await uploadWithProgress<{ id: number; students_notified: number }>('/api/tasks', fd)
      flash.ok(`Submission task created and ${r.students_notified} assigned student(s) notified.`)
      setRefFile(null)
      onCreated(r.id)
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Create Submission Task"
      description="Create a reporting task once for your assigned section. Students in that scope see it automatically."
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={submit} className="space-y-4 text-sm">
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Submission Title</span>
          <Input name="title" required minLength={3} placeholder="e.g. Week 3 Progress & Activity Log" className="mt-1" />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Category</span>
            <select name="category" className={`${selectCls} mt-1 w-full`} defaultValue="weekly_log">
              <option value="weekly_log">Weekly Log</option>
              <option value="progress_report">Progress Report</option>
              <option value="final_report">Final Internship Report</option>
              <option value="other">Other Deliverable</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Assign to Section</span>
            <select name="section_id" className={`${selectCls} mt-1 w-full`} defaultValue="">
              <option value="">
                All My Assigned Students ({sections.data?.total_assigned_students ?? 0})
              </option>
              {sections.data?.items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.students} students)
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Description &amp; Instructions
          </span>
          <textarea
            name="description"
            rows={3}
            className={areaCls}
            placeholder="Describe what students must include in this submission…"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Due Date &amp; Time</span>
            <Input name="due_at" type="datetime-local" required min={nowLocalInput()} data-error="Choose a date and time in the future." className="mt-1" />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Maximum File Size (MB)</span>
            <Input name="max_mb" type="number" min={1} max={25} defaultValue={10} className="mt-1" />
          </label>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            Allowed File Formats
          </legend>
          <div className="flex flex-wrap gap-2">
            {ALL_FILE_TYPES.map((ext) => (
              <label
                key={ext}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs uppercase ${
                  allowedTypes.includes(ext)
                    ? 'border-primary bg-blue-50 font-semibold text-primary dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={allowedTypes.includes(ext)}
                  onChange={() => toggleExt(ext)}
                  className="sr-only"
                />
                .{ext}
              </label>
            ))}
          </div>
        </fieldset>

        <FileUpload
          label="Optional Reference / Template Attachment"
          accept={ALL_FILE_TYPES.map((e) => `.${e}`).join(',')}
          allowedExtensions={ALL_FILE_TYPES}
          maxSizeMB={15}
          file={refFile}
          onFileSelect={setRefFile}
        />

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Creating…' : 'Create Submission Task'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function TaskMonitoringPanel({
  taskId,
  flash,
  onTaskUpdated,
}: {
  taskId: number
  flash: FlashState
  onTaskUpdated: () => void
}) {
  const detail = useApi<{ task: TaskItem; students: StudentMonitoringRow[] }>(`/api/tasks/${taskId}`)
  const [dossierStudentId, setDossierStudentId] = useState<number | null>(null)
  const [reviewRow, setReviewRow] = useState<StudentMonitoringRow | null>(null)
  const [reopenRow, setReopenRow] = useState<StudentMonitoringRow | null>(null)
  const [extendOpen, setExtendOpen] = useState(false)
  const [newDue, setNewDue] = useState('')
  const [busy, setBusy] = useState(false)

  if (detail.loading && !detail.data) return <LoadingRows rows={3} />
  if (detail.error || !detail.data) return <ErrorBox message={detail.error ?? 'Unavailable'} onRetry={detail.reload} />

  const { task, students } = detail.data

  async function toggleStatus() {
    const nextStatus = task.status === 'open' ? 'closed' : 'open'
    setBusy(true)
    try {
      await api(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      })
      flash.ok(nextStatus === 'open' ? 'Task reactivated.' : 'Task closed (all history preserved).')
      detail.reload()
      onTaskUpdated()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function saveExtendedDeadline(e: FormEvent) {
    e.preventDefault()
    if (!newDue) return
    setBusy(true)
    try {
      await api(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ due_at: localToIso(newDue), status: 'open' }),
      })
      flash.ok('Submission deadline extended and students notified.')
      setExtendOpen(false)
      detail.reload()
      onTaskUpdated()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  async function previewFile(subId: number) {
    try {
      const base = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
      const token = tokenStore.get()
      const res = await fetch(`${base}/api/tasks/submissions/${subId}/file?inline=true`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) throw new Error('Preview unavailable')
      const url = URL.createObjectURL(await res.blob())
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (e) {
      flash.fail(e)
    }
  }

  return (
    <Card className="space-y-4 p-5">
      {/* Task Header & Deadline Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{task.title}</h2>
            <Pill value={task.effective_state} />
          </div>
          <p className="text-xs text-slate-500">
            Section: <strong>{task.section_name}</strong> · Due: <strong>{fmtDateTime(task.due_at)}</strong> · Allowed:{' '}
            {task.allowed_types.map((t) => t.toUpperCase()).join(', ')} (max {task.max_mb} MB)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setExtendOpen(true)} className="gap-1.5 text-xs">
            <Calendar size={13} /> Extend Deadline
          </Button>
          <Button size="sm" variant="outline" onClick={toggleStatus} disabled={busy} className="gap-1.5 text-xs">
            {task.status === 'open' ? (
              <>
                <Lock size={13} /> Close Task
              </>
            ) : (
              <>
                <Unlock size={13} /> Reactivate Task
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Monitoring Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Student Name</th>
              <th className="px-4 py-3">Registration No.</th>
              <th className="px-4 py-3">Submission Status</th>
              <th className="px-4 py-3">Submitted At</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {students.map((row) => {
              const sub = row.submission
              const canPreview = sub && ['pdf', 'png', 'jpg', 'webp', 'txt'].includes(sub.file_kind)
              return (
                <tr key={row.student_id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                    {row.student_name}
                    {row.section_name && <span className="ml-2 text-xs text-slate-400">({row.section_name})</span>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{row.reg_no}</td>
                  <td className="px-4 py-3">
                    <Pill value={row.status} />
                    {row.extended_until && (
                      <span className="ml-2 text-[11px] text-slate-400">
                        (Reopened until {fmtDateTime(row.extended_until)})
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {row.submitted_at ? fmtDateTime(row.submitted_at) : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {sub && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              downloadFile(`/api/tasks/submissions/${sub.id}/file`, sub.original_name).catch(
                                flash.fail
                              )
                            }
                            className="gap-1 text-xs"
                          >
                            <Download size={13} /> Download
                          </Button>
                          {canPreview && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void previewFile(sub.id)}
                              className="gap-1 text-xs"
                            >
                              <FileText size={13} /> Preview
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() => setReviewRow(row)}
                            className="gap-1 text-xs"
                          >
                            <CheckCircle2 size={13} /> Review
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setDossierStudentId(row.student_id)}
                        className="gap-1 text-xs"
                      >
                        <Eye size={13} /> View Status
                      </Button>
                      {(row.status === 'not_submitted' || row.status === 'pending') && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setReopenRow(row)}
                          className="gap-1 text-xs"
                        >
                          <RotateCcw size={12} /> Reopen
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Extend Deadline Modal */}
      <Modal
        open={extendOpen}
        title="Extend Submission Deadline"
        description={`Update the deadline for "${task.title}". If the task was closed or expired, it will become active again.`}
        onClose={() => setExtendOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={saveExtendedDeadline} className="space-y-4 text-sm">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">New Due Date &amp; Time</span>
            <Input
              type="datetime-local"
              value={newDue}
              onChange={(e) => setNewDue(e.target.value)}
              required
              className="mt-1"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setExtendOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              Save New Deadline
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reopen for Individual Student Modal */}
      <ReopenStudentModal
        open={reopenRow !== null}
        taskId={task.id}
        row={reopenRow}
        flash={flash}
        onClose={() => setReopenRow(null)}
        onDone={() => {
          setReopenRow(null)
          detail.reload()
        }}
      />

      {/* Review Submission Modal */}
      <ReviewSubmissionModal
        open={reviewRow !== null}
        taskId={task.id}
        row={reviewRow}
        flash={flash}
        onClose={() => setReviewRow(null)}
        onDone={() => {
          setReviewRow(null)
          detail.reload()
          onTaskUpdated()
        }}
      />

      {/* Student Dossier ("View Status") Popup Modal */}
      <StudentDossierModal
        studentId={dossierStudentId}
        flash={flash}
        onClose={() => setDossierStudentId(null)}
      />
    </Card>
  )
}

function ReopenStudentModal({
  open,
  taskId,
  row,
  flash,
  onClose,
  onDone,
}: {
  open: boolean
  taskId: number
  row: StudentMonitoringRow | null
  flash: FlashState
  onClose: () => void
  onDone: () => void
}) {
  const [until, setUntil] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!row || !until) return
    setBusy(true)
    try {
      await api(`/api/tasks/${taskId}/reopen-student`, {
        method: 'POST',
        body: JSON.stringify({ student_id: row.student_id, extend_until: localToIso(until) }),
      })
      flash.ok(`Reopened submission for ${row.student_name}.`)
      onDone()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={row ? `Reopen Submission for ${row.student_name}` : 'Reopen Submission'}
      description={row ? `Grant an individual deadline extension for ${row.reg_no}.` : undefined}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={submit} className="space-y-4 text-sm">
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Allow Submission Until</span>
          <Input
            type="datetime-local"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
            required
            className="mt-1"
          />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            Reopen for Student
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function ReviewSubmissionModal({
  open,
  taskId,
  row,
  flash,
  onClose,
  onDone,
}: {
  open: boolean
  taskId: number
  row: StudentMonitoringRow | null
  flash: FlashState
  onClose: () => void
  onDone: () => void
}) {
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const sub = row?.submission

  async function decide(decision: 'reviewed' | 'needs_revision') {
    if (!sub) return
    setBusy(true)
    try {
      await api(`/api/tasks/${taskId}/submissions/${sub.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, feedback: feedback.trim() || null }),
      })
      flash.ok(decision === 'reviewed' ? 'Submission marked as reviewed.' : 'Requested revision from student.')
      onDone()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open && sub !== null}
      title={row ? `Review Submission — ${row.student_name}` : 'Review Submission'}
      description={row ? `${row.reg_no} · File: ${sub?.original_name} (v${sub?.version})` : undefined}
      onClose={onClose}
    >
      {sub && (
        <div className="space-y-4 text-sm">
          {sub.comment && (
            <div className="rounded-md bg-slate-50 p-3 text-xs dark:bg-slate-800">
              <strong>Student Comment:</strong> {sub.comment}
            </div>
          )}
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Supervisor Feedback (required when requesting revision)
            </span>
            <textarea
              className={areaCls}
              rows={3}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="Write constructive feedback for the student…"
            />
          </label>
          <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadFile(`/api/tasks/submissions/${sub.id}/file`, sub.original_name).catch(flash.fail)
              }
              className="gap-1 text-xs"
            >
              <Download size={13} /> Download File
            </Button>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || !feedback.trim()}
                onClick={() => void decide('needs_revision')}
              >
                Request Resubmission
              </Button>
              <Button type="button" size="sm" disabled={busy} onClick={() => void decide('reviewed')}>
                Mark Reviewed
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

export function StudentDossierModal({
  studentId,
  flash,
  onClose,
}: {
  studentId: number | null
  flash: FlashState
  onClose: () => void
}) {
  const dossier = useApi<StudentDossier>(studentId ? `/api/students/${studentId}/dossier` : null)
  const d = dossier.data

  return (
    <Modal
      open={studentId !== null}
      title={d ? `${d.student.name} (${d.student.reg_no})` : 'Student Status & Internship Profile'}
      description="Complete student academic profile, host organisation details, internship duration, domain, and CV."
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      {dossier.loading && <LoadingRows rows={2} />}
      {dossier.error && <ErrorBox message={dossier.error} onRetry={dossier.reload} />}
      {d && (
        <div className="space-y-4 text-sm">
          {/* Student Academic & Contact Info */}
          <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
            <div className="mb-2 flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <UserCircle size={17} className="text-primary dark:text-blue-400" />
              <span>Student Profile</span>
            </div>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <StudentAvatar
              studentId={d.student.id}
              name={d.student.name}
              hasPhoto={d.student.has_photo}
              size={88}
              className="self-center rounded-2xl sm:self-start"
            />
            <div className="grid flex-1 gap-2.5 text-xs sm:grid-cols-2">
              <div>
                <span className="text-slate-500">Full Name:</span>{' '}
                <strong className="text-slate-900 dark:text-slate-100">{d.student.name}</strong>
              </div>
              <div>
                <span className="text-slate-500">Registration No:</span>{' '}
                <strong className="font-mono text-slate-900 dark:text-slate-100">{d.student.reg_no}</strong>
              </div>
              <div>
                <span className="text-slate-500">Department:</span> <strong>{d.student.department}</strong>
              </div>
              <div>
                <span className="text-slate-500">Semester / CGPA:</span>{' '}
                <strong>
                  Sem {d.student.semester ?? '—'} · CGPA {d.student.cgpa ?? '—'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Batch / Section:</span>{' '}
                <strong>
                  {d.student.batch ?? '—'} {d.student.section ? `· ${d.student.section}` : ''}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Email / Phone:</span>{' '}
                <strong>
                  {d.student.email} {d.student.phone ? `· ${d.student.phone}` : ''}
                </strong>
              </div>
            </div>
            </div>
          </div>

          {/* Organisation & Internship Details */}
          <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Organisation &amp; Internship Details
              </span>
              <Pill value={d.internship.placement_state} />
            </div>
            <div className="grid gap-2.5 text-xs sm:grid-cols-2">
              <div>
                <span className="text-slate-500">Host Organisation:</span>{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {d.internship.organisation_name ?? 'Not assigned yet'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Position / Role:</span>{' '}
                <strong>{d.internship.role_title ?? '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Domain:</span>{' '}
                <strong>{d.internship.domain ?? 'Not specified'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Work Mode:</span>{' '}
                <strong className="capitalize">{label(d.internship.work_mode ?? 'unknown')}</strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-500">Internship Duration / Time:</span>{' '}
                <strong>
                  {d.internship.start_date || d.internship.end_date
                    ? `${fmtDate(d.internship.start_date)} to ${fmtDate(d.internship.end_date)}`
                    : d.internship.duration_weeks
                      ? `${d.internship.duration_weeks} weeks`
                      : 'Dates not recorded'}
                </strong>
              </div>
              {d.internship.site_supervisor?.name && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500">On-Site Supervisor:</span>{' '}
                  <strong>
                    {d.internship.site_supervisor.name}
                    {d.internship.site_supervisor.email ? ` (${d.internship.site_supervisor.email})` : ''}
                  </strong>
                </div>
              )}
            </div>
          </div>

          {/* CV & Confirmed Skills */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Student CV:{' '}
                {d.cv ? `${d.cv.original_name} (v${d.cv.version})` : 'No CV uploaded'}
              </p>
              {d.confirmed_skills.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {d.confirmed_skills.slice(0, 12).map((s) => (
                    <Badge key={s} className="bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                      {s}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
            {d.cv && (
              <Button
                size="sm"
                onClick={() =>
                  downloadFile(
                    `/api/cv/${d.cv!.id}/download`,
                    `${d.student.reg_no}-cv-v${d.cv!.version}`
                  ).catch(flash.fail)
                }
                className="gap-1.5 text-xs"
              >
                <Download size={14} /> Download CV
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}

function ReviewQueueItem({
  kind,
  item,
  flash,
  onDone,
}: {
  kind: 'log' | 'report'
  item: QueueItem
  flash: FlashState
  onDone: () => void
}) {
  const [feedback, setFeedback] = useState('')
  async function decide(decision: 'reviewed' | 'returned') {
    try {
      await api(`/api/review/${kind}/${item.id}`, {
        method: 'POST',
        body: JSON.stringify({ decision, feedback: feedback.trim() || null }),
      })
      flash.ok(decision === 'reviewed' ? 'Marked as reviewed.' : 'Returned to the student.')
      onDone()
    } catch (e) {
      flash.fail(e)
    }
  }
  return (
    <Card className="space-y-2 p-4 text-sm">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-slate-900 dark:text-slate-100">
          {item.student.name} · {kind === 'log' ? `Week ${item.week_no}` : `Report ${item.cycle_no}`}
          {item.hours != null ? ` · ${item.hours} h` : ''}
        </p>
        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
          <Clock size={12} /> {fmtDateTime(item.submitted_at)}
        </span>
      </div>
      <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">{item.text}</p>
      <textarea
        aria-label="Feedback"
        className={areaCls}
        rows={2}
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        placeholder="Feedback (required when returning)"
      />
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void decide('reviewed')}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={!feedback.trim()} onClick={() => void decide('returned')}>
          Return for Changes
        </Button>
      </div>
    </Card>
  )
}
